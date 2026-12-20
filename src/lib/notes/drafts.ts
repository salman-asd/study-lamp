import { markItemUnsynced } from "@/lib/offline/syncIds";
import { AUTO_CACHE_NOTES_LIMIT, selectNotesToEvict, type CachedNoteEntry } from "@/lib/notes/offlineNotes";

/** Encrypted device-local Note drafts and offline key material. */
const DB_NAME = "study-lamp-note-drafts";
const DRAFTS_STORE = "drafts";
const OFFLINE_BODIES_STORE = "offlineBodies";
const DEVICE_KEYS_STORE = "deviceKeys";
const SECRETS_STORE = "offlineSecrets";
const VERSION = 3;
const PINNED_NOTES_KEY_PREFIX = "sl.pinnedNotes.";
const MAKE_ALL_NOTES_KEY_PREFIX = "sl.makeAllNotes.";

interface DraftRecord {
  key: string;
  uid: string;
  pageId: string;
  encrypted?: { iv: ArrayBuffer; ciphertext: ArrayBuffer };
  json?: unknown;
  savedAt: number;
}

interface DeviceKeyRecord {
  uid: string;
  key: CryptoKey;
}

interface SecretRecord {
  uid: string;
  iv: ArrayBuffer;
  ciphertext: ArrayBuffer;
}

interface OfflineBodyRecord {
  key: string;
  uid: string;
  pageId: string;
  rev: number;
  store: "inline" | "drive";
  encrypted: { iv: ArrayBuffer; ciphertext: ArrayBuffer };
  savedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> | null {
  if (typeof indexedDB === "undefined") return null;
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DRAFTS_STORE)) db.createObjectStore(DRAFTS_STORE, { keyPath: "key" });
      if (!db.objectStoreNames.contains(OFFLINE_BODIES_STORE)) db.createObjectStore(OFFLINE_BODIES_STORE, { keyPath: "key" });
      if (!db.objectStoreNames.contains(DEVICE_KEYS_STORE)) db.createObjectStore(DEVICE_KEYS_STORE, { keyPath: "uid" });
      if (!db.objectStoreNames.contains(SECRETS_STORE)) db.createObjectStore(SECRETS_STORE, { keyPath: "uid" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(() => {
    dbPromise = null;
    throw new Error("Draft storage is unavailable");
  });
  return dbPromise;
}

const keyOf = (uid: string, pageId: string) => `${uid}:${pageId}`;

function readRecord<T>(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName, "readonly").objectStore(storeName).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function getDeviceKey(uid: string): Promise<CryptoKey> {
  const dbp = openDb();
  if (!dbp) throw new Error("Encrypted offline storage is unavailable");
  const db = await dbp;
  const existing = await readRecord<DeviceKeyRecord>(db, DEVICE_KEYS_STORE, uid);
  if (existing) return existing.key;

  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  try {
    await new Promise<void>((resolve, reject) => {
      const request = db.transaction(DEVICE_KEYS_STORE, "readwrite").objectStore(DEVICE_KEYS_STORE)
        .add({ uid, key } satisfies DeviceKeyRecord);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    return key;
  } catch (error) {
    const raced = await readRecord<DeviceKeyRecord>(db, DEVICE_KEYS_STORE, uid);
    if (raced) return raced.key;
    throw error;
  }
}

async function encryptLocal(uid: string, purpose: string, value: string): Promise<{ iv: ArrayBuffer; ciphertext: ArrayBuffer }> {
  const key = await getDeviceKey(uid);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(`${uid}:${purpose}`) },
    key,
    new TextEncoder().encode(value),
  );
  return { iv: iv.buffer, ciphertext };
}

async function decryptLocal(uid: string, purpose: string, encrypted: { iv: ArrayBuffer; ciphertext: ArrayBuffer }): Promise<string> {
  const key = await getDeviceKey(uid);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(encrypted.iv), additionalData: new TextEncoder().encode(`${uid}:${purpose}`) },
    key,
    encrypted.ciphertext,
  );
  return new TextDecoder().decode(plaintext);
}

export function getPinnedNoteIds(uid: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(`${PINNED_NOTES_KEY_PREFIX}${uid}`);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function isNotePinnedOffline(uid: string, pageId: string): boolean {
  return getPinnedNoteIds(uid).has(pageId);
}

export function setNotePinnedOffline(uid: string, pageId: string, pinned: boolean): Set<string> {
  const next = getPinnedNoteIds(uid);
  if (pinned) next.add(pageId);
  else next.delete(pageId);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(`${PINNED_NOTES_KEY_PREFIX}${uid}`, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage errors.
    }
  }
  return next;
}

