import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "@/lib/firestore/instrumented";
import { db } from "@/lib/firebase";
import { encryptString, decryptString, importDataKey, decodeBody, encodeBody } from "./crypto";
import { getPage, loadBody, createPage, saveBody, decryptMetaFields } from "./data";
import { plainTextOf } from "./excerpt";
import { orderBetween } from "./tree";

export const NOTE_SHARE_LIMIT_BYTES = 700 * 1024;

export interface NoteShareRecord {
  id: string;
  ownerUid: string;
  titleCipher: string;
  bodyCipher: string;
  comp: "gz" | "none";
  bytes: number;
  linkEnabled: boolean;
  recipientEmails: string[];
  createdAt: unknown;
  updatedAt: unknown;
  expiresAt: unknown | null;
  revokedAt: unknown | null;
}

function b64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

export function createNoteShareKey(): string {
  return b64Url(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}

function normalizedEmails(emails: string[]): string[] {
  return Array.from(new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))).slice(0, 20);
}

export function noteShareUrl(shareId: string, key: string): string {
  return `${window.location.origin}/share/note/${shareId}#k=${encodeURIComponent(key)}`;
}

export async function publishNoteShare(
  uid: string,
  pageId: string,
  options: { key?: string; shareId?: string; linkEnabled?: boolean; recipientEmails?: string[]; expiresAt?: unknown | null } = {},
) {
  const page = await getPage(uid, pageId);
  if (!page || page.status === "trashed") throw new Error("This note is not available.");
  const body = await loadBody(uid, pageId);
  if (!body.content) throw new Error("This note could not be loaded.");
  const meta = await decryptMetaFields(uid, pageId, page);
  const encoded = await encodeBody(body.content);
  if (encoded.bytes > NOTE_SHARE_LIMIT_BYTES) throw new Error("This note is too large to share.");

  const key = options.key ?? createNoteShareKey();
  const cryptoKey = await importDataKey(key);
  const shareId = options.shareId ?? crypto.randomUUID();
  const aad = `note-share|${shareId}`;
  const titleCipher = await encryptString(cryptoKey, meta.title || "Untitled", `${aad}|title`, "share-k1");
  const bodyCipher = await encryptString(
    cryptoKey,
    JSON.stringify({ b: encoded.b, comp: encoded.comp }),
    `${aad}|body`,
    "share-k1",
  );
  const recipientEmails = normalizedEmails(options.recipientEmails ?? []);
  const record: Record<string, unknown> = {
    ownerUid: uid,
    titleCipher,
    bodyCipher,
    comp: encoded.comp,
    bytes: encoded.bytes,
    linkEnabled: options.linkEnabled ?? true,
    recipientEmails,
    expiresAt: options.expiresAt ?? null,
    revokedAt: null,
    updatedAt: serverTimestamp(),
  };
  if (!options.shareId) record.createdAt = serverTimestamp();

  await setDoc(doc(db, "noteShares", shareId), record, { merge: true });
  await setDoc(doc(db, "noteShares", shareId, "private", "key"), {
    key,
  }, { merge: true });
  await setDoc(doc(db, "noteShares", shareId, "private", "owner"), {
    key,
    sourcePageId: pageId,
  }, { merge: true });
  return { shareId, key };
}

export async function findNoteShare(uid: string, pageId: string): Promise<NoteShareRecord | null> {
  // Kept as a small owner-only lookup through the owner-private source index is not
  // modeled here; the dialog uses a deterministic share ID derived in callers if needed.
  return null;
}

export async function getNoteShare(shareId: string): Promise<NoteShareRecord | null> {
  const snap = await getDoc(doc(db, "noteShares", shareId));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() } as NoteShareRecord;
}

export async function updateNoteShare(
  shareId: string,
  patch: { linkEnabled?: boolean; recipientEmails?: string[]; expiresAt?: unknown | null; revoked?: boolean },
) {
  await updateDoc(doc(db, "noteShares", shareId), {
    ...(patch.linkEnabled !== undefined ? { linkEnabled: patch.linkEnabled } : {}),
    ...(patch.recipientEmails !== undefined ? { recipientEmails: normalizedEmails(patch.recipientEmails) } : {}),
    ...(patch.expiresAt !== undefined ? { expiresAt: patch.expiresAt } : {}),
    ...(patch.revoked ? { revokedAt: serverTimestamp(), linkEnabled: false } : {}),
    updatedAt: serverTimestamp(),
  });
}

export async function revokeNoteShare(shareId: string) {
  await updateDoc(doc(db, "noteShares", shareId), {
    revokedAt: serverTimestamp(),
    linkEnabled: false,
    bodyCipher: "",
    titleCipher: "",
    updatedAt: serverTimestamp(),
  });
}

export async function decryptNoteShare(
  record: NoteShareRecord,
  key: string,
): Promise<{ title: string; content: unknown }> {
  const cryptoKey = await importDataKey(key);
  const aad = `note-share|${record.id}`;
  const [title, bodyEnvelope] = await Promise.all([
    decryptString(cryptoKey, record.titleCipher, `${aad}|title`, "share-k1"),
    decryptString(cryptoKey, record.bodyCipher, `${aad}|body`, "share-k1"),
  ]);
  const payload = JSON.parse(bodyEnvelope) as { b: string; comp: "gz" | "none" };
  return { title, content: await decodeBody(payload) };
}

export async function saveSharedNoteCopy(uid: string, title: string, content: unknown): Promise<string> {
  const pages = await (await import("./data")).listPages(uid);
  const topLevel = pages.filter((page) => page.parentId === null && page.status !== "trashed");
  const lastOrder = topLevel.reduce<number | null>(
    (max, page) => (max === null || page.order > max ? page.order : max),
    null,
  );
  const page = await createPage(uid, null, orderBetween(lastOrder, null), 1, title, [], plainTextOf(content));
  await saveBody(uid, page.id, content, { expectedRev: 0, store: "inline", queueOffline: false, strictRev: true });
  return page.id;
}
