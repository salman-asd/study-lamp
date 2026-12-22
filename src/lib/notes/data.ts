/**
 * Client-side data layer for the Notes feature (v11.2 F3).
 * Everything textual is encrypted in the browser before it reaches Firestore.
 *   - metadata (title/tags/excerpt) -> notePages/{pageId}
 *   - body (Tiptap JSON) -> notePageBodies/{pageId}, or an encrypted Drive blob
 * Every write returns or throws; callers decide what the user sees.
 */
import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocFromCache,
  getDocFromServer,
  collection,
  query,
  orderBy,
  limit,
  writeBatch,
  Timestamp,
} from "@/lib/firestore/instrumented";
import { readDoc, readDocLocalFirst, readLocalFirst } from "@/lib/firestore/readThrough";
import { getConnectivityState } from "@/lib/offline/connectivity";
import { FirebaseError } from "firebase/app";
import { db } from "@/lib/firebase";
import { awaitFirestoreWrite } from "@/lib/firestore/offlineWrite";
import { clearItemUnsynced, markItemUnsynced } from "@/lib/offline/syncIds";
import { clearDraftsForPage, clearOfflineBody, loadOfflineBody, saveOfflineBody } from "./drafts";
import { getNoteCryptoKey, getNoteKeyId, refreshNoteKey } from "./keyCache";
import { encryptString, decryptString, encodeBody, decodeBody, buildAAD, NoteCryptoError } from "./crypto";
import type { NotePageMeta, NotePageBody, NoteTemplate, NoteSearchHit } from "@/types";
import { getBlobClient } from "@/lib/blobClientBrowser";
import { cachedReadWithMeta, invalidate, setCachedReadValue } from "@/lib/readCache";
import { MAX_PAGES } from "./tree";

const PAGES_COLLECTION = "notePages";
const BODIES_COLLECTION = "notePageBodies";
const TEMPLATES_COLLECTION = "noteTemplates";

export class NoteConflictError extends Error {
  constructor() {
    super("Page changed elsewhere");
    this.name = "NoteConflictError";
  }
}

export class NoteLoadError extends Error {
  constructor(
    public reason: "decrypt" | "drive" | "network",
    message: string
  ) {
    super(message);
    this.name = "NoteLoadError";
  }
}

export interface SaveResult {
  rev: number;
  store: "inline" | "drive";
  storedBytes: number;
  /** False when the write was queued locally and the server has not confirmed it yet. */
  confirmed: boolean;
  /** Set when the write was queued: settles when the server accepts or rejects it. */
  ack?: Promise<void>;
}

export interface LoadedBody {
  content: unknown | null;
  rev: number;
  store: "inline" | "drive";
}

const isPermissionDenied = (e: unknown) => e instanceof FirebaseError && e.code === "permission-denied";
const pagesCacheKey = (uid: string) => `notes:${uid}:pages`;
const invalidatePages = (uid: string) => invalidate(`notes:${uid}:`);

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Runs a decrypt with the cached key. If it fails (for example the server key
 * changed after the device copy was cached), refetches the key once and retries.
 */
async function withFreshKeyRetry<T>(
  uid: string,
  attempt: (key: CryptoKey, keyId: string) => Promise<T>,
): Promise<T> {
  const [key, keyId] = await Promise.all([getNoteCryptoKey(uid), getNoteKeyId(uid)]);
  try {
    return await attempt(key, keyId);
  } catch (first) {
    try {
      const fresh = await refreshNoteKey(uid);
      return await attempt(fresh.key, fresh.keyId);
    } catch {
      throw first;
    }
  }
}

async function decryptMetaField(
  key: CryptoKey,
  keyId: string,
  text: string,
  uid: string,
  pageId: string,
  field: "title" | "tags" | "excerpt"
): Promise<string> {
  try {
    return await decryptString(key, text, buildAAD(uid, pageId, `m:${field}`), keyId);
  } catch (err) {
    if (!(err instanceof NoteCryptoError)) throw err;
    // Legacy pages wrote every metadata field with the shared "m" AAD.
    return decryptString(key, text, buildAAD(uid, pageId, "m"), keyId);
  }
}

