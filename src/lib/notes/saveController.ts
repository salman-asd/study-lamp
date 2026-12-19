/**
 * Debounced, rate-limited autosave (v11.2 F6.1). Pure: timers, clock and network
 * are injected, so the behaviour is unit-tested with a fake clock.
 */
export type SaveStatus =
  | "saved"
  | "dirty"
  | "saving"
  | "offline"
  | "conflict"
  | "error"
  | "local-only";

/**
 * Thrown by a `write` implementation that cannot save until the user chooses a
 * storage destination. The controller keeps the value dirty and goes to
 * "local-only" instead of retrying in a loop.
 */
export class NoteHoldError extends Error {
  constructor(message = "Choose where to save this page") {
    super(message);
    this.name = "NoteHoldError";
  }
}

export interface SaveDeps<T> {
  write(value: T, expectedRev: number): Promise<{ rev: number }>;
  saveDraft(value: T): Promise<void>;
  clearDraft(): Promise<void>;
  isOnline(): boolean;
  onStatus(status: SaveStatus): void;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  idleMs?: number;
  minIntervalMs?: number;
  draftMs?: number;
}

export interface SaveController<T> {
  change(value: T): void;
  flush(): Promise<void>;
  hasUnsaved(): boolean;
  rev(): number;
  setLocalOnly(value: boolean): void;
  reset(next: { value: T; rev: number }): void;
  dispose(): Promise<void>;
}

export function createSaveController<T>(
  deps: SaveDeps<T>,
  initial: { value: T; rev: number }
): SaveController<T> {
  const idle = deps.idleMs ?? 2000;
  const gap = deps.minIntervalMs ?? 10_000;
  const draftGap = deps.draftMs ?? 600;

  let rev = initial.rev;
  let saved = initial.value;
  let latest = initial.value;
  let saveTimer: unknown;
  let draftTimer: unknown;
  let lastWrite = -Infinity;
  let busy: Promise<void> | null = null;
  let conflict = false;
  let failures = 0;
  let disposed = false;
  let localOnly = false;

  const same = (a: T, b: T) => JSON.stringify(a) === JSON.stringify(b);
  const dirty = () => !same(saved, latest);
  const stop = (handle: unknown) => {
    if (handle !== undefined) deps.clearTimer(handle);
  };

  function schedule(ms: number) {
    stop(saveTimer);
    saveTimer = deps.setTimer(() => {
      saveTimer = undefined;
      void flush();
    }, Math.max(0, ms));
  }

  function change(value: T) {
    if (disposed) return;
    latest = value;
    stop(draftTimer);
    draftTimer = deps.setTimer(() => {
      draftTimer = undefined;
      void deps.saveDraft(latest).catch(() => deps.onStatus("error"));
    }, draftGap);
    if (conflict || localOnly) return;
    if (!dirty()) {
      deps.onStatus("saved");
      return;
    }
    deps.onStatus("dirty");
    schedule(Math.max(idle, lastWrite + gap - deps.now()));
  }

  async function flush(): Promise<void> {
    stop(saveTimer);
    saveTimer = undefined;
    if (busy) await busy;
    if (conflict || localOnly || !dirty()) return;
    if (!deps.isOnline()) {
      deps.onStatus("offline");
      if (!disposed) schedule(5000);
      return;
    }
    const value = latest;
    busy = (async () => {
      deps.onStatus("saving");
      try {
        const result = await deps.write(value, rev);
        rev = result.rev;
        saved = value;
        lastWrite = deps.now();
        failures = 0;
        if (dirty()) {
          deps.onStatus("dirty");
          if (!disposed) schedule(gap);
        } else {
          await deps.clearDraft();
          deps.onStatus("saved");
        }
      } catch (error) {
        if (error instanceof Error && error.name === "NoteConflictError") {
          conflict = true;
          deps.onStatus("conflict");
        } else if (error instanceof Error && error.name === "NoteHoldError") {
          // The planner needs a user decision (ask / local-only / too large).
          // Nothing is lost: the draft is already kept and `latest` stays dirty.
          localOnly = true;
          deps.onStatus("local-only");
        } else {
          failures += 1;
          deps.onStatus("error");
          if (!disposed) schedule(Math.min(60_000, 2000 * 2 ** failures));
        }
      } finally {
        busy = null;
      }
    })();
    await busy;
  }

  return {
    change,
    flush,
    hasUnsaved: dirty,
    rev: () => rev,
    setLocalOnly(next: boolean) {
      localOnly = next;
      deps.onStatus(next ? "local-only" : dirty() ? "dirty" : "saved");
      if (!next && dirty()) schedule(0);
    },
    reset(next) {
      conflict = false;
      rev = next.rev;
      saved = next.value;
      latest = next.value;
      deps.onStatus("saved");
    },
    async dispose() {
      disposed = true;
      stop(draftTimer);
      if (dirty()) await deps.saveDraft(latest).catch(() => {});
      await flush();
      stop(saveTimer);
    },
  };
}
