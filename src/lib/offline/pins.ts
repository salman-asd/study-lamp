/**
 * Pinned Study Materials (Step O6).
 * Files live in unversioned Cache Storage "sl-pin-v1" keyed by https://<origin>/__pin/<docId>/<rev>.
 * Signed URLs are NEVER written to IndexedDB or Cache Storage.
 */

import { isSharedDeviceMode } from "@/lib/offline/outbox";

export const PIN_CACHE_NAME = "sl-pin-v1";
export const PINS_DB_NAME = "study-lamp-pins";
export const PINS_DB_VERSION = 1;
export const PINS_STORE = "pins";

export const MAX_RECENT_PINS = 5;
export const DEFAULT_PIN_CAP_BYTES = 500 * 1024 * 1024;

export interface PinRecord {
  docId: string;
  uid: string;
  title: string;
  fileType: string;
  size: number;
  rev: string;
  pinnedAt: number;
  lastOpenedAt: number;
  source: "manual" | "recent";
}

export function buildPinCacheKey(origin: string, docId: string, rev: string): string {
  const safeDocId = encodeURIComponent(docId);
  const safeRev = encodeURIComponent(rev || "v1");
  return `${origin.replace(/\/$/, "")}/__pin/${safeDocId}/${safeRev}`;
}

export function totalPinnedBytes(records: PinRecord[]): number {
  return records.reduce((sum, r) => sum + (Number.isFinite(r.size) && r.size > 0 ? r.size : 0), 0);
}

/**
 * Selects oldest "recent" pins to remove so at most MAX_RECENT_PINS remain
 * and total size stays within capBytes. Manual pins are NEVER auto-trimmed.
 */
export function selectRecentToTrim(
  records: PinRecord[],
  capBytes = DEFAULT_PIN_CAP_BYTES,
  incomingBytes = 0,
): PinRecord[] {
  const recents = records
    .filter((r) => r.source === "recent")
    .sort((a, b) => a.lastOpenedAt - b.lastOpenedAt);

  const toRemove: PinRecord[] = [];
  let recentCount = recents.length;
  let currentBytes = totalPinnedBytes(records) + Math.max(0, incomingBytes);

  for (const candidate of recents) {
    if (recentCount <= MAX_RECENT_PINS && currentBytes <= capBytes) break;
    toRemove.push(candidate);
    recentCount--;
    currentBytes -= Math.max(0, candidate.size);
  }
  return toRemove;
}

export function canFitUnderCap(params: {
  records: PinRecord[];
  incomingBytes: number;
  capBytes: number;
}): { fits: boolean; afterTrimBytes: number; wouldTrim: PinRecord[] } {
  const wouldTrim = selectRecentToTrim(params.records, params.capBytes, params.incomingBytes);
  const trimSet = new Set(wouldTrim.map((r) => r.docId));
  const keptBytes = totalPinnedBytes(params.records.filter((r) => !trimSet.has(r.docId)));
  const afterTrimBytes = keptBytes + Math.max(0, params.incomingBytes);
  return {
    fits: afterTrimBytes <= params.capBytes,
    afterTrimBytes,
    wouldTrim,
  };
}

export type SourceResolution =
  | { source: "pin"; updateAvailable: boolean }
  | { source: "network"; updateAvailable: boolean };

export function resolveSourceDecision(params: {
  pin: PinRecord | null;
  online: boolean;
  currentRev: string;
}): SourceResolution {
  if (!params.pin) {
    return { source: "network", updateAvailable: false };
  }
  const revChanged = Boolean(params.currentRev && params.pin.rev && params.pin.rev !== params.currentRev);
  if (!params.online) {
    return { source: "pin", updateAvailable: false };
  }
  if (!revChanged) {
    return { source: "pin", updateAvailable: false };
  }
  return { source: "network", updateAvailable: true };
}

export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
}

// ---------- Browser IndexedDB + Cache Storage helpers ----------

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> | null {
  if (typeof indexedDB === "undefined" || isSharedDeviceMode()) return null;
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(PINS_DB_NAME, PINS_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PINS_STORE)) {
        db.createObjectStore(PINS_STORE, { keyPath: "docId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch(() => {
    dbPromise = null;
    throw new Error("Offline file index is unavailable");
  });
  return dbPromise;
}