export function isMakeAllNotesOfflineEnabled(uid: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(`${MAKE_ALL_NOTES_KEY_PREFIX}${uid}`) === "1";
  } catch {
    return false;
  }
}

export function setMakeAllNotesOfflineEnabled(uid: string, enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${MAKE_ALL_NOTES_KEY_PREFIX}${uid}`, enabled ? "1" : "0");
  } catch {
    // Ignore storage errors.
  }
}

export async function saveDraft(uid: string, pageId: string, json: unknown): Promise<void> {
  const dbp = openDb();
  if (!dbp) throw new Error("Encrypted offline note storage is unavailable");
  const db = await dbp;
  const encrypted = await encryptLocal(uid, `draft:${pageId}`, JSON.stringify(json));
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(DRAFTS_STORE, "readwrite");
    tx.objectStore(DRAFTS_STORE).put({ key: keyOf(uid, pageId), uid, pageId, encrypted, savedAt: Date.now() } satisfies DraftRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  markItemUnsynced("note", pageId);
}

export async function loadDraft(uid: string, pageId: string): Promise<{ json: unknown; savedAt: number } | null> {
  const dbp = openDb();
  if (!dbp) return null;
  try {
    const db = await dbp;
    const record = await readRecord<DraftRecord>(db, DRAFTS_STORE, keyOf(uid, pageId));
    if (!record) return null;
    if (record.encrypted) {
      return { json: JSON.parse(await decryptLocal(uid, `draft:${pageId}`, record.encrypted)) as unknown, savedAt: record.savedAt };
    }
    if (record.json !== undefined) {
      const legacy = { json: record.json, savedAt: record.savedAt };
      await saveDraft(uid, pageId, legacy.json);
      return legacy;
    }
    throw new Error("Saved note draft has an unsupported format");
  } catch (error) {
    console.error("Could not read the encrypted note draft", error);
    return null;
  }
}

export async function clearDraft(uid: string, pageId: string): Promise<void> {
  const dbp = openDb();
  if (!dbp) return;
  const db = await dbp;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(DRAFTS_STORE, "readwrite");
    tx.objectStore(DRAFTS_STORE).delete(keyOf(uid, pageId));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveOfflineBody(
  uid: string,
  pageId: string,
  content: unknown,
  rev: number,
  store: "inline" | "drive",
  options?: { skipEvict?: boolean },
): Promise<void> {
  const dbp = openDb();
  if (!dbp) throw new Error("Encrypted offline note storage is unavailable");
  const encrypted = await encryptLocal(uid, `body:${pageId}`, JSON.stringify(content));
  const db = await dbp;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_BODIES_STORE, "readwrite");
    tx.objectStore(OFFLINE_BODIES_STORE).put({
      key: keyOf(uid, pageId),
      uid,
      pageId,
      rev,
      store,
      encrypted,
      savedAt: Date.now(),
    } satisfies OfflineBodyRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await pruneOfflineBodies(db, uid, options?.skipEvict || isMakeAllNotesOfflineEnabled(uid));
}

async function pruneOfflineBodies(db: IDBDatabase, uid: string, keepAllForUser: boolean): Promise<void> {
  const records = await new Promise<OfflineBodyRecord[]>((resolve, reject) => {
    const request = db.transaction(OFFLINE_BODIES_STORE, "readonly").objectStore(OFFLINE_BODIES_STORE).getAll();
    request.onsuccess = () => resolve(request.result as OfflineBodyRecord[]);
    request.onerror = () => reject(request.error);
  });

  const keysToDelete = new Set<string>();

  if (!keepAllForUser) {
    const pinned = getPinnedNoteIds(uid);
    const userEntries: CachedNoteEntry[] = records
      .filter((r) => r.uid === uid)
      .map((r) => ({ pageId: r.pageId, savedAt: r.savedAt, pinned: pinned.has(r.pageId) }));
    for (const evictedPageId of selectNotesToEvict(userEntries, AUTO_CACHE_NOTES_LIMIT)) {
      keysToDelete.add(keyOf(uid, evictedPageId));
    }
  }

  // Hard device storage cap safety guard (100 MB across cached bodies).
  const remaining = [...records]
    .filter((r) => !keysToDelete.has(r.key))
    .sort((a, b) => b.savedAt - a.savedAt);
  let totalBytes = 0;
  for (const record of remaining) {
    const size = record.encrypted.ciphertext.byteLength;
    if (totalBytes + size > 100 * 1024 * 1024) {
      keysToDelete.add(record.key);
    } else {
      totalBytes += size;
    }
  }

  if (keysToDelete.size === 0) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_BODIES_STORE, "readwrite");
    const store = tx.objectStore(OFFLINE_BODIES_STORE);
    for (const key of keysToDelete) store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadOfflineBody(
  uid: string,
  pageId: string,
): Promise<{ content: unknown; rev: number; store: "inline" | "drive" } | null> {
  const dbp = openDb();
  if (!dbp) return null;
  try {
    const db = await dbp;
    const record = await readRecord<OfflineBodyRecord>(db, OFFLINE_BODIES_STORE, keyOf(uid, pageId));
    if (!record) return null;
    return {
      content: JSON.parse(await decryptLocal(uid, `body:${pageId}`, record.encrypted)) as unknown,
      rev: record.rev,
      store: record.store,
    };
  } catch (error) {
    console.error("Could not read the encrypted offline note copy", error);
    return null;
  }
}

export async function clearOfflineBody(uid: string, pageId: string): Promise<void> {
  const dbp = openDb();
  if (!dbp) return;
  const db = await dbp;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_BODIES_STORE, "readwrite");
    tx.objectStore(OFFLINE_BODIES_STORE).delete(keyOf(uid, pageId));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function cacheOfflineSecret(uid: string, secret: string): Promise<void> {
  const dbp = openDb();
  if (!dbp) throw new Error("Encrypted offline storage is unavailable");
  const encrypted = await encryptLocal(uid, "note-key", secret);
  const db = await dbp;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SECRETS_STORE, "readwrite");
    tx.objectStore(SECRETS_STORE).put({ uid, ...encrypted } satisfies SecretRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadOfflineSecret(uid: string): Promise<string | null> {
  const dbp = openDb();
  if (!dbp) return null;
  try {
    const db = await dbp;
    const record = await readRecord<SecretRecord>(db, SECRETS_STORE, uid);
    return record ? await decryptLocal(uid, "note-key", record) : null;
  } catch (error) {
    console.error("Could not read the locally protected note key", error);
    return null;
  }
}

export async function clearAllDrafts(): Promise<void> {
  const dbp = openDb();
  if (!dbp) return;
  const db = await dbp;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(DRAFTS_STORE, "readwrite");
    tx.objectStore(DRAFTS_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listOfflineBodyIds(uid: string): Promise<string[]> {
  const dbp = openDb();
  if (!dbp) return [];
  try {
    const db = await dbp;
    const records = await new Promise<OfflineBodyRecord[]>((resolve, reject) => {
      const request = db.transaction(OFFLINE_BODIES_STORE, "readonly").objectStore(OFFLINE_BODIES_STORE).getAll();
      request.onsuccess = () => resolve(request.result as OfflineBodyRecord[]);
      request.onerror = () => reject(request.error);
    });
    return records.filter((r) => r.uid === uid).map((r) => r.pageId);
  } catch {
    return [];
  }
}

export async function countOfflineBodies(uid: string): Promise<number> {
  return (await listOfflineBodyIds(uid)).length;
}

export async function countDrafts(uid: string): Promise<number> {
  const dbp = openDb();
  if (!dbp) return 0;
  try {
    const db = await dbp;
    const records = await new Promise<DraftRecord[]>((resolve, reject) => {
      const request = db.transaction(DRAFTS_STORE, "readonly").objectStore(DRAFTS_STORE).getAll();
      request.onsuccess = () => resolve(request.result as DraftRecord[]);
      request.onerror = () => reject(request.error);
    });
    return records.filter((r) => r.uid === uid).length;
  } catch {
    return 0;
  }
}

/**
 * Deletes the entire encrypted note-drafts IndexedDB (drafts, offlineBodies,
 * deviceKeys, offlineSecrets) on sign-out / account switch (B14 / O9).
 */
export async function deleteNoteDraftsDb(): Promise<void> {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // Ignore close errors.
    }
    dbPromise = null;
  }
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}

/** Drafts older than 30 days are useless; delete them when a page opens (F10). */
export async function clearStaleDraft(
  uid: string,
  pageId: string,
  maxAgeMs = 30 * 24 * 60 * 60 * 1000
): Promise<boolean> {
  const draft = await loadDraft(uid, pageId);
  if (!draft) return false;
  if (Date.now() - draft.savedAt < maxAgeMs) return false;
  await clearDraft(uid, pageId);
  return true;
}
