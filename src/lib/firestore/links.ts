/**
 * Link bookmarks (v13.2 BK4): users/{uid}/links/{id}.
 *
 * A saved link is a web page (article, docs, tutorial, tool), never a video
 * moment. No server-side page fetching (BK-D4): the title is what the student
 * typed or the browser tab title. `url` is immutable after create; everything
 * else may be edited.
 */
import {
  collection, deleteDoc, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, writeBatch,
} from "@/lib/firestore/instrumented";
import { db } from "@/lib/firebase";
import { awaitFirestoreWrite } from "@/lib/firestore/offlineWrite";
import {
  cleanTags, findDuplicate, MAX_LINKS, MAX_NOTE_LENGTH, MAX_TITLE_LENGTH, normalizeUrl, validateLinkInput,
  type LinkInput,
} from "@/lib/links";
import type { LinkBookmark, LinkSource } from "@/types";

export const MAX_LINK_WRITES_PER_BATCH = 400;

const col = (uid: string) => collection(db, "users", uid, "links");

export class LinkLimitError extends Error {
  constructor() {
    super(`You have reached the limit of ${MAX_LINKS} saved links.`);
    this.name = "LinkLimitError";
  }
}

export type AddLinkOutcome =
  | { status: "added"; id: string; link: LinkBookmark }
  | { status: "duplicate"; existing: Pick<LinkBookmark, "id" | "url" | "urlKey" | "title"> }
  | { status: "invalid"; errors: string[] }
  | { status: "limit" };

/** All saved links, newest first, at most 500 (BK-D5). */
export async function listLinks(uid: string): Promise<LinkBookmark[]> {
  const q = query(col(uid), orderBy("createdAt", "desc"), limit(MAX_LINKS));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as LinkBookmark);
}

interface CleanLinkFields {
  url: string;
  urlKey: string;
  title: string;
  note: string | null;
  tags: string[];
  folder: string | null;
  categoryId: string | null;
  roadmapId: string | null;
  stepId: string | null;
  source: LinkSource;
}

function cleanLinkFields(input: LinkInput, source: LinkSource): CleanLinkFields | { errors: string[] } {
  const validated = validateLinkInput(input, { requireTitle: false });
  if (!validated.ok) return { errors: validated.errors };
  const value = validated.value;
  return {
    url: value.url,
    urlKey: normalizeUrl(value.url),
    title: (value.title || value.url).slice(0, MAX_TITLE_LENGTH),
    note: value.note || null,
    tags: value.tags,
    folder: value.folder || null,
    categoryId: value.categoryId || null,
    roadmapId: value.roadmapId || null,
    stepId: value.stepId || null,
    source,
  };
}

/**
 * Adds one link. Duplicate check first (same normalized URL in the loaded list):
 * returns `{ status: "duplicate", existing }` so the UI can say "Already saved · Open".
 */
