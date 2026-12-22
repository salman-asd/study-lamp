import {
  clearAllDraftUnsyncedIds,
  clearDraftUnsynced,
  markDraftUnsynced,
  reconcileDraftUnsyncedIds,
} from "@/lib/offline/syncIds";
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
  /** Server body revision the draft was based on. Missing on legacy drafts. */
  baseRev?: number;
  /** Writes of this draft that were sent but not yet confirmed by the server. */
  sent?: SentWrite[];
  /** Set aside copy of an older draft: it is only ever saved as a new note. */
  stashed?: boolean;
  savedAt: number;
}

export interface SentWrite {
  rev: number;
  digest: string;
}

export interface NoteDraft {
  json: unknown;
  savedAt: number;
  baseRev: number | null;
  sent: SentWrite[];
}

export interface ListedDraft extends NoteDraft {
  pageId: string;
  draftKey: string;
  stashed: boolean;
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

const draftListeners = new Set<() => void>();

/** Subscribe to local draft additions/removals (for the sync chip and background sender). */
export function subscribeDrafts(listener: () => void): () => void {
  draftListeners.add(listener);
  return () => draftListeners.delete(listener);
}

function notifyDraftsChanged(): void {
  for (const listener of draftListeners) listener();
}

const localLockTails = new Map<string, Promise<void>>();

/**
 * Serializes read/save/delete work for one page draft across tabs via the Web Locks API,
 * with an in-tab queue fallback when Web Locks is unavailable. Not re-entrant: callers
 * that already hold the lock for a page use the `*Unlocked` helpers.
 */
export async function withDraftLock<T>(uid: string, pageId: string, fn: () => Promise<T>): Promise<T> {
  const name = `study-lamp-note-draft:${uid}:${pageId}`;
  const locks = typeof navigator !== "undefined" && "locks" in navigator
    ? (navigator.locks as unknown as { request?: (name: string, callback: () => Promise<T>) => Promise<T> })
    : null;
  if (locks && typeof locks.request === "function") {
    return locks.request(name, () => fn());
  }
  const previous = localLockTails.get(name) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => current);
  localLockTails.set(name, tail);
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (localLockTails.get(name) === tail) localLockTails.delete(name);
  }
}

const openNoteName = (uid: string, pageId: string) => `study-lamp-note-open:${uid}:${pageId}`;
const openNotesInTab = new Map<string, number>();

type LockCallback = (lock: unknown) => unknown;
type LockRequest = (name: string, options: { mode?: "shared" | "exclusive"; ifAvailable?: boolean }, callback: LockCallback) => Promise<unknown>;

function lockRequest(): LockRequest | null {
  if (typeof navigator === "undefined" || !("locks" in navigator)) return null;
  const locks = navigator.locks as unknown as { request?: LockRequest } | undefined;
  return typeof locks?.request === "function" ? locks.request.bind(locks) : null;
}

/**
 * Marks a note as open in an editor (any tab) until the returned function is called,
 * so the background sender leaves its live draft alone. Resolves once any send that
 * is already running for this note has finished (or after `maxWaitMs`).
 */
export async function holdOpenNote(uid: string, pageId: string, maxWaitMs = 6_000): Promise<() => void> {
  const name = openNoteName(uid, pageId);
  openNotesInTab.set(name, (openNotesInTab.get(name) ?? 0) + 1);
  let releaseLock: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    releaseLock();
    const left = (openNotesInTab.get(name) ?? 1) - 1;
    if (left <= 0) openNotesInTab.delete(name);
    else openNotesInTab.set(name, left);
  };
  const request = lockRequest();
  if (request) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, maxWaitMs);
      void request(name, { mode: "shared" }, () => {
        clearTimeout(timer);
        resolve();
        return held;
      }).catch(() => resolve());
    });
  }
  return release;
}

/** Runs `fn` only when no editor has this note open; returns `skipped` otherwise. */
export async function runIfNoteClosed<T>(uid: string, pageId: string, skipped: T, fn: () => Promise<T>): Promise<T> {
  const name = openNoteName(uid, pageId);
  if (openNotesInTab.has(name)) return skipped;
  const request = lockRequest();
  if (!request) return fn();
  return (await request(name, { mode: "exclusive", ifAvailable: true }, (lock) => (lock ? fn() : skipped))) as T;
}

