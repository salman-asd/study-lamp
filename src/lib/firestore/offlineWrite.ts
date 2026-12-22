import { onSnapshotsInSync, waitForPendingWrites } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { ConnectivityState } from "@/lib/offline/connectivity";
import { recordFailedWrite, updateAppBadge } from "@/lib/offline/outbox";
import { broadcastStateMessage, subscribeStateChannel } from "@/lib/offline/stateChannel";
import { clearAllUnsyncedIds } from "@/lib/offline/syncIds";

type OfflineWriteResult<T> =
  | { queued: false; value: T }
  | { queued: true };

const OFFLINE_WRITE_ERROR_EVENT = "study-lamp:offline-write-error";
const WRITE_WAIT_MS = 5_000;
const INITIAL_PENDING_PROBE_DELAY_MS = 60;

export interface PendingSyncSnapshot {
  firestoreCount: number;
  firestoreBooleanPending: boolean;
  outboxCount: number;
  failedCount: number;
  /** Unsent encrypted note drafts (not Firestore writes, but still awaiting sync). */
  draftCount?: number;
}

export type SyncChipDisplay =
  | { mode: "idle" }
  | { mode: "failed"; label: string; count: number }
  | { mode: "offline"; label: string; count: number | null; hasBooleanPending: boolean }
  | { mode: "syncing"; label: string; count: number | null };

/**
 * Pure state machine for the sync status chip (P4).
 * Uses both the in-memory count and the durable Firestore boolean pending flag.
 */
export function derivePendingState(
  snapshot: PendingSyncSnapshot,
  connectivity: ConnectivityState,
): SyncChipDisplay {
  const knownCount =
    Math.max(0, snapshot.firestoreCount) +
    Math.max(0, snapshot.outboxCount) +
    Math.max(0, snapshot.draftCount ?? 0);
  const hasBoolean = Boolean(snapshot.firestoreBooleanPending);

  if (snapshot.failedCount > 0) {
    return {
      mode: "failed",
      label: `Sync failed (${snapshot.failedCount})`,
      count: snapshot.failedCount,
    };
  }

  if (connectivity !== "online") {
    const prefix = connectivity === "unreachable" ? "Unreachable" : "Offline";
    if (knownCount > 0) {
      return { mode: "offline", label: `${prefix} · ${knownCount}`, count: knownCount, hasBooleanPending: hasBoolean };
    }
    if (hasBoolean) {
      return { mode: "offline", label: `${prefix} · pending`, count: null, hasBooleanPending: true };
    }
    return { mode: "offline", label: prefix, count: null, hasBooleanPending: false };
  }

  if (knownCount > 0) {
    return { mode: "syncing", label: `Syncing ${knownCount}`, count: knownCount };
  }
  if (hasBoolean) {
    return { mode: "syncing", label: "Syncing...", count: null };
  }
  return { mode: "idle" };
}

let pendingCount = 0;
let firestoreBooleanPending = false;
let cachedPendingState = { count: 0, booleanPending: false };
const pendingListeners = new Set<() => void>();
let watcherInitialized = false;
let pendingWaitPromise: Promise<void> | null = null;
let unsubSnapshotsInSync: (() => void) | null = null;

function emitPending(broadcast = true): void {
  if (
    cachedPendingState.count !== pendingCount ||
    cachedPendingState.booleanPending !== firestoreBooleanPending
  ) {
    cachedPendingState = { count: pendingCount, booleanPending: firestoreBooleanPending };
  }
  updateAppBadge(pendingCount > 0 ? pendingCount : firestoreBooleanPending ? 1 : 0);
  if (broadcast) {
    broadcastStateMessage({
      type: "SYNC_PENDING",
      booleanPending: firestoreBooleanPending,
      count: pendingCount,
      ts: Date.now(),
    });
  }
  for (const listener of pendingListeners) listener();
}

function setBooleanPending(next: boolean, broadcast = true): void {
  if (firestoreBooleanPending === next) return;
  firestoreBooleanPending = next;
  emitPending(broadcast);
}

export const FIRESTORE_SETTLED_EVENT = "study-lamp:firestore-settled";

function notifyQueuesSettled(): void {
  if (typeof window === "undefined") return;
  if (pendingCount === 0) {
    clearAllUnsyncedIds();
  }
  window.dispatchEvent(new Event(FIRESTORE_SETTLED_EVENT));
}

export function watchFirestorePendingWrites(immediateBoolean = false): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (immediateBoolean) {
    setBooleanPending(true);
  }
  if (pendingWaitPromise) return pendingWaitPromise;

  let settled = false;
  let probeTimer: number | undefined;
  if (!immediateBoolean) {
    probeTimer = window.setTimeout(() => {
      if (!settled) setBooleanPending(true);
    }, INITIAL_PENDING_PROBE_DELAY_MS);
  }

  pendingWaitPromise = waitForPendingWrites(db)
    .then(() => {
      settled = true;
      if (probeTimer !== undefined) window.clearTimeout(probeTimer);
      pendingWaitPromise = null;
      setBooleanPending(false);
      notifyQueuesSettled();
    })
    .catch(() => {
      settled = true;
      if (probeTimer !== undefined) window.clearTimeout(probeTimer);
      pendingWaitPromise = null;
    });

  return pendingWaitPromise;
}

