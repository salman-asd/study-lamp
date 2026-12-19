import { collection, deleteDoc, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc } from "@/lib/firestore/instrumented";
import { db } from "@/lib/firebase";
import { awaitFirestoreWrite } from "@/lib/firestore/offlineWrite";
import type { Bookmark } from "@/types";

const bookmarksCol = (uid: string, videoId: string) => collection(db, "users", uid, "bookmarks", videoId, "items");

export async function listBookmarks(uid: string, videoId: string): Promise<Bookmark[]> {
  const q = query(bookmarksCol(uid, videoId), orderBy("timestampSeconds", "asc"), limit(100));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Bookmark);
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
