/**
 * API outbox stored in IndexedDB ("study-lamp-outbox").
 * Only non-secret JSON payloads belong here (quiz attempts, preferences, document progress, captured links).
 * Note text stays in encrypted study-lamp-note-drafts; AI calls and Google writes are never queued.
 */

import { withWebLock } from "@/lib/offline/locks";

export const OUTBOX_DB_NAME = "study-lamp-outbox";
export const OUTBOX_DB_VERSION = 1;
export const OUTBOX_QUEUE_STORE = "queue";
export const OUTBOX_FAILED_STORE = "failed";

export const OUTBOX_MAX_ATTEMPTS = 8;
export const OUTBOX_MAX_FAILED = 50;
export const OUTBOX_BACKOFF_MS = [5_000, 15_000, 60_000] as const;

export const SHARED_DEVICE_KEY = "sl.sharedDevice";

export interface OutboxEntry {
  id: string;
  uid: string;
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  body?: unknown;
  idempotencyKey: string;
  attempts: number;
  createdAt: number;
  nextAttemptAt: number;
  label?: string;
}

export interface FailedEntry {
  id: string;
  uid: string;
  kind: "outbox" | "firestore";
  label: string;
  message: string;
  status?: number;
  createdAt: number;
  failedAt: number;
  entry?: OutboxEntry;
}

export function isSharedDeviceMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SHARED_DEVICE_KEY) === "1";
  } catch {
    return false;
  }
}

export function backoffDelayMs(attempt: number): number {
  const idx = Math.max(0, Math.min(OUTBOX_BACKOFF_MS.length - 1, attempt - 1));
  return OUTBOX_BACKOFF_MS[idx];
}

export function isPermanentHttpFailure(status: number): boolean {
  if (status === 408 || status === 429) return false;
  return status >= 400 && status < 500;
}

export function classifyOutboxResult(params: {
  status: number;
  attemptsAfterTry: number;
  maxAttempts?: number;
}): "done" | "retry" | "failed" {
  if (params.status >= 200 && params.status < 300) return "done";
  if (params.status === 409) return "done";
  if (isPermanentHttpFailure(params.status)) return "failed";
  if (params.attemptsAfterTry >= (params.maxAttempts ?? OUTBOX_MAX_ATTEMPTS)) return "failed";
  return "retry";
}

export function sortOutboxEntries(entries: OutboxEntry[]): OutboxEntry[] {
  return [...entries].sort((a, b) => a.createdAt - b.createdAt);
}

export function capFailedEntries(entries: FailedEntry[], max = OUTBOX_MAX_FAILED): FailedEntry[] {
  const sorted = [...entries].sort((a, b) => b.failedAt - a.failedAt);
  return sorted.slice(0, max);
}

export function makeIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

// ---------- IndexedDB wrapper ----------

let dbPromise: Promise<IDBDatabase> | null = null;
const memoryQueue = new Map<string, OutboxEntry>();
const memoryFailed = new Map<string, FailedEntry>();

const listeners = new Set<() => void>();
let flushPromise: Promise<{ sent: number; failed: number; remaining: number }> | null = null;
let cachedQueueCount = 0;
let cachedFailedCount = 0;
let cachedCountsSnapshot: { queued: number; failed: number } = { queued: 0, failed: 0 };
let listenersAttached = false;
let retryTimer: number | null = null;
let lastFlushOptions: {
  getToken: () => Promise<string | null>;
  currentUid?: string;
  fetchImpl?: typeof fetch;
} | null = null;

function clearScheduledRetry(): void {
  if (retryTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleNextOutboxRetry(entries: OutboxEntry[]): void {
  clearScheduledRetry();
  if (typeof window === "undefined" || !lastFlushOptions || entries.length === 0) return;
  const now = Date.now();
  let earliest = Infinity;
  for (const entry of entries) {
    if (lastFlushOptions.currentUid && entry.uid !== lastFlushOptions.currentUid) continue;
    if (entry.nextAttemptAt < earliest) earliest = entry.nextAttemptAt;
  }
  if (!Number.isFinite(earliest)) return;
  const delayMs = Math.max(250, earliest - now);
  const opts = lastFlushOptions;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    void flushOutbox(opts).catch(() => {});
  }, delayMs);
}