export async function decryptMetaFields(
  uid: string,
  pageId: string,
  meta: Pick<NotePageMeta, "titleCiphertext" | "tagsCiphertext" | "excerptCiphertext">
) {
  return withFreshKeyRetry(uid, async (key, keyId) => {
    const [title, tagsJson, excerpt] = await Promise.all([
      decryptMetaField(key, keyId, meta.titleCiphertext, uid, pageId, "title"),
      decryptMetaField(key, keyId, meta.tagsCiphertext, uid, pageId, "tags"),
      decryptMetaField(key, keyId, meta.excerptCiphertext, uid, pageId, "excerpt"),
    ]);
    let tags: string[] = [];
    try {
      const parsed: unknown = JSON.parse(tagsJson);
      if (Array.isArray(parsed)) tags = parsed.filter((tag): tag is string => typeof tag === "string");
    } catch {
      tags = [];
    }
    return { title, tags, excerpt };
  });
}

export async function encryptMetaFields(
  uid: string,
  pageId: string,
  title: string,
  tags: string[],
  excerpt: string
) {
  const [key, keyId] = await Promise.all([getNoteCryptoKey(uid), getNoteKeyId(uid)]);
  const [titleCiphertext, tagsCiphertext, excerptCiphertext] = await Promise.all([
    encryptString(key, title, buildAAD(uid, pageId, "m:title"), keyId),
    encryptString(key, JSON.stringify(tags), buildAAD(uid, pageId, "m:tags"), keyId),
    encryptString(key, excerpt, buildAAD(uid, pageId, "m:excerpt"), keyId),
  ]);
  return { titleCiphertext, tagsCiphertext, excerptCiphertext };
}

export async function listPagesLocalFirst(
  uid: string,
  onFresh?: (pages: NotePageMeta[]) => void,
): Promise<{ items: NotePageMeta[]; fromCache: boolean; refreshPromise?: Promise<unknown> }> {
  const mapSnap = (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) =>
    snap.docs.map((d) => ({ id: d.id, ...d.data() }) as NotePageMeta);

  let refreshPromise: Promise<unknown> | undefined;
  const res = await cachedReadWithMeta(
    pagesCacheKey(uid),
    10 * 60_000,
    async () => {
      const q = query(
        collection(db, "users", uid, PAGES_COLLECTION),
        orderBy("order"),
        limit(MAX_PAGES + 50),
      );
      const readRes = await readLocalFirst(q, (freshSnap) => {
        const freshItems = mapSnap(freshSnap);
        setCachedReadValue(pagesCacheKey(uid), 10 * 60_000, freshItems, false);
        onFresh?.(freshItems);
      });
      refreshPromise = readRes.refreshPromise;
      return {
        data: mapSnap(readRes.data),
        fromCache: readRes.fromCache,
      };
    },
    { isOffline: () => typeof window !== "undefined" && getConnectivityState() !== "online" },
  );

  return {
    items: res.data,
    fromCache: res.fromCache,
    refreshPromise,
  };
}

export async function listPages(uid: string): Promise<NotePageMeta[]> {
  return (await listPagesLocalFirst(uid)).items;
}

export async function getPageFresh(uid: string, pageId: string): Promise<
  | { status: "ok"; page: NotePageMeta }
  | { status: "gone" }
  | { status: "error" }
> {
  try {
    const snap = await getDocFromServer(doc(db, "users", uid, PAGES_COLLECTION, pageId));
    if (!snap.exists()) return { status: "gone" };
    return { status: "ok", page: { id: snap.id, ...snap.data() } as NotePageMeta };
  } catch {
    return { status: "error" };
  }
}

export type ServerBodyLookup =
  | { status: "ok"; rev: number; content: unknown; store: "inline" | "drive" }
  | { status: "drive-unreachable" }
  | { status: "error" };

