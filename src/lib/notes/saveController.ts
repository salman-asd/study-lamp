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
  | "local-only"
  /** Saved locally (draft kept) but the server has not confirmed the save yet. */
  | "device";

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

export interface WriteResult {
  rev: number;
  confirmed?: boolean;
  /** For unconfirmed writes: settles when the server accepts or rejects the queued write. */
  ack?: Promise<void>;
}

export interface SaveDeps<T> {
  write(value: T, expectedRev: number): Promise<WriteResult>;
  /** `baseRev` is the last server-confirmed revision the draft is based on. */
  saveDraft(value: T, baseRev: number): Promise<void>;
  clearDraft(): Promise<void>;
  /** Records that `value` was sent as revision `rev` but is not confirmed yet. */
  recordSent?(value: T, rev: number): Promise<void>;
  isOnline(): boolean;
  onStatus(status: SaveStatus): void;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  idleMs?: number;
  minIntervalMs?: number;
  draftMs?: number;
  /** After this long an unconfirmed save is treated as saved on this device only (default 5 s). */
  writeTimeoutMs?: number;
  /** How long a hanging write blocks the next attempt (default 60 s). */
  abandonMs?: number;
}

export interface SaveController<T> {
  change(value: T): void;
  flush(): Promise<void>;
  hasUnsaved(): boolean;
  rev(): number;
  /** Last server-confirmed revision; drafts are based on this revision. */
  baseRev(): number;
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
  const writeTimeout = deps.writeTimeoutMs ?? 5_000;

  let rev = initial.rev;
  /** Last revision the server confirmed; drafts are based on this, not on queued local writes. */
  let confirmedRev = initial.rev;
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
  /** A write that passed the time limit but has not settled yet. */
  let hanging: { since: number } | null = null;
  const abandonAfter = deps.abandonMs ?? 60_000;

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
      void deps.saveDraft(latest, confirmedRev).catch(() => deps.onStatus("error"));
    }, draftGap);
    if (conflict || localOnly) return;
    if (!dirty()) {
      deps.onStatus("saved");
      return;
    }
    deps.onStatus("dirty");
    schedule(Math.max(idle, lastWrite + gap - deps.now()));
  }

  async function markConfirmed(result: WriteResult) {
    confirmedRev = result.rev;
    if (dirty()) {
      deps.onStatus("dirty");
      if (!disposed) schedule(gap);
    } else {
      await deps.clearDraft();
      deps.onStatus("saved");
    }
  }

  /** The server's answer to a queued write, which can arrive much later. */
  function followAck(result: WriteResult, previous: { value: T; rev: number }) {
    result.ack?.then(
      () => {
        // After dispose another editor may own the draft, so leave it to the background sender.
        if (disposed || conflict || rev !== result.rev) return;
        void markConfirmed(result).catch(() => {});
      },
      () => {
        if (disposed || rev !== result.rev) return;
        rev = previous.rev;
        saved = previous.value;
        deps.onStatus("error");
        schedule(2000);
      },
    );
  }

  async function handleWritten(result: WriteResult, value: T, writeRev: number, baseRevForDraft: number) {
    const previous = { value: saved, rev: writeRev };
    rev = result.rev;
    saved = value;
    lastWrite = deps.now();
    failures = 0;
    if (result.confirmed !== false) {
      await markConfirmed(result);
      return;
    }
    // Queued locally: keep the draft until the server confirms it.
    await deps.saveDraft(latest, baseRevForDraft).catch(() => {});
    await deps.recordSent?.(value, result.rev).catch(() => {});
    if (dirty()) {
      deps.onStatus("dirty");
      if (!disposed) schedule(gap);
    } else {
      deps.onStatus("device");
    }
    followAck(result, previous);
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
    if (hanging && deps.now() - hanging.since < abandonAfter) {
      await deps.saveDraft(latest, confirmedRev).catch(() => {});
      deps.onStatus("device");
      if (!disposed) schedule(5000);
      return;
    }
    hanging = null;
    const value = latest;
    const baseRevForDraft = confirmedRev;
    const writeRev = rev;
    busy = (async () => {
      deps.onStatus("saving");
      let timeoutHandle: unknown;
      try {
        const writePromise = deps.write(value, writeRev);
        const outcome = await Promise.race([
          writePromise.then(
            (result) => ({ kind: "ok" as const, result }),
            (error: unknown) => ({ kind: "error" as const, error }),
          ),
          new Promise<{ kind: "timeout" }>((resolve) => {
            timeoutHandle = deps.setTimer(() => resolve({ kind: "timeout" }), writeTimeout);
          }),
        ]);
        stop(timeoutHandle);
        timeoutHandle = undefined;

        if (outcome.kind === "ok") {
          await handleWritten(outcome.result, value, writeRev, baseRevForDraft);
        } else if (outcome.kind === "timeout") {
          // Not confirmed in time: keep the draft. No second write starts while this one
          // is still running, so a slow save cannot be mistaken for another device.
          failures += 1;
          const marker = { since: deps.now() };
          hanging = marker;
          await deps.saveDraft(latest, baseRevForDraft).catch(() => {});
          await deps.recordSent?.(value, writeRev + 1).catch(() => {});
          deps.onStatus("device");
          void writePromise.then(
            async (result) => {
              if (hanging !== marker) return;
              hanging = null;
              if (!disposed && rev === writeRev) await handleWritten(result, value, writeRev, baseRevForDraft);
            },
            () => {
              if (hanging === marker) hanging = null;
            },
          ).catch(() => {});
          if (!disposed) schedule(5000);
        } else {
          const error = outcome.error;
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
        }
      } finally {
        stop(timeoutHandle);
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
    baseRev: () => confirmedRev,
    setLocalOnly(next: boolean) {
      localOnly = next;
      deps.onStatus(next ? "local-only" : dirty() ? "dirty" : "saved");
      if (!next && dirty()) schedule(0);
    },
    reset(next) {
      conflict = false;
      hanging = null;
      rev = next.rev;
      confirmedRev = next.rev;
      saved = next.value;
      latest = next.value;
      deps.onStatus("saved");
    },
    async dispose() {
      disposed = true;
      stop(draftTimer);
      if (dirty()) await deps.saveDraft(latest, confirmedRev).catch(() => {});
      await flush();
      stop(saveTimer);
    },
  };
}