export async function listPins(uid?: string): Promise<PinRecord[]> {
  const dbp = openDb();
  if (!dbp) return [];
  try {
    const db = await dbp;
    const all = await new Promise<PinRecord[]>((resolve, reject) => {
      const req = db.transaction(PINS_STORE, "readonly").objectStore(PINS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as PinRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    const filtered = uid ? all.filter((r) => r.uid === uid) : all;
    return filtered.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
  } catch {
    return [];
  }
}

export async function getPin(docId: string): Promise<PinRecord | null> {
  const dbp = openDb();
  if (!dbp) return null;
  try {
    const db = await dbp;
    return await new Promise<PinRecord | null>((resolve, reject) => {
      const req = db.transaction(PINS_STORE, "readonly").objectStore(PINS_STORE).get(docId);
      req.onsuccess = () => resolve((req.result as PinRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function putPin(record: PinRecord): Promise<void> {
  const dbp = openDb();
  if (!dbp) throw new Error("Offline files are disabled in shared-device mode.");
  const db = await dbp;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PINS_STORE, "readwrite");
    tx.objectStore(PINS_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deletePinRecord(docId: string): Promise<void> {
  const dbp = openDb();
  if (!dbp) return;
  const db = await dbp;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PINS_STORE, "readwrite");
    tx.objectStore(PINS_STORE).delete(docId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function unpinDocument(docId: string): Promise<void> {
  const existing = await getPin(docId);
  await deletePinRecord(docId);
  if (typeof caches !== "undefined" && typeof window !== "undefined") {
    try {
      const cache = await caches.open(PIN_CACHE_NAME);
      if (existing) {
        await cache.delete(buildPinCacheKey(window.location.origin, docId, existing.rev));
      } else {
        const keys = await cache.keys();
        const prefix = `${window.location.origin}/__pin/${encodeURIComponent(docId)}/`;
        await Promise.all(keys.filter((r) => r.url.startsWith(prefix)).map((r) => cache.delete(r)));
      }
    } catch {
      // Ignore cache delete errors.
    }
  }
}

export async function getPinnedBlobUrl(docId: string): Promise<{ url: string; pin: PinRecord } | null> {
  if (typeof caches === "undefined" || typeof window === "undefined") return null;
  const pin = await getPin(docId);
  if (!pin) return null;
  try {
    const cache = await caches.open(PIN_CACHE_NAME);
    const key = buildPinCacheKey(window.location.origin, docId, pin.rev);
    const res = await cache.match(key);
    if (!res) return null;
    const blob = await res.blob();
    if (blob.size <= 0) return null;
    await putPin({ ...pin, lastOpenedAt: Date.now() }).catch(() => {});
    return { url: URL.createObjectURL(blob), pin };
  } catch {
    return null;
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getStorageEstimate(): Promise<{
  usage: number;
  quota: number;
  persisted: boolean;
}> {
  if (typeof navigator === "undefined" || !navigator.storage) {
    return { usage: 0, quota: 0, persisted: false };
  }
  try {
    const [est, persisted] = await Promise.all([
      navigator.storage.estimate ? navigator.storage.estimate() : Promise.resolve({ usage: 0, quota: 0 }),
      navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false),
    ]);
    return {
      usage: est.usage ?? 0,
      quota: est.quota ?? 0,
      persisted,
    };
  } catch {
    return { usage: 0, quota: 0, persisted: false };
  }
}

export async function pinDocumentFromUrl(params: {
  uid: string;
  docId: string;
  title: string;
  fileType: string;
  rev: string;
  source: "manual" | "recent";
  fetchUrl: () => Promise<string>;
  capBytes?: number;
  signal?: AbortSignal;
  onProgress?: (loaded: number, total: number) => void;
}): Promise<PinRecord> {
  if (isSharedDeviceMode()) {
    throw new Error("Offline files are disabled in shared-device mode.");
  }
  if (typeof caches === "undefined" || typeof window === "undefined") {
    throw new Error("Offline file storage is unavailable in this browser.");
  }

  const capBytes = params.capBytes ?? DEFAULT_PIN_CAP_BYTES;
  const signedUrl = await params.fetchUrl();
  const response = await fetch(signedUrl, { signal: params.signal });
  if (!response.ok) {
    throw new Error(`Could not download file (HTTP ${response.status}).`);
  }
  const contentType = response.headers.get("content-type") || "application/octet-stream";
  const contentLength = Number(response.headers.get("content-length") || "0");

  // Stream with progress reporting when body reader is available.
  let blob: Blob;
  if (response.body && params.onProgress) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        params.onProgress(loaded, contentLength);
      }
    }
    blob = new Blob(chunks as BlobPart[], { type: contentType });
  } else {
    blob = await response.blob();
  }

  return storePinnedBlob(params, blob, contentType, capBytes);
}

/** Keeps bytes a reader has already downloaded, so opening a file does not fetch it twice. */
export async function pinDocumentBlob(
  params: Omit<PinDetails, "source"> & { blob: Blob; capBytes?: number },
): Promise<PinRecord> {
  if (isSharedDeviceMode()) throw new Error("Offline files are disabled in shared-device mode.");
  if (typeof caches === "undefined" || typeof window === "undefined") {
    throw new Error("Offline file storage is unavailable in this browser.");
  }
  return storePinnedBlob({ ...params, source: "recent" }, params.blob, params.blob.type || "application/octet-stream", params.capBytes ?? DEFAULT_PIN_CAP_BYTES);
}

interface PinDetails {
  uid: string;
  docId: string;
  title: string;
  fileType: string;
  rev: string;
  source: "manual" | "recent";
}

async function storePinnedBlob(params: PinDetails, blob: Blob, contentType: string, capBytes: number): Promise<PinRecord> {
  if (blob.size <= 0) {
    throw new Error("Downloaded file is empty.");
  }

  const existing = (await listPins()).filter((r) => r.docId !== params.docId);
  const fit = canFitUnderCap({ records: existing, incomingBytes: blob.size, capBytes });
  if (!fit.fits) {
    const usedMb = (totalPinnedBytes(existing) / (1024 * 1024)).toFixed(1);
    const capMb = (capBytes / (1024 * 1024)).toFixed(0);
    throw new Error(`Not enough offline space (${usedMb} MB of ${capMb} MB used). Remove some offline files first.`);
  }

  for (const trim of fit.wouldTrim) {
    await unpinDocument(trim.docId);
  }

  const cache = await caches.open(PIN_CACHE_NAME);
  const cacheKey = buildPinCacheKey(window.location.origin, params.docId, params.rev);
  const storedResponse = new Response(blob, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(blob.size),
    },
  });

  try {
    await cache.put(cacheKey, storedResponse);
  } catch (error: unknown) {
    if (isQuotaExceededError(error)) {
      const oldestRecent = existing
        .filter((r) => r.source === "recent")
        .sort((a, b) => a.lastOpenedAt - b.lastOpenedAt)[0];
      if (oldestRecent) {
        await unpinDocument(oldestRecent.docId);
        await cache.put(
          cacheKey,
          new Response(blob, {
            status: 200,
            headers: { "Content-Type": contentType, "Content-Length": String(blob.size) },
          }),
        );
      } else {
        throw new Error("Browser storage quota is full. Free space or remove offline files.");
      }
    } else {
      throw error;
    }
  }

  const now = Date.now();
  const record: PinRecord = {
    docId: params.docId,
    uid: params.uid,
    title: params.title,
    fileType: params.fileType,
    size: blob.size,
    rev: params.rev || "v1",
    pinnedAt: now,
    lastOpenedAt: now,
    source: params.source,
  };
  await putPin(record);

  if (params.source === "manual") {
    void requestPersistentStorage();
  }
  return record;
}

export async function clearAllPins(): Promise<void> {
  if (typeof caches !== "undefined") {
    await caches.delete(PIN_CACHE_NAME).catch(() => {});
  }
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // Ignore.
    }
    dbPromise = null;
  }
  if (typeof indexedDB !== "undefined") {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(PINS_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  }
}
