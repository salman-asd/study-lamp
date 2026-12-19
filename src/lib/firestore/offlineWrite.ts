import { recordFailedWrite, updateAppBadge } from "@/lib/offline/outbox";

type OfflineWriteResult<T> =
  | { queued: false; value: T }
  | { queued: true };

const OFFLINE_WRITE_ERROR_EVENT = "study-lamp:offline-write-error";
const WRITE_WAIT_MS = 5_000;

let pendingCount = 0;
const pendingListeners = new Set<() => void>();

function emitPending(): void {
  updateAppBadge(pendingCount);
  for (const listener of pendingListeners) listener();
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

export function resetPendingWriteCountForTests(): void {
  pendingCount = 0;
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
 * tracking pending counts and reporting any eventual rejection.
 */
export async function awaitFirestoreWrite<T>(
  write: Promise<T>,
  failureMessage: string,
): Promise<OfflineWriteResult<T>> {
  if (typeof window === "undefined") return { queued: false, value: await write };

  const trackPending = () => {
    incrementPendingWrite();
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
        timer = window.setTimeout(() => resolve({ kind: "timeout" }), WRITE_WAIT_MS);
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