function emit(): void {
  if (
    cachedCountsSnapshot.queued !== cachedQueueCount ||
    cachedCountsSnapshot.failed !== cachedFailedCount
  ) {
    cachedCountsSnapshot = { queued: cachedQueueCount, failed: cachedFailedCount };
  }
  updateAppBadge(cachedQueueCount);
  for (const listener of listeners) listener();
}

export function updateAppBadge(pendingCount: number): void {
  if (typeof navigator === "undefined") return;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (pendingCount > 0) {
      void nav.setAppBadge?.(pendingCount)?.catch(() => {});
    } else {
      void nav.clearAppBadge?.()?.catch(() => {});
    }
  } catch {
    // Ignore unsupported badge API errors.
  }
}

function openDb(): Promise<IDBDatabase> | null {
  if (typeof indexedDB === "undefined" || isSharedDeviceMode()) return null;
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(OUTBOX_DB_NAME, OUTBOX_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OUTBOX_QUEUE_STORE)) {
        db.createObjectStore(OUTBOX_QUEUE_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(OUTBOX_FAILED_STORE)) {
        db.createObjectStore(OUTBOX_FAILED_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch(() => {
    dbPromise = null;
    return Promise.reject(new Error("Outbox IndexedDB unavailable"));
  });
  return dbPromise;
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const dbp = openDb();
  if (!dbp) return [];
  const db = await dbp;
  return new Promise<T[]>((resolve, reject) => {
    const req = db.transaction(storeName, "readonly").objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const dbp = openDb();
  if (!dbp) return;
  const db = await dbp;
  return new Promise<void>((resolve, reject) => {
    const req = db.transaction(storeName, "readwrite").objectStore(storeName).put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(storeName: string, id: string): Promise<void> {
  const dbp = openDb();
  if (!dbp) return;
  const db = await dbp;
  return new Promise<void>((resolve, reject) => {
    const req = db.transaction(storeName, "readwrite").objectStore(storeName).delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbClear(storeName: string): Promise<void> {
  const dbp = openDb();
  if (!dbp) return;
  const db = await dbp;
  return new Promise<void>((resolve, reject) => {
    const req = db.transaction(storeName, "readwrite").objectStore(storeName).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function refreshCounts(): Promise<void> {
  const [queue, failed] = await Promise.all([listOutbox(), listFailed()]);
  cachedQueueCount = queue.length;
  cachedFailedCount = failed.length;
  emit();
}

export function getOutboxCountsSnapshot(): { queued: number; failed: number } {
  return cachedCountsSnapshot;
}

export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== "undefined" && !listenersAttached) {
    listenersAttached = true;
    void refreshCounts();
  }
  return () => listeners.delete(listener);
}

export async function listOutbox(): Promise<OutboxEntry[]> {
  if (isSharedDeviceMode() || typeof indexedDB === "undefined") {
    return sortOutboxEntries(Array.from(memoryQueue.values()));
  }
  try {
    return sortOutboxEntries(await idbGetAll<OutboxEntry>(OUTBOX_QUEUE_STORE));
  } catch {
    return sortOutboxEntries(Array.from(memoryQueue.values()));
  }
}

export async function listFailed(): Promise<FailedEntry[]> {
  const items = isSharedDeviceMode() || typeof indexedDB === "undefined"
    ? Array.from(memoryFailed.values())
    : await idbGetAll<FailedEntry>(OUTBOX_FAILED_STORE).catch(() => Array.from(memoryFailed.values()));
  return [...items].sort((a, b) => b.failedAt - a.failedAt);
}

export async function recordFailedWrite(input: Omit<FailedEntry, "id" | "failedAt"> & { id?: string }): Promise<void> {
  const entry: FailedEntry = {
    id: input.id ?? makeIdempotencyKey(),
    uid: input.uid,
    kind: input.kind,
    label: input.label,
    message: input.message,
    status: input.status,
    createdAt: input.createdAt,
    failedAt: Date.now(),
    entry: input.entry,
  };
  if (isSharedDeviceMode() || typeof indexedDB === "undefined") {
    memoryFailed.set(entry.id, entry);
    const capped = capFailedEntries(Array.from(memoryFailed.values()));
    memoryFailed.clear();
    for (const item of capped) memoryFailed.set(item.id, item);
  } else {
    try {
      await idbPut(OUTBOX_FAILED_STORE, entry);
      const all = await idbGetAll<FailedEntry>(OUTBOX_FAILED_STORE);
      if (all.length > OUTBOX_MAX_FAILED) {
        const sorted = [...all].sort((a, b) => b.failedAt - a.failedAt);
        await Promise.all(sorted.slice(OUTBOX_MAX_FAILED).map((old) => idbDelete(OUTBOX_FAILED_STORE, old.id)));
      }
    } catch {
      memoryFailed.set(entry.id, entry);
    }
  }
  await refreshCounts();
}

export async function removeFailed(id: string): Promise<void> {
  memoryFailed.delete(id);
  await idbDelete(OUTBOX_FAILED_STORE, id).catch(() => {});
  await refreshCounts();
}

export async function retryFailed(id: string, getToken?: () => Promise<string | null>): Promise<void> {
  const all = await listFailed();
  const target = all.find((f) => f.id === id);
  if (!target) return;
  await removeFailed(id);
  if (target.entry) {
    await enqueueOutbox({
      uid: target.entry.uid,
      method: target.entry.method,
      path: target.entry.path,
      body: target.entry.body,
      idempotencyKey: target.entry.idempotencyKey,
      label: target.entry.label,
    });
    if (getToken) {
      await flushOutbox({ getToken, force: true });
    }
  }
}

export async function enqueueOutbox(input: {
  uid: string;
  method: OutboxEntry["method"];
  path: string;
  body?: unknown;
  idempotencyKey?: string;
  label?: string;
}): Promise<OutboxEntry> {
  // Safety guard: never enqueue AI calls or Google write routes.
  if (input.path.startsWith("/api/ai/") || input.path.includes("/google/")) {
    throw new Error("AI and Google write requests cannot be queued offline.");
  }

  const now = Date.now();
  const entry: OutboxEntry = {
    id: makeIdempotencyKey(),
    uid: input.uid,
    method: input.method,
    path: input.path,
    body: input.body,
    idempotencyKey: input.idempotencyKey ?? makeIdempotencyKey(),
    attempts: 0,
    createdAt: now,
    nextAttemptAt: now,
    label: input.label,
  };

  if (isSharedDeviceMode() || typeof indexedDB === "undefined") {
    memoryQueue.set(entry.id, entry);
  } else {
    try {
      await idbPut(OUTBOX_QUEUE_STORE, entry);
    } catch {
      memoryQueue.set(entry.id, entry);
    }
  }

  await refreshCounts();
  void requestBackgroundSync();
  return entry;
}

export async function removeOutbox(id: string): Promise<void> {
  memoryQueue.delete(id);
  await idbDelete(OUTBOX_QUEUE_STORE, id).catch(() => {});
  await refreshCounts();
}

export async function clearOutbox(): Promise<void> {
  clearScheduledRetry();
  memoryQueue.clear();
  memoryFailed.clear();
  await idbClear(OUTBOX_QUEUE_STORE).catch(() => {});
  await idbClear(OUTBOX_FAILED_STORE).catch(() => {});
  await refreshCounts();
}

export async function deleteOutboxDb(): Promise<void> {
  clearScheduledRetry();
  memoryQueue.clear();
  memoryFailed.clear();
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // Ignore close errors.
    }
    dbPromise = null;
  }
  if (typeof indexedDB !== "undefined") {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(OUTBOX_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  }
  cachedQueueCount = 0;
  cachedFailedCount = 0;
  emit();
}

export async function requestBackgroundSync(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const syncReg = reg as (ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    }) | undefined;
    if (syncReg?.sync) {
      await syncReg.sync.register("sl-outbox");
    }
  } catch {
    // Background Sync is optional; online/visibilitychange/app-start handle flushing.
  }
}

export async function flushOutbox(options: {
  getToken: () => Promise<string | null>;
  currentUid?: string;
  force?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ sent: number; failed: number; remaining: number }> {
  lastFlushOptions = {
    getToken: options.getToken,
    currentUid: options.currentUid,
    fetchImpl: options.fetchImpl,
  };
  if (flushPromise) return flushPromise;

  flushPromise = (async () => {
    const locked = await withWebLock("sl-flush", async () => {
      const fetchFn = options.fetchImpl ?? fetch;
      const entries = await listOutbox();
      let sent = 0;
      let failed = 0;
      const now = Date.now();

      for (const entry of entries) {
        if (options.currentUid && entry.uid !== options.currentUid) continue;
        if (!options.force && entry.nextAttemptAt > now) continue;

        let token: string | null = null;
        try {
          token = await options.getToken();
        } catch {
          break;
        }
        if (!token) break;

        const attempts = entry.attempts + 1;
        try {
          const res = await fetchFn(entry.path, {
            method: entry.method,
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              "Idempotency-Key": entry.idempotencyKey,
            },
            body: entry.body !== undefined ? JSON.stringify(entry.body) : undefined,
          });

          const decision = classifyOutboxResult({ status: res.status, attemptsAfterTry: attempts });
          if (decision === "done") {
            memoryQueue.delete(entry.id);
            await idbDelete(OUTBOX_QUEUE_STORE, entry.id).catch(() => {});
            sent++;
          } else if (decision === "failed") {
            memoryQueue.delete(entry.id);
            await idbDelete(OUTBOX_QUEUE_STORE, entry.id).catch(() => {});
            await recordFailedWrite({
              uid: entry.uid,
              kind: "outbox",
              label: entry.label ?? `${entry.method} ${entry.path}`,
              message: `Server returned HTTP ${res.status}`,
              status: res.status,
              createdAt: entry.createdAt,
              entry: { ...entry, attempts },
            });
            failed++;
          } else {
            const updated: OutboxEntry = {
              ...entry,
              attempts,
              nextAttemptAt: Date.now() + backoffDelayMs(attempts),
            };
            if (isSharedDeviceMode() || typeof indexedDB === "undefined") {
              memoryQueue.set(updated.id, updated);
            } else {
              await idbPut(OUTBOX_QUEUE_STORE, updated).catch(() => memoryQueue.set(updated.id, updated));
            }
          }
        } catch {
          // Network failure: stop flushing remaining entries for now, update backoff.
          const updated: OutboxEntry = {
            ...entry,
            attempts,
            nextAttemptAt: Date.now() + backoffDelayMs(attempts),
          };
          if (attempts >= OUTBOX_MAX_ATTEMPTS) {
            memoryQueue.delete(entry.id);
            await idbDelete(OUTBOX_QUEUE_STORE, entry.id).catch(() => {});
            await recordFailedWrite({
              uid: entry.uid,
              kind: "outbox",
              label: entry.label ?? `${entry.method} ${entry.path}`,
              message: "Network error after maximum retries",
              createdAt: entry.createdAt,
              entry: updated,
            });
            failed++;
          } else if (isSharedDeviceMode() || typeof indexedDB === "undefined") {
            memoryQueue.set(updated.id, updated);
          } else {
            await idbPut(OUTBOX_QUEUE_STORE, updated).catch(() => memoryQueue.set(updated.id, updated));
          }
          break;
        }
      }

      const remainingList = await listOutbox();
      cachedQueueCount = remainingList.length;
      cachedFailedCount = (await listFailed()).length;
      emit();
      scheduleNextOutboxRetry(remainingList);
      return { sent, failed, remaining: remainingList.length };
    });

    if (!locked.acquired || !locked.result) {
      const remainingList = await listOutbox();
      return { sent: 0, failed: 0, remaining: remainingList.length };
    }
    return locked.result;
  })().finally(() => {
    flushPromise = null;
  });

  return flushPromise;
}