/** Reads and decrypts the server's current body for background draft sync. */
export async function loadBodyFromServer(uid: string, pageId: string): Promise<ServerBodyLookup> {
  try {
    const snap = await getDocFromServer(doc(db, "users", uid, BODIES_COLLECTION, pageId));
    if (!snap.exists()) {
      return { status: "ok", rev: 0, content: null, store: "inline" };
    }
    const body = snap.data() as NotePageBody;
    const aad = buildAAD(uid, pageId, "b");
    if (body.kind === "inline") {
      if (typeof body.content !== "string") return { status: "error" };
      const plain = await withFreshKeyRetry(uid, (key, keyId) =>
        decryptString(key, body.content as string, aad, keyId),
      );
      const content = await decodeBody({ b: plain, comp: body.comp });
      return { status: "ok", rev: body.rev, content, store: "inline" };
    }
    const result = await getBlobClient(uid).readRemote("page", body.key);
    if (result.source === "none" || result.source === "error" || !result.json) {
      return { status: "drive-unreachable" };
    }
    const blob = result.json as { v?: unknown; c?: "gz" | "none" };
    if (typeof blob.v !== "string") return { status: "error" };
    const plain = await withFreshKeyRetry(uid, (key, keyId) =>
      decryptString(key, blob.v as string, aad, keyId),
    );
    const content = await decodeBody({ b: plain, comp: blob.c ?? "gz" });
    return { status: "ok", rev: body.rev, content, store: "drive" };
  } catch {
    return { status: "error" };
  }
}

/**
 * Refreshes the offline copy of a note when the server has a newer body revision
 * (v16 N5: "Make all notes available" stays on and refreshes changed notes).
 * Returns "unchanged" without downloading a Drive blob when revisions match.
 */
export async function refreshOfflineBody(
  uid: string,
  pageId: string,
  cachedRev: number,
): Promise<"unchanged" | "updated" | "error"> {
  try {
    const snap = await getDocFromServer(doc(db, "users", uid, BODIES_COLLECTION, pageId));
    if (!snap.exists()) return "unchanged";
    const body = snap.data() as NotePageBody;
    if (body.rev <= cachedRev) return "unchanged";
    const aad = buildAAD(uid, pageId, "b");
    if (body.kind === "inline") {
      if (typeof body.content !== "string") return "error";
      const plain = await withFreshKeyRetry(uid, (key, keyId) =>
        decryptString(key, body.content as string, aad, keyId),
      );
      const content = await decodeBody({ b: plain, comp: body.comp });
      await saveOfflineBody(uid, pageId, content, body.rev, "inline");
      return "updated";
    }
    const result = await getBlobClient(uid).readRemote("page", body.key);
    if (result.source === "none" || result.source === "error" || !result.json) return "error";
    const blob = result.json as { v?: unknown; c?: "gz" | "none" };
    if (typeof blob.v !== "string") return "error";
    const plain = await withFreshKeyRetry(uid, (key, keyId) =>
      decryptString(key, blob.v as string, aad, keyId),
    );
    const content = await decodeBody({ b: plain, comp: blob.c ?? "gz" });
    await saveOfflineBody(uid, pageId, content, body.rev, "drive");
    return "updated";
  } catch {
    return "error";
  }
}

