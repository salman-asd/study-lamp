/**
 * Tiny in-memory read cache (roadmap P2 + P3). Pure: no Firebase import.
 *  - cachedRead(key, ttlMs, loader): returns a fresh cached value, or runs the loader once even for concurrent callers.
 *  - cachedReadWithMeta(key, ttlMs, loader): also tracks `fromCache` and handles stale in-memory fallback offline.
 *  - invalidate(prefix): drops every entry whose key starts with the prefix (call after a write to that data).
 * A loader that throws is never cached, and its in-flight entry is removed so the next call retries.
 */
interface Entry<T> {
  value?: T;
  fromCache?: boolean;
  expiresAt: number;
  pending?: Promise<{ data: T; fromCache: boolean }>;
}

const entries = new Map<string, Entry<unknown>>();

export function cachedRead<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  return cachedReadWithMeta(
    key,
    ttlMs,
    async () => ({ data: await loader(), fromCache: false }),
    { now },
  ).then((res) => res.data);
}

export function cachedReadWithMeta<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<{ data: T; fromCache: boolean }>,
  options?: { now?: () => number; isOffline?: () => boolean },
): Promise<{ data: T; fromCache: boolean }> {
  const now = options?.now ?? Date.now;
  const offline = options?.isOffline?.() ?? false;
  const current = entries.get(key) as Entry<T> | undefined;
  if (current) {
    if (current.pending) return current.pending;
    if (current.expiresAt > now() && current.value !== undefined) {
      return Promise.resolve({ data: current.value, fromCache: offline || Boolean(current.fromCache) });
    }
  }

  const staleValue = current?.value;
  const hasStale = staleValue !== undefined;

  const entry: Entry<T> = {
    value: staleValue,
    fromCache: current?.fromCache,
    expiresAt: 0,
  };
  const pending = loader().then(
    (result) => {
      if (entries.get(key) === entry) {
        entry.value = result.data;
        entry.fromCache = result.fromCache;
        entry.expiresAt = now() + ttlMs;
        entry.pending = undefined;
      }
      return result;
    },
    (error: unknown) => {
      // Only return stale in-memory data when offline; mark it explicitly as fromCache.
      // Never hide cache failures when there is no stale value or when online.
      if (offline && hasStale && staleValue !== undefined) {
        if (entries.get(key) === entry) {
          entry.value = staleValue;
          entry.fromCache = true;
          entry.expiresAt = 0;
          entry.pending = undefined;
        }
        return { data: staleValue, fromCache: true };
      }
      if (entries.get(key) === entry) entries.delete(key);
      throw error;
    },
  );
  entry.pending = pending;
  entries.set(key, entry as Entry<unknown>);
  return pending;
}

export function setCachedReadValue<T>(
  key: string,
  ttlMs: number,
  data: T,
  fromCache = false,
  now: () => number = Date.now,
): void {
  entries.set(key, {
    value: data,
    fromCache,
    expiresAt: now() + ttlMs,
  });
}

export function invalidate(prefix: string): void {
  for (const key of [...entries.keys()]) if (key.startsWith(prefix)) entries.delete(key);
}

/** Test helper. */
export function clearReadCache(): void {
  entries.clear();
}