export function initFirestorePendingWatcher(): () => void {
  if (typeof window === "undefined") return () => {};
  if (!watcherInitialized) {
    watcherInitialized = true;
    void watchFirestorePendingWrites(false);

    // Use onSnapshotsInSync only as a hint to re-check waitForPendingWrites.
    try {
      unsubSnapshotsInSync = onSnapshotsInSync(db, () => {
        if (firestoreBooleanPending && !pendingWaitPromise) {
          void watchFirestorePendingWrites(false);
        }
      });
    } catch {
      // Ignore if Firestore is terminated or unavailable.
    }

    subscribeStateChannel((msg) => {
      if (msg.type === "SYNC_PENDING") {
        if (msg.booleanPending !== firestoreBooleanPending) {
          setBooleanPending(msg.booleanPending, false);
          if (msg.booleanPending) void watchFirestorePendingWrites(false);
        }
      }
    });
  }

  return () => {
    if (unsubSnapshotsInSync) {
      unsubSnapshotsInSync();
      unsubSnapshotsInSync = null;
    }
    watcherInitialized = false;
  };
}

export async function hasFirestorePendingWritesNow(probeTimeoutMs = 150): Promise<boolean> {
  if (pendingCount > 0 || firestoreBooleanPending) return true;
  if (typeof window === "undefined") return false;
  let timer: number | undefined;
  try {
    const resolvedQuickly = await Promise.race([
      waitForPendingWrites(db).then(() => true),
      new Promise<boolean>((resolve) => {
        timer = window.setTimeout(() => resolve(false), probeTimeoutMs);
      }),
    ]);
    if (!resolvedQuickly) {
      void watchFirestorePendingWrites(true);
    }
    return !resolvedQuickly;
  } catch {
    return firestoreBooleanPending;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export async function waitForFirestorePendingWrites(maxWaitMs = 10_000): Promise<boolean> {
  if (typeof window === "undefined") return true;
  let timer: number | undefined;
  try {
    return await Promise.race([
      waitForPendingWrites(db).then(() => {
        setBooleanPending(false);
        notifyQueuesSettled();
        return true;
      }),
      new Promise<boolean>((resolve) => {
        timer = window.setTimeout(() => resolve(false), maxWaitMs);
      }),
    ]);
  } catch {
    return false;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export function incrementPendingWrite(): void {
  pendingCount++;
  emitPending();
}

export function decrementPendingWrite(): void {
  pendingCount = Math.max(0, pendingCount - 1);
  emitPending();
}

export function getPendingWriteCount(): number {
  return pendingCount;
}

export function getPendingStateSnapshot(): { count: number; booleanPending: boolean } {
  return cachedPendingState;
}

export function resetPendingWriteCountForTests(): void {
  pendingCount = 0;
  firestoreBooleanPending = false;
  cachedPendingState = { count: 0, booleanPending: false };
}

export function subscribePendingWrites(listener: () => void): () => void {
  pendingListeners.add(listener);
  return () => pendingListeners.delete(listener);
}

function reportQueuedWriteFailure(message: string, error: unknown): void {
  console.error(message, error);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OFFLINE_WRITE_ERROR_EVENT, { detail: { message } }));
    void recordFailedWrite({
      uid: "",
      kind: "firestore",
      label: message,
      message: error instanceof Error ? error.message : String(error),
      createdAt: Date.now(),
    });
  }
}

function waitForOffline(): { promise: Promise<void>; cancel: () => void } {
  let handler: (() => void) | null = null;
  const promise = new Promise<void>((resolve) => {
    if (!navigator.onLine) {
      resolve();
      return;
    }
    handler = () => resolve();
    window.addEventListener("offline", handler, { once: true });
  });
  return {
    promise,
    cancel: () => {
      if (handler) window.removeEventListener("offline", handler);
    },
  };
}

/**
 * Firestore persists mutations locally and resolves the write promise after the
 * server acknowledges it. Return promptly during an outage while still
 * tracking pending counts, watching waitForPendingWrites, and reporting errors.
 */
export async function awaitFirestoreWrite<T>(
  write: Promise<T>,
  failureMessage: string,
  timeoutMs = WRITE_WAIT_MS,
): Promise<OfflineWriteResult<T>> {
  if (typeof window === "undefined") return { queued: false, value: await write };

  const trackPending = () => {
    incrementPendingWrite();
    void watchFirestorePendingWrites(true);
    void write.then(
      () => decrementPendingWrite(),
      (error: unknown) => {
        decrementPendingWrite();
        reportQueuedWriteFailure(failureMessage, error);
      },
    );
  };

  if (!navigator.onLine) {
    trackPending();
    return { queued: true };
  }

  const offline = waitForOffline();
  let timer: number | undefined;
  try {
    const outcome = await Promise.race([
      write.then((value) => ({ kind: "completed" as const, value })),
      offline.promise.then(() => ({ kind: "offline" as const })),
      new Promise<{ kind: "timeout" }>((resolve) => {
        timer = window.setTimeout(() => resolve({ kind: "timeout" }), timeoutMs);
      }),
    ]);

    if (outcome.kind === "completed") return { queued: false, value: outcome.value };
    trackPending();
    return { queued: true };
  } finally {
    offline.cancel();
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export function listenForOfflineWriteErrors(listener: (message: string) => void): () => void {
  const onError = (event: Event) => {
    const detail = (event as CustomEvent<{ message?: unknown }>).detail;
    if (typeof detail?.message === "string") listener(detail.message);
  };
  window.addEventListener(OFFLINE_WRITE_ERROR_EVENT, onError);
  return () => window.removeEventListener(OFFLINE_WRITE_ERROR_EVENT, onError);
}