export function isNoteOpenInTab(uid: string, pageId: string): boolean {
  return openNotesInTab.has(openNoteName(uid, pageId));
}

/** SHA-256 of a note's JSON, used to recognise our own unconfirmed writes later. */
export async function contentDigest(json: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(json)));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readDraftRecords(db: IDBDatabase): Promise<DraftRecord[]> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(DRAFTS_STORE, "readonly").objectStore(DRAFTS_STORE).getAll();
    request.onsuccess = () => resolve(request.result as DraftRecord[]);
    request.onerror = () => reject(request.error);
  });
}

function putDraftRecord(db: IDBDatabase, record: DraftRecord, removeKey?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DRAFTS_STORE, "readwrite");
    const store = tx.objectStore(DRAFTS_STORE);
    store.put(record);
    if (removeKey) store.delete(removeKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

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

export const OFFLINE_NOTES_CHANGED_EVENT = "study-lamp:offline-notes-changed";

export function isNotePinnedOffline(uid: string, pageId: string): boolean {
  return getPinnedNoteIds(uid).has(pageId);
}

export function setNotesPinnedOffline(uid: string, pageIds: string[], pinned: boolean): Set<string> {
  const next = getPinnedNoteIds(uid);
  for (const pageId of pageIds) {
    if (pinned) next.add(pageId);
    else next.delete(pageId);
  }
  if (typeof window !== "undefined") {
    try {
      if (next.size === 0) window.localStorage.removeItem(`${PINNED_NOTES_KEY_PREFIX}${uid}`);
      else window.localStorage.setItem(`${PINNED_NOTES_KEY_PREFIX}${uid}`, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage errors.
    }
  }
  return next;
}

export function setNotePinnedOffline(uid: string, pageId: string, pinned: boolean): Set<string> {
  return setNotesPinnedOffline(uid, [pageId], pinned);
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

export async function saveDraft(
  uid: string,
  pageId: string,
  json: unknown,
  baseRev?: number | null,
): Promise<void> {
  return withDraftLock(uid, pageId, () => saveDraftUnlocked(uid, pageId, json, baseRev));
}

/** Draft writer for callers that already hold `withDraftLock(uid, pageId)`. */
export async function saveDraftUnlocked(
  uid: string,
  pageId: string,
  json: unknown,
  baseRev?: number | null,
): Promise<void> {
  const dbp = openDb();
  if (!dbp) throw new Error("Encrypted offline note storage is unavailable");
  const db = await dbp;
  const encrypted = await encryptLocal(uid, `draft:${pageId}`, JSON.stringify(json));
  const record: DraftRecord = {
    key: keyOf(uid, pageId),
    uid,
    pageId,
    encrypted,
    savedAt: Date.now(),
  };
  if (typeof baseRev === "number" && Number.isFinite(baseRev)) record.baseRev = baseRev;
  const previous = await readRecord<DraftRecord>(db, DRAFTS_STORE, record.key);
  if (previous?.sent) record.sent = previous.sent;
  await putDraftRecord(db, record);
  markDraftUnsynced("note", pageId);
  notifyDraftsChanged();
}

/** Remembers that the draft's content was sent as revision `rev` without server confirmation. */
export async function markDraftSent(uid: string, pageId: string, json: unknown, rev: number): Promise<void> {
  await withDraftLock(uid, pageId, () => markDraftSentUnlocked(uid, pageId, json, rev));
}

/** For callers that already hold `withDraftLock(uid, pageId)`. */
export async function markDraftSentUnlocked(uid: string, pageId: string, json: unknown, rev: number): Promise<void> {
  const digest = await contentDigest(json);
  const dbp = openDb();
  if (!dbp) return;
  const db = await dbp;
  const record = await readRecord<DraftRecord>(db, DRAFTS_STORE, keyOf(uid, pageId));
  if (!record) return;
  const sent = [...(record.sent ?? []).filter((item) => item.rev !== rev), { rev, digest }].slice(-5);
  await putDraftRecord(db, { ...record, sent });
}

/**
 * Sets the live draft aside so that new typing cannot overwrite it. The background
 * sender saves a stashed draft as a separate note.
 */
export async function stashDraft(uid: string, pageId: string): Promise<boolean> {
  return withDraftLock(uid, pageId, async () => {
    const dbp = openDb();
    if (!dbp) return false;
    const db = await dbp;
    const liveKey = keyOf(uid, pageId);
    const record = await readRecord<DraftRecord>(db, DRAFTS_STORE, liveKey);
    if (!record) return false;
    await putDraftRecord(db, { ...record, key: `${liveKey}:stash:${crypto.randomUUID()}`, stashed: true }, liveKey);
    notifyDraftsChanged();
    return true;
  });
}

async function readDraftRecord(uid: string, record: DraftRecord): Promise<NoteDraft> {
  const baseRev = typeof record.baseRev === "number" && Number.isFinite(record.baseRev) ? record.baseRev : null;
  let json: unknown;
  if (record.encrypted) {
    json = JSON.parse(await decryptLocal(uid, `draft:${record.pageId}`, record.encrypted)) as unknown;
  } else if (record.json !== undefined) {
    json = record.json;
  } else {
    throw new Error("Saved note draft has an unsupported format");
  }
  return { json, savedAt: record.savedAt, baseRev, sent: record.sent ?? [] };
}

export async function loadDraft(uid: string, pageId: string, draftKey?: string): Promise<NoteDraft | null> {
  const dbp = openDb();
  if (!dbp) return null;
  try {
    const db = await dbp;
    const record = await readRecord<DraftRecord>(db, DRAFTS_STORE, draftKey ?? keyOf(uid, pageId));
    if (!record) return null;
    return await readDraftRecord(uid, record);
  } catch (error) {
    console.error("Could not read the encrypted note draft", error);
    return null;
  }
}

export async function clearDraft(uid: string, pageId: string): Promise<void> {
  return withDraftLock(uid, pageId, () => clearDraftUnlocked(uid, pageId));
}

export async function clearDraftByKey(uid: string, pageId: string, draftKey?: string): Promise<void> {
  return withDraftLock(uid, pageId, () => clearDraftUnlocked(uid, pageId, draftKey));
}

/** Deletes all drafts (live and stashed) for a page, e.g. when permanently deleting the note. */
export async function clearDraftsForPage(uid: string, pageId: string): Promise<void> {
  return withDraftLock(uid, pageId, async () => {
    const dbp = openDb();
    if (!dbp) return;
    const db = await dbp;
    const records = await readDraftRecords(db);
    const keys = records.filter((r) => r.uid === uid && r.pageId === pageId).map((r) => r.key);
    if (keys.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(DRAFTS_STORE, "readwrite");
        const store = tx.objectStore(DRAFTS_STORE);
        for (const key of keys) store.delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    clearDraftUnsynced("note", pageId);
    notifyDraftsChanged();
  });
}

/** Deletes the live draft only if nothing was typed since it was read. */
export async function clearDraftIfUnchanged(uid: string, pageId: string, savedAt: number): Promise<void> {
  return withDraftLock(uid, pageId, async () => {
    const draft = await loadDraft(uid, pageId);
    if (draft && draft.savedAt === savedAt) await clearDraftUnlocked(uid, pageId);
  });
}

/** Draft deleter for callers that already hold `withDraftLock(uid, pageId)`. */
export async function clearDraftUnlocked(uid: string, pageId: string, draftKey?: string): Promise<void> {
  const dbp = openDb();
  if (!dbp) return;
  const db = await dbp;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(DRAFTS_STORE, "readwrite");
    tx.objectStore(DRAFTS_STORE).delete(draftKey ?? keyOf(uid, pageId));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const remaining = await readDraftRecords(db);
  if (!remaining.some((r) => r.uid === uid && r.pageId === pageId)) clearDraftUnsynced("note", pageId);
  notifyDraftsChanged();
}

/** All decryptable drafts for a user, used by the background sender. */
export async function listDrafts(uid: string): Promise<ListedDraft[]> {
  const dbp = openDb();
  if (!dbp) return [];
  try {
    const db = await dbp;
    const records = await readDraftRecords(db);
    const userRecords = records.filter((r) => r.uid === uid);
    reconcileDraftUnsyncedIds("note", new Set(userRecords.map((r) => r.pageId)));
    const out: ListedDraft[] = [];
    for (const record of userRecords) {
      try {
        out.push({
          ...(await readDraftRecord(uid, record)),
          pageId: record.pageId,
          draftKey: record.key,
          stashed: record.stashed === true,
        });
      } catch (error) {
        console.error("Could not read an encrypted note draft", error);
      }
    }
    return out;
  } catch {
    return [];
  }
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
  clearAllDraftUnsyncedIds();
  notifyDraftsChanged();
}

export async function listOfflineBodyIds(uid: string): Promise<string[]> {
  return Object.keys(await listOfflineBodyRevs(uid));
}

/** Cached offline body revisions per page, used to refresh changed notes. */
export async function listOfflineBodyRevs(uid: string): Promise<Record<string, number>> {
  const dbp = openDb();
  if (!dbp) return {};
  try {
    const db = await dbp;
    const records = await new Promise<OfflineBodyRecord[]>((resolve, reject) => {
      const request = db.transaction(OFFLINE_BODIES_STORE, "readonly").objectStore(OFFLINE_BODIES_STORE).getAll();
      request.onsuccess = () => resolve(request.result as OfflineBodyRecord[]);
      request.onerror = () => reject(request.error);
    });
    const out: Record<string, number> = {};
    for (const record of records) {
      if (record.uid === uid) out[record.pageId] = record.rev;
    }
    return out;
  } catch {
    return {};
  }
}

/** Space used by encrypted offline note copies and drafts (bytes), never counting other files. */
export async function getOfflineNoteStorageBytes(uid: string): Promise<number> {
  const dbp = openDb();
  if (!dbp) return 0;
  try {
    const db = await dbp;
    const bodies = await new Promise<OfflineBodyRecord[]>((resolve, reject) => {
      const request = db.transaction(OFFLINE_BODIES_STORE, "readonly").objectStore(OFFLINE_BODIES_STORE).getAll();
      request.onsuccess = () => resolve(request.result as OfflineBodyRecord[]);
      request.onerror = () => reject(request.error);
    });
    const drafts = await new Promise<DraftRecord[]>((resolve, reject) => {
      const request = db.transaction(DRAFTS_STORE, "readonly").objectStore(DRAFTS_STORE).getAll();
      request.onsuccess = () => resolve(request.result as DraftRecord[]);
      request.onerror = () => reject(request.error);
    });
    let bytes = 0;
    for (const record of bodies) {
      if (record.uid === uid) bytes += record.encrypted.ciphertext.byteLength;
    }
    for (const record of drafts) {
      if (record.uid === uid && record.encrypted) bytes += record.encrypted.ciphertext.byteLength;
    }
    return bytes;
  } catch {
    return 0;
  }
}

/**
 * Removes cached offline note copies and pins so space can be freed.
 * Unsent drafts are always kept.
 */
export async function removeAllOfflineNoteCopies(uid: string): Promise<void> {
  const dbp = openDb();
  if (dbp) {
    try {
      const db = await dbp;
      const records = await new Promise<OfflineBodyRecord[]>((resolve, reject) => {
        const request = db.transaction(OFFLINE_BODIES_STORE, "readonly").objectStore(OFFLINE_BODIES_STORE).getAll();
        request.onsuccess = () => resolve(request.result as OfflineBodyRecord[]);
        request.onerror = () => reject(request.error);
      });
      const keys = records.filter((record) => record.uid === uid).map((record) => record.key);
      if (keys.length > 0) {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(OFFLINE_BODIES_STORE, "readwrite");
          const store = tx.objectStore(OFFLINE_BODIES_STORE);
          for (const key of keys) store.delete(key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
    } catch (error) {
      console.error("Could not remove offline note copies", error);
    }
  }
  setNotesPinnedOffline(uid, Array.from(getPinnedNoteIds(uid)), false);
  setMakeAllNotesOfflineEnabled(uid, false);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(OFFLINE_NOTES_CHANGED_EVENT));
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
    const userRecords = records.filter((r) => r.uid === uid);
    reconcileDraftUnsyncedIds("note", new Set(userRecords.map((r) => r.pageId)));
    return userRecords.length;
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
  clearAllDraftUnsyncedIds();
  notifyDraftsChanged();
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}
