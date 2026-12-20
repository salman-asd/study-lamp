export interface WebLockManagerLike {
  request<T>(
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: unknown | null) => Promise<T>,
  ): Promise<T>;
}

/**
 * Runs `fn` under a non-blocking Web Lock (`ifAvailable: true`) when available so
 * only one tab/window flushes queues at a time. Falls back to running directly
 * when the Web Locks API is unavailable (SSR, tests, older iOS Safari).
 */
export async function withWebLock<T>(
  lockName: string,
  fn: () => Promise<T>,
  locksApi?: WebLockManagerLike | null,
): Promise<{ acquired: boolean; result?: T }> {
  const manager =
    locksApi !== undefined
      ? locksApi
      : typeof navigator !== "undefined" && "locks" in navigator
        ? (navigator.locks as unknown as WebLockManagerLike)
        : null;

  if (!manager || typeof manager.request !== "function") {
    const result = await fn();
    return { acquired: true, result };
  }

  return await manager.request(lockName, { ifAvailable: true }, async (lock) => {
    if (!lock) {
      return { acquired: false };
    }
    const result = await fn();
    return { acquired: true, result };
  });
}