export async function getPage(uid: string, pageId: string): Promise<NotePageMeta | null> {
  try {
    const { data: snap } = await readDocLocalFirst(doc(db, "users", uid, PAGES_COLLECTION, pageId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as NotePageMeta;
  } catch {
    return null;
  }
}

export async function createPage(
  uid: string,
  parentId: string | null,
  order: number,
  depth: number,
  title: string = "Untitled",
  tags: string[] = [],
  excerpt: string = "",
  options?: { pageId?: string }
): Promise<NotePageMeta> {
  const pageId = options?.pageId ?? crypto.randomUUID();
  const encrypted = await encryptMetaFields(uid, pageId, title, tags, excerpt);
  const now = Timestamp.now();
  const meta: NotePageMeta = {
    id: pageId,
    parentId,
    order,
    depth,
    ...encrypted,
    status: "active",
    isFavorite: false,
    isTemplate: false,
    createdAt: now,
    updatedAt: now,
  };
  const { id: _id, ...docData } = meta;
  void _id;
  const writeResult = await awaitFirestoreWrite(
    setDoc(doc(db, "users", uid, PAGES_COLLECTION, pageId), docData),
    "Couldn't sync the new note. Reconnect and try again.",
  );
  if (writeResult.queued) markItemUnsynced("note", pageId);
  await saveOfflineBody(uid, pageId, { type: "doc", content: [{ type: "paragraph" }] }, 0, "inline")
    .catch(() => {});
  invalidatePages(uid);
  return meta;
}

type PageMetaUpdates = Partial<
  Pick<
    NotePageMeta,
    | "parentId"
    | "order"
    | "depth"
    | "titleCiphertext"
    | "tagsCiphertext"
    | "excerptCiphertext"
    | "status"
    | "isFavorite"
    | "isTemplate"
    | "templateId"
    | "bodyRef"
  >
> & {
  /** `null` clears the field in Firestore (the rules allow it). */
  deletedAt?: Timestamp | null;
};

/** Structural changes only. `updatedAt` means "last edited text" and is not touched here. */
export async function updatePageMeta(uid: string, pageId: string, updates: PageMetaUpdates): Promise<void> {
  const writeResult = await awaitFirestoreWrite(
    updateDoc(doc(db, "users", uid, PAGES_COLLECTION, pageId), { ...updates, updatedAt: Timestamp.now() }),
    "Couldn't sync the note changes. Reconnect and try again.",
  );
  if (writeResult.queued) markItemUnsynced("note", pageId);
  invalidatePages(uid);
}

/** Rewrite a level's sibling orders in one batch (v11.3 N6 rebalance). */
export async function updatePageOrders(
  uid: string,
  updates: Array<{ id: string; order: number; parentId?: string | null; depth?: number }>
): Promise<void> {
  if (updates.length === 0) return;
  const batch = writeBatch(db);
  for (const update of updates) {
    const patch: Record<string, unknown> = { order: update.order };
    if (update.parentId !== undefined) patch.parentId = update.parentId;
    if (update.depth !== undefined) patch.depth = update.depth;
    batch.update(doc(db, "users", uid, PAGES_COLLECTION, update.id), patch);
  }
  await awaitFirestoreWrite(batch.commit(), "Couldn't sync the note order. Reconnect and try again.");
  invalidatePages(uid);
}

/** Encrypts metadata text fields, then writes them (this is an edit, so updatedAt moves). */
export async function updatePageText(
  uid: string,
  pageId: string,
  fields: { title?: string; tags?: string[]; excerpt?: string }
): Promise<{
  titleCiphertext?: string;
  tagsCiphertext?: string;
  excerptCiphertext?: string;
  updatedAt: Timestamp;
}> {
  const [key, keyId] = await Promise.all([getNoteCryptoKey(uid), getNoteKeyId(uid)]);
  const patch: Record<string, string> = {};
  if (fields.title !== undefined) {
    patch.titleCiphertext = await encryptString(key, fields.title, buildAAD(uid, pageId, "m:title"), keyId);
  }
  if (fields.tags !== undefined) {
    patch.tagsCiphertext = await encryptString(
      key,
      JSON.stringify(fields.tags),
      buildAAD(uid, pageId, "m:tags"),
      keyId
    );
  }
  if (fields.excerpt !== undefined) {
    patch.excerptCiphertext = await encryptString(
      key,
      fields.excerpt,
      buildAAD(uid, pageId, "m:excerpt"),
      keyId
    );
  }
  const updatedAt = Timestamp.now();
  const writeResult = await awaitFirestoreWrite(
    updateDoc(doc(db, "users", uid, PAGES_COLLECTION, pageId), { ...patch, updatedAt }),
    "Couldn't sync the note details. Reconnect and try again.",
  );
  if (writeResult.queued) markItemUnsynced("note", pageId);
  invalidatePages(uid);
  return { ...patch, updatedAt };
}

/** Writes the last-edit time, excerpt and body pointer. Rate-limited by the caller. */
export async function touchPage(
  uid: string,
  pageId: string,
  fields: { excerpt?: string; bodyRef?: NotePageMeta["bodyRef"] }
): Promise<{ excerptCiphertext?: string; updatedAt: Timestamp }> {
  const patch: Record<string, unknown> = {};
  if (fields.excerpt !== undefined) {
    const [key, keyId] = await Promise.all([getNoteCryptoKey(uid), getNoteKeyId(uid)]);
    patch.excerptCiphertext = await encryptString(
      key,
      fields.excerpt,
      buildAAD(uid, pageId, "m:excerpt"),
      keyId
    );
  }
  if (fields.bodyRef !== undefined) patch.bodyRef = fields.bodyRef;
  const updatedAt = Timestamp.now();
  await awaitFirestoreWrite(
    updateDoc(doc(db, "users", uid, PAGES_COLLECTION, pageId), { ...patch, updatedAt }),
    "Couldn't sync the note changes. Reconnect and try again.",
  );
  invalidatePages(uid);
  return { excerptCiphertext: patch.excerptCiphertext as string | undefined, updatedAt };
}

export async function deletePage(uid: string, pageId: string, hard = false): Promise<void> {
  if (hard) {
    await deletePagesPermanently(uid, [pageId]);
    return;
  }
  await awaitFirestoreWrite(
    updateDoc(doc(db, "users", uid, PAGES_COLLECTION, pageId), {
      status: "trashed",
      deletedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    }),
    "Couldn't sync the note deletion. Reconnect and try again.",
  );
  invalidatePages(uid);
}

/**
 * Purge order per page: Drive blob -> body doc -> page doc, in batches of <= 400.
 * A failure aborts and leaves the page retryable; nothing is silently orphaned.
 */
export async function deletePagesPermanently(uid: string, pageIds: string[]): Promise<void> {
  if (typeof window !== "undefined" && getConnectivityState() !== "online") {
    throw new Error("Permanent delete requires an internet connection.");
  }
  const client = getBlobClient(uid);
  for (const pageId of pageIds) {
    await client.deleteRemote("page", pageId);
  }
  for (const pageId of pageIds) {
    await clearOfflineBody(uid, pageId);
    await clearDraftsForPage(uid, pageId).catch(() => {});
    clearItemUnsynced("note", pageId);
  }
  for (let start = 0; start < pageIds.length; start += 400) {
    const chunk = pageIds.slice(start, start + 400);
    const batch = writeBatch(db);
    for (const pageId of chunk) {
      batch.delete(doc(db, "users", uid, BODIES_COLLECTION, pageId));
      batch.delete(doc(db, "users", uid, PAGES_COLLECTION, pageId));
    }
    await batch.commit();
  }
  invalidatePages(uid);
}

export async function restorePage(uid: string, pageId: string): Promise<void> {
  await awaitFirestoreWrite(
    updateDoc(doc(db, "users", uid, PAGES_COLLECTION, pageId), {
      status: "active",
      deletedAt: null,
      updatedAt: Timestamp.now(),
    }),
    "Couldn't sync the note restore. Reconnect and try again.",
  );
  invalidatePages(uid);
}

export async function saveBody(
  uid: string,
  pageId: string,
  content: unknown,
  opts: {
    expectedRev: number;
    store: "inline" | "drive";
    queueOffline?: boolean;
    /** For background sync: fail instead of retrying on top of a newer server revision. */
    strictRev?: boolean;
    /** Override the offline write wait (defaults to 4 s when queueOffline is used). */
    writeWaitMs?: number;
  }
): Promise<SaveResult> {
  const [key, keyId] = await Promise.all([getNoteCryptoKey(uid), getNoteKeyId(uid)]);
  const { b, comp } = await encodeBody(content);
  const envelope = await encryptString(key, b, buildAAD(uid, pageId, "b"), keyId);
  const storedBytes = utf8Bytes(envelope);
  const bodyRef = doc(db, "users", uid, BODIES_COLLECTION, pageId);
  let expectedRev = opts.expectedRev;

  for (let attempt = 0; attempt < 4; attempt++) {
    const rev = expectedRev + 1;
    try {
      if (opts.store === "drive") {
        // Check before touching the Drive copy: it has no revision rule of its own.
        if (opts.strictRev && getConnectivityState() === "online") {
          const current = await getDocFromServer(bodyRef).catch(() => null);
          const currentRev = current?.exists() ? ((current.data().rev as number | undefined) ?? 0) : 0;
          if (currentRev > expectedRev) throw new NoteConflictError();
        }
        const client = getBlobClient(uid);
        await client.write("page", pageId, { v: envelope, c: comp, s: 1 });
        const flushed = await client.flush("page", pageId);
        if (!flushed) throw new Error("Google Drive did not accept the page");
      }

      const body = opts.store === "drive"
        ? { kind: "drive" as const, key: pageId, version: String(rev), bytes: storedBytes, rev }
        : { kind: "inline" as const, content: envelope, comp, bytes: storedBytes, rev };
      const write = setDoc(bodyRef, body);
      let confirmed = true;
      let ack: Promise<void> | undefined;
      if (opts.queueOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        const res = await awaitFirestoreWrite(
          write,
          "Couldn't sync this note. Reconnect and try again.",
          opts.writeWaitMs ?? (opts.queueOffline ? 4_000 : undefined),
        );
        if (res.queued) {
          confirmed = false;
          ack = write.then(() => undefined);
          ack.catch(() => {});
          markItemUnsynced("note", pageId);
        }
      } else {
        await write;
      }
      await saveOfflineBody(uid, pageId, content, rev, opts.store)
        .catch((error: unknown) => console.error("Could not cache the encrypted note for offline use", error));
      return { rev, store: opts.store, storedBytes, confirmed, ack };
    } catch (err) {
      if (!isPermissionDenied(err)) throw err;
      if (opts.strictRev) {
        // Only a newer revision is a conflict, and not when it already holds this text
        // (our own earlier write that was slow to answer).
        const server = await loadBodyFromServer(uid, pageId);
        if (server.status !== "ok" || server.rev <= expectedRev) throw err;
        if (JSON.stringify(server.content) === JSON.stringify(content)) {
          return { rev: server.rev, store: server.store, storedBytes, confirmed: true };
        }
        throw new NoteConflictError();
      }
      const current = await getDocFromServer(bodyRef).catch(() => null);
      const currentRev = current?.exists() ? ((current.data().rev as number | undefined) ?? 0) : 0;
      if (currentRev <= expectedRev) throw err;
      expectedRev = currentRev;
    }
  }
  throw new NoteConflictError();
}

async function decodeNoteBodySnapshot(
  uid: string,
  pageId: string,
  body: NotePageBody,
  cached: LoadedBody | null,
): Promise<LoadedBody> {
  const aad = buildAAD(uid, pageId, "b");

  if (body.kind === "inline") {
    if (typeof body.content !== "string") {
      throw new NoteLoadError("decrypt", "This page has an unsupported body format.");
    }
    try {
      const plain = await withFreshKeyRetry(uid, (key, keyId) =>
        decryptString(key, body.content as string, aad, keyId),
      );
      const content = await decodeBody({ b: plain, comp: body.comp });
      await saveOfflineBody(uid, pageId, content, body.rev, "inline")
        .catch((error: unknown) => console.error("Could not cache the encrypted note for offline use", error));
      return { content, rev: body.rev, store: "inline" };
    } catch {
      throw new NoteLoadError("decrypt", "This page could not be decrypted.");
    }
  }

  try {
    const result = await getBlobClient(uid).readThrough("page", body.key);
    if (result.source === "none" || result.source === "error" || !result.json) {
      if (cached) return cached;
      throw new NoteLoadError("drive", "Couldn't load this page from Google Drive.");
    }
    const blob = result.json as { v?: unknown; c?: "gz" | "none" };
    if (typeof blob.v !== "string") throw new NoteLoadError("drive", "Drive copy is not a valid page.");
    const plain = await withFreshKeyRetry(uid, (key, keyId) =>
      decryptString(key, blob.v as string, aad, keyId),
    );
    const content = await decodeBody({ b: plain, comp: blob.c ?? "gz" });
    await saveOfflineBody(uid, pageId, content, body.rev, "drive")
      .catch((error: unknown) => console.error("Could not cache the encrypted note for offline use", error));
    return { content, rev: body.rev, store: "drive" };
  } catch (error) {
    if (cached && error instanceof NoteLoadError && error.reason === "drive") return cached;
    if (cached && (error instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine))) return cached;
    if (error instanceof NoteCryptoError) throw new NoteLoadError("decrypt", "This page could not be decrypted.");
    throw error;
  }
}

export async function loadBody(
  uid: string,
  pageId: string,
  options?: { onFresh?: (fresh: LoadedBody) => void },
): Promise<LoadedBody> {
  const cached = await loadOfflineBody(uid, pageId);
  const bodyRef = doc(db, "users", uid, BODIES_COLLECTION, pageId);
  const offline = typeof window !== "undefined" && getConnectivityState() !== "online";

  // 1. Try Firestore local cache first for instant paint.
  try {
    const cacheSnap = await getDocFromCache(bodyRef);
    if (cacheSnap.exists()) {
      const body = cacheSnap.data() as NotePageBody;
      const decoded = await decodeNoteBodySnapshot(uid, pageId, body, cached);
      const best = cached && cached.rev > decoded.rev ? cached : decoded;
      if (!offline && options?.onFresh) {
        void readDoc(bodyRef)
          .then(async ({ data: serverSnap }) => {
            if (!serverSnap.exists()) return;
            const serverBody = serverSnap.data() as NotePageBody;
            const freshDecoded = await decodeNoteBodySnapshot(uid, pageId, serverBody, cached);
            options.onFresh?.(freshDecoded);
          })
          .catch(() => {});
      }
      return best;
    }
  } catch {
    // Cache miss — fall through to server (or encrypted offline body when offline).
  }

  if (offline) {
    return cached ?? { content: null, rev: 0, store: "inline" };
  }

  let snap;
  try {
    snap = (await readDoc(bodyRef)).data;
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
  if (!snap.exists()) return cached ?? { content: null, rev: 0, store: "inline" };

  const body = snap.data() as NotePageBody;
  const decoded = await decodeNoteBodySnapshot(uid, pageId, body, cached);
  if (cached && cached.rev > decoded.rev) return cached;
  return decoded;
}

export async function listTemplates(uid: string): Promise<NoteTemplate[]> {
  const q = query(collection(db, "users", uid, TEMPLATES_COLLECTION), limit(30));
  const { data: snap } = await readLocalFirst(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as NoteTemplate)
    .sort((a, b) => b.updatedAt.toMillis() - a.updatedAt.toMillis());
}

async function encryptTemplateContent(uid: string, templateId: string, content: unknown): Promise<string> {
  const [key, keyId] = await Promise.all([getNoteCryptoKey(uid), getNoteKeyId(uid)]);
  const { b } = await encodeBody(content);
  return encryptString(key, b, buildAAD(uid, templateId, "tpl"), keyId);
}

export async function createTemplate(uid: string, name: string, content: unknown): Promise<string> {
  const templateId = crypto.randomUUID();
  const encrypted = await encryptTemplateContent(uid, templateId, content);
  const now = Timestamp.now();
  const template: Omit<NoteTemplate, "id"> = {
    name,
    content: encrypted,
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(doc(db, "users", uid, TEMPLATES_COLLECTION, templateId), template);
  return templateId;
}

export async function updateTemplate(
  uid: string,
  templateId: string,
  updates: { name?: string; content?: unknown }
): Promise<void> {
  const patch: Record<string, unknown> = { updatedAt: Timestamp.now() };
  if (updates.name !== undefined) patch.name = updates.name;
  if (updates.content !== undefined) {
    patch.content = await encryptTemplateContent(uid, templateId, updates.content);
  }
  await updateDoc(doc(db, "users", uid, TEMPLATES_COLLECTION, templateId), patch);
}

export async function deleteTemplate(uid: string, templateId: string): Promise<void> {
  await deleteDoc(doc(db, "users", uid, TEMPLATES_COLLECTION, templateId));
}

/** Decrypt a stored template body back to Tiptap JSON. Legacy gzip is tried first. */
export async function loadTemplateBody(uid: string, template: NoteTemplate): Promise<unknown | null> {
  const aad = buildAAD(uid, template.id, "tpl");
  const decrypted = await withFreshKeyRetry(uid, (key, keyId) =>
    decryptString(key, template.content, aad, keyId),
  );
  try {
    return await decodeBody({ b: decrypted, comp: "gz" });
  } catch {
    try {
      return await decodeBody({ b: decrypted, comp: "none" });
    } catch {
      throw new NoteLoadError("decrypt", "This template could not be decrypted.");
    }
  }
}

export async function searchPages(uid: string, queryText: string): Promise<NoteSearchHit[]> {
  // Client-side search: titles/tags/excerpt only, everything stays encrypted at rest.
  const pages = await listPages(uid);
  const hits: NoteSearchHit[] = [];
  const needle = queryText.toLowerCase();

  for (const page of pages) {
    if (page.status !== "active") continue;
    const { title, tags, excerpt } = await decryptMetaFields(uid, page.id, page);
    const haystack = `${title} ${excerpt} ${tags.join(" ")}`.toLowerCase();
    if (haystack.includes(needle)) {
      hits.push({ pageId: page.id, title, excerpt, tags, updatedAt: page.updatedAt.toMillis() });
    }
  }

  return hits.sort((a, b) => b.updatedAt - a.updatedAt);
}