export async function addLink(
  uid: string,
  input: LinkInput,
  options?: { source?: LinkSource; existing?: Array<Pick<LinkBookmark, "id" | "url" | "urlKey" | "title">>; existingCount?: number },
): Promise<AddLinkOutcome> {
  const source = options?.source ?? "manual";
  if (typeof options?.existingCount === "number" && options.existingCount >= MAX_LINKS) return { status: "limit" };

  const fields = cleanLinkFields(input, source);
  if ("errors" in fields) return { status: "invalid", errors: fields.errors };

  if (options?.existing && options.existing.length > 0) {
    const duplicate = findDuplicate(options.existing, fields.url);
    if (duplicate) return { status: "duplicate", existing: duplicate };
  }

  const docRef = doc(col(uid));
  await awaitFirestoreWrite(
    setDoc(docRef, {
      ...fields,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    "Couldn't sync this saved link. Reconnect and try again.",
  );
  return {
    status: "added",
    id: docRef.id,
    link: { id: docRef.id, ...fields, createdAt: null, updatedAt: null },
  };
}

export interface LinkUpdate {
  title?: string;
  note?: string | null;
  tags?: string[];
  folder?: string | null;
  categoryId?: string | null;
  roadmapId?: string | null;
  stepId?: string | null;
}

function linkUpdateFields(patch: LinkUpdate): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (patch.title !== undefined) {
    const title = patch.title.trim().slice(0, MAX_TITLE_LENGTH);
    if (!title) throw new Error("Title is required.");
    data.title = title;
  }
  if (patch.note !== undefined) data.note = (patch.note ?? "").trim().slice(0, MAX_NOTE_LENGTH) || null;
  if (patch.tags !== undefined) data.tags = cleanTags(patch.tags);
  if (patch.folder !== undefined) data.folder = (patch.folder ?? "").trim().slice(0, 40) || null;
  if (patch.categoryId !== undefined) data.categoryId = patch.categoryId || null;
  if (patch.roadmapId !== undefined) data.roadmapId = patch.roadmapId || null;
  if (patch.stepId !== undefined) data.stepId = patch.stepId || null;
  return data;
}

/** Updates the editable fields only (never `url` / `urlKey`; rules enforce it). */
export async function updateLink(uid: string, linkId: string, patch: LinkUpdate): Promise<void> {
  const data = { ...linkUpdateFields(patch), updatedAt: serverTimestamp() };
  await awaitFirestoreWrite(
    updateDoc(doc(db, "users", uid, "links", linkId), data),
    "Couldn't sync this saved-link change. Reconnect and try again.",
  );
}

/**
 * Applies many editable-field patches in chunks of 400 per batch (bulk move /
 * tag in the Links tab). Each link is still one write; a failed chunk throws so
 * the caller can roll back its optimistic list update.
 */
export async function updateLinksInBatches(
  uid: string,
  updates: Array<{ id: string; patch: LinkUpdate }>,
): Promise<void> {
  const prepared = updates.map(({ id, patch }) => ({
    id,
    data: { ...linkUpdateFields(patch), updatedAt: serverTimestamp() },
  }));
  for (let offset = 0; offset < prepared.length; offset += MAX_LINK_WRITES_PER_BATCH) {
    const batch = writeBatch(db);
    const chunk = prepared.slice(offset, offset + MAX_LINK_WRITES_PER_BATCH);
    for (const item of chunk) {
      batch.update(doc(db, "users", uid, "links", item.id), item.data);
    }
    await awaitFirestoreWrite(batch.commit(), "Couldn't sync the saved-link changes. Reconnect and try again.");
  }
}

export async function removeLink(uid: string, linkId: string): Promise<void> {
  await awaitFirestoreWrite(
    deleteDoc(doc(db, "users", uid, "links", linkId)),
    "Couldn't sync the saved-link deletion. Reconnect and try again.",
  );
}

export interface ImportWriteInput {
  url: string;
  title: string;
  folder?: string;
  note?: string | null;
  tags?: string[];
}

/**
 * Writes many links in chunks of 400 per batch (BK6). Each entry gets a client
 * id so the caller can update local state without re-reading. Never writes a
 * duplicate `urlKey` (skips keys already in `existingKeys` or repeated here).
 */
export async function addLinksInBatches(
  uid: string,
  entries: ImportWriteInput[],
  existingKeys: Set<string>,
): Promise<LinkBookmark[]> {
  const seen = new Set(existingKeys);
  const created: LinkBookmark[] = [];
  const pending: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown>; link: LinkBookmark }> = [];

  for (const entry of entries) {
    const fields = cleanLinkFields({ url: entry.url, title: entry.title, folder: entry.folder ?? "", note: entry.note ?? "", tags: entry.tags ?? [] }, "import");
    if ("errors" in fields) continue;
    if (!fields.urlKey || seen.has(fields.urlKey)) continue;
    seen.add(fields.urlKey);
    const ref = doc(col(uid));
    pending.push({
      ref,
      link: { id: ref.id, ...fields, createdAt: null, updatedAt: null },
      data: { ...fields, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
    });
  }

  for (let offset = 0; offset < pending.length; offset += MAX_LINK_WRITES_PER_BATCH) {
    const batch = writeBatch(db);
    const chunk = pending.slice(offset, offset + MAX_LINK_WRITES_PER_BATCH);
    for (const item of chunk) batch.set(item.ref, item.data);
    await awaitFirestoreWrite(batch.commit(), "Couldn't sync the imported links. Reconnect and try again.");
    for (const item of chunk) created.push(item.link);
  }
  return created;
}
