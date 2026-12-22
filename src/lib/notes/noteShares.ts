/**
 * Read-only, encrypted snapshots of a note (v16 N7). Each share has its own random
 * key: the note key is never shared. The link carries the key after `#`, which is
 * not sent to the server; invited emails read it from `private/key`.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "@/lib/firestore/instrumented";
import { db } from "@/lib/firebase";
import { encryptString, decryptString, importDataKey, decodeBody, encodeBody } from "./crypto";
import { getPage, loadBody, createPage, saveBody, decryptMetaFields, listPages } from "./data";
import { contentDigest } from "./drafts";
import { plainTextOf } from "./excerpt";
import { orderBetween } from "./tree";
import {
  isNoteShareActive,
  normalizeShareEmails,
  NOTE_SHARE_LIMIT_BYTES,
  type NoteShareRecord,
} from "./noteShareRules";

export * from "./noteShareRules";

const COLLECTION = "noteShares";
const KEY_ID = "share-k1";

export interface NoteShareOwnerInfo {
  key: string;
  sourcePageId: string;
  digest: string;
}

export interface OwnNoteShare extends NoteShareOwnerInfo {
  record: NoteShareRecord;
}

export interface NoteShareSettings {
  linkEnabled: boolean;
  recipientEmails: string[];
  expiresAt: Date | null;
}

const shareRef = (shareId: string) => doc(db, COLLECTION, shareId);
const keyRef = (shareId: string) => doc(db, COLLECTION, shareId, "private", "key");
const ownerRef = (shareId: string) => doc(db, COLLECTION, shareId, "private", "owner");

function b64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

export function createNoteShareKey(): string {
  return b64Url(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}

export function noteShareUrl(shareId: string, key: string): string {
  return `${window.location.origin}/share/note/${shareId}#k=${encodeURIComponent(key)}`;
}

async function readNote(uid: string, pageId: string): Promise<{ title: string; content: unknown; digest: string }> {
  const page = await getPage(uid, pageId);
  if (!page || page.status === "trashed") throw new Error("This note is not available.");
  const body = await loadBody(uid, pageId);
  if (!body.content) throw new Error("This note is empty, so there is nothing to share yet.");
  const title = (await decryptMetaFields(uid, pageId, page)).title || "Untitled";
  return { title, content: body.content, digest: await contentDigest([title, body.content]) };
}

/** Fingerprint of the note as it is now, to show "changes not published". */
export async function currentNoteDigest(uid: string, pageId: string): Promise<string> {
  return (await readNote(uid, pageId)).digest;
}

/** Creates a share, or replaces the snapshot of `existing`. */
export async function publishNoteShare(
  uid: string,
  pageId: string,
  settings: NoteShareSettings,
  existing: OwnNoteShare | null,
): Promise<{ shareId: string; key: string }> {
  const note = await readNote(uid, pageId);
  const encoded = await encodeBody(note.content);
  const key = existing?.key ?? createNoteShareKey();
  const cryptoKey = await importDataKey(key);
  const shareId = existing?.record.id ?? crypto.randomUUID();
  const aad = `note-share|${shareId}`;
  const titleCipher = await encryptString(cryptoKey, note.title, `${aad}|title`, KEY_ID);
  const bodyCipher = await encryptString(
    cryptoKey,
    JSON.stringify({ b: encoded.b, comp: encoded.comp }),
    `${aad}|body`,
    KEY_ID,
  );
  // The stored text is what counts against Firestore's document limit.
  if (bodyCipher.length > NOTE_SHARE_LIMIT_BYTES) throw new Error("This note is too large to share.");

  const batch = writeBatch(db);
  const snapshot = {
    titleCipher,
    bodyCipher,
    comp: encoded.comp,
    bytes: encoded.bytes,
    linkEnabled: settings.linkEnabled,
    recipientEmails: normalizeShareEmails(settings.recipientEmails),
    expiresAt: settings.expiresAt ? Timestamp.fromDate(settings.expiresAt) : null,
    revokedAt: null,
    updatedAt: serverTimestamp(),
  };
  if (existing) batch.update(shareRef(shareId), snapshot);
  else batch.set(shareRef(shareId), { ...snapshot, ownerUid: uid, createdAt: serverTimestamp() });
  batch.set(keyRef(shareId), { key });
  batch.set(ownerRef(shareId), { key, sourcePageId: pageId, digest: note.digest });
  await batch.commit();
  return { shareId, key };
}

