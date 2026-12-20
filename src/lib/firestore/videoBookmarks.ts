/**
 * Video moments (v13.2 BK3): users/{uid}/videoBookmarks/{id}.
 *
 * Separate from link bookmarks (`links`). Flat collection, so one query can
 * list every moment for the Saved page; the video page filters by `videoId`.
 * Limit 500 per user (BK-D5) enforced client side before the write.
 */
import {
  collection, deleteDoc, doc, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, where,
} from "@/lib/firestore/instrumented";
import { readLocalFirst } from "@/lib/firestore/readThrough";
import { db } from "@/lib/firebase";
import { awaitFirestoreWrite } from "@/lib/firestore/offlineWrite";
import { MAX_BOOKMARK_SECONDS } from "@/lib/bookmarkTime";
import type { VideoBookmark } from "@/types";

export const MAX_VIDEO_BOOKMARKS = 500;
export const MAX_BOOKMARK_LABEL = 200;

const col = (uid: string) => collection(db, "users", uid, "videoBookmarks");

function clampSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0;
  return Math.min(MAX_BOOKMARK_SECONDS, Math.max(0, Math.round(seconds)));
}

function cleanLabel(label: string): string {
  return label.trim().slice(0, MAX_BOOKMARK_LABEL);
}

export class BookmarkLimitError extends Error {
  constructor() {
    super(`You have reached the limit of ${MAX_VIDEO_BOOKMARKS} video moments.`);
    this.name = "BookmarkLimitError";
  }
}

/** All moments for the user, newest first, at most 500. Local-first with background refresh. */
export async function listVideoBookmarksLocalFirst(
  uid: string,
  onFresh?: (items: VideoBookmark[]) => void,
): Promise<{ items: VideoBookmark[]; fromCache: boolean; refreshPromise?: Promise<unknown> }> {
  const q = query(col(uid), orderBy("createdAt", "desc"), limit(MAX_VIDEO_BOOKMARKS));
  const mapSnap = (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) =>
    snap.docs.map((d) => ({ id: d.id, ...d.data() }) as VideoBookmark);
  const res = await readLocalFirst(
    q,
    onFresh ? (freshSnap) => onFresh(mapSnap(freshSnap)) : undefined,
  );
  return {
    items: mapSnap(res.data),
    fromCache: res.fromCache,
    refreshPromise: res.refreshPromise,
  };
}

/** All moments for the user, newest first, at most 500. */
export async function listVideoBookmarks(uid: string): Promise<VideoBookmark[]> {
  return (await listVideoBookmarksLocalFirst(uid)).items;
}

/** Moments for one video only (single-field filter; no composite index needed). */
export async function listVideoBookmarksForVideo(
  uid: string,
  videoId: string,
  onFresh?: (items: VideoBookmark[]) => void,
): Promise<VideoBookmark[]> {
  const q = query(col(uid), where("videoId", "==", videoId), limit(MAX_VIDEO_BOOKMARKS));
  const mapSnap = (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) =>
    snap.docs.map((d) => ({ id: d.id, ...d.data() }) as VideoBookmark).sort((a, b) => a.seconds - b.seconds);
  const { data: snap } = await readLocalFirst(
    q,
    onFresh ? (freshSnap) => onFresh(mapSnap(freshSnap)) : undefined,
  );
  return mapSnap(snap);
}

/** Adds a moment. Rejects the 501st client side before any write when `existingCount` is given. */
export async function addVideoBookmark(
  uid: string,
  input: { videoId: string; seconds: number; label?: string; playlistId?: string | null },
  existingCount?: number,
): Promise<string> {
  if (typeof existingCount === "number" && existingCount >= MAX_VIDEO_BOOKMARKS) throw new BookmarkLimitError();
  const label = cleanLabel(input.label ?? "");
  const ref = doc(col(uid));
  await awaitFirestoreWrite(
    setDoc(ref, {
      videoId: input.videoId,
      playlistId: input.playlistId ?? null,
      seconds: clampSeconds(input.seconds),
      label,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    "Couldn't sync this bookmark. Reconnect and try again.",
  );
  return ref.id;
}

/** Renames a moment (the only editable field; rules enforce it). */
export async function updateVideoBookmarkLabel(uid: string, bookmarkId: string, label: string): Promise<void> {
  await awaitFirestoreWrite(
    updateDoc(doc(db, "users", uid, "videoBookmarks", bookmarkId), {
      label: cleanLabel(label),
      updatedAt: serverTimestamp(),
    }),
    "Couldn't sync this bookmark change. Reconnect and try again.",
  );
}

export async function removeVideoBookmark(uid: string, bookmarkId: string): Promise<void> {
  await awaitFirestoreWrite(
    deleteDoc(doc(db, "users", uid, "videoBookmarks", bookmarkId)),
    "Couldn't sync the bookmark deletion. Reconnect and try again.",
  );
}
