import { collection, deleteDoc, doc, limit, orderBy, query, serverTimestamp, setDoc } from "@/lib/firestore/instrumented";
import { readLocalFirst } from "@/lib/firestore/readThrough";
import { db } from "@/lib/firebase";
import { awaitFirestoreWrite } from "@/lib/firestore/offlineWrite";
import type { Bookmark } from "@/types";

const bookmarksCol = (uid: string, videoId: string) => collection(db, "users", uid, "bookmarks", videoId, "items");

export async function listBookmarks(
  uid: string,
  videoId: string,
  onFresh?: (items: Bookmark[]) => void,
): Promise<Bookmark[]> {
  const q = query(bookmarksCol(uid, videoId), orderBy("timestampSeconds", "asc"), limit(100));
  const mapSnap = (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) =>
    snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Bookmark);
  const { data: snap } = await readLocalFirst(
    q,
    onFresh ? (freshSnap) => onFresh(mapSnap(freshSnap)) : undefined,
  );
  return mapSnap(snap);
}

export async function addBookmark(uid: string, videoId: string, timestampSeconds: number, label: string) {
  const ref = doc(bookmarksCol(uid, videoId));
  await awaitFirestoreWrite(
    setDoc(ref, { videoId, timestampSeconds, label, createdAt: serverTimestamp() }),
    "Couldn't sync this bookmark. Reconnect and try again.",
  );
  return ref.id;
}

export async function removeBookmark(uid: string, videoId: string, bookmarkId: string) {
  await awaitFirestoreWrite(
    deleteDoc(doc(db, "users", uid, "bookmarks", videoId, "items", bookmarkId)),
    "Couldn't sync the bookmark deletion. Reconnect and try again.",
  );
}