export async function updateNoteShare(shareId: string, patch: Partial<NoteShareSettings>): Promise<void> {
  await updateDoc(shareRef(shareId), {
    ...(patch.linkEnabled !== undefined ? { linkEnabled: patch.linkEnabled } : {}),
    ...(patch.recipientEmails !== undefined ? { recipientEmails: normalizeShareEmails(patch.recipientEmails) } : {}),
    ...(patch.expiresAt !== undefined
      ? { expiresAt: patch.expiresAt ? Timestamp.fromDate(patch.expiresAt) : null }
      : {}),
    updatedAt: serverTimestamp(),
  });
}

/** Stops sharing and deletes the ciphertext. Copies people already saved stay with them. */
export async function revokeNoteShare(shareId: string): Promise<void> {
  await updateDoc(shareRef(shareId), {
    revokedAt: serverTimestamp(),
    linkEnabled: false,
    recipientEmails: [],
    titleCipher: "",
    bodyCipher: "",
    updatedAt: serverTimestamp(),
  });
  await deleteDoc(keyRef(shareId)).catch(() => {});
}

export async function getNoteShare(shareId: string): Promise<NoteShareRecord | null> {
  const snap = await getDoc(shareRef(shareId));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() } as NoteShareRecord;
}

/** The share key of an invited (or own) share; null when this account may not read it. */
export async function readNoteShareKey(shareId: string): Promise<string | null> {
  try {
    const snap = await getDoc(keyRef(shareId));
    const key: unknown = snap.exists() ? snap.data().key : null;
    return typeof key === "string" ? key : null;
  } catch {
    return null;
  }
}

async function withOwnerInfo(record: NoteShareRecord): Promise<OwnNoteShare | null> {
  const snap = await getDoc(ownerRef(record.id));
  if (!snap.exists()) return null;
  const data = snap.data() as Partial<NoteShareOwnerInfo>;
  if (typeof data.key !== "string" || typeof data.sourcePageId !== "string") return null;
  return { record, key: data.key, sourcePageId: data.sourcePageId, digest: data.digest ?? "" };
}

async function listOwnRecords(uid: string): Promise<NoteShareRecord[]> {
  const snap = await getDocs(query(collection(db, COLLECTION), where("ownerUid", "==", uid), limit(100)));
  return snap.docs.map((item) => ({ id: item.id, ...item.data() }) as NoteShareRecord);
}

/** Your shares that were not stopped. */
export async function listOwnNoteShares(uid: string): Promise<OwnNoteShare[]> {
  const records = (await listOwnRecords(uid)).filter((record) => !record.revokedAt);
  const shares = await Promise.all(records.map((record) => withOwnerInfo(record)));
  return shares.filter((share): share is OwnNoteShare => share !== null);
}

export async function findNoteShare(uid: string, pageId: string): Promise<OwnNoteShare | null> {
  return (await listOwnNoteShares(uid)).find((share) => share.sourcePageId === pageId) ?? null;
}

/** Active shares that list this verified email. */
export async function listNoteSharesForEmail(email: string): Promise<NoteShareRecord[]> {
  const snap = await getDocs(
    query(collection(db, COLLECTION), where("recipientEmails", "array-contains", email.trim().toLowerCase()), limit(50)),
  );
  return snap.docs
    .map((item) => ({ id: item.id, ...item.data() }) as NoteShareRecord)
    .filter((record) => isNoteShareActive(record));
}

export async function decryptNoteShare(
  record: NoteShareRecord,
  key: string,
): Promise<{ title: string; content: unknown }> {
  const cryptoKey = await importDataKey(key);
  const aad = `note-share|${record.id}`;
  const [title, bodyEnvelope] = await Promise.all([
    decryptString(cryptoKey, record.titleCipher, `${aad}|title`, KEY_ID),
    decryptString(cryptoKey, record.bodyCipher, `${aad}|body`, KEY_ID),
  ]);
  const payload = JSON.parse(bodyEnvelope) as { b: string; comp: "gz" | "none" };
  return { title, content: await decodeBody(payload) };
}

export async function saveSharedNoteCopy(uid: string, title: string, content: unknown): Promise<string> {
  const pages = await listPages(uid);
  const topLevel = pages.filter((page) => page.parentId === null && page.status !== "trashed");
  const lastOrder = topLevel.reduce<number | null>(
    (max, page) => (max === null || page.order > max ? page.order : max),
    null,
  );
  const page = await createPage(uid, null, orderBetween(lastOrder, null), 1, title, [], plainTextOf(content));
  await saveBody(uid, page.id, content, { expectedRev: 0, store: "inline", queueOffline: false, strictRev: true });
  return page.id;
}
