import {
  collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query,
  serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
} from "@/lib/firestore/instrumented";
import { auth, db } from "@/lib/firebase";
import { listAllCategories } from "@/lib/firestore/categoriesTags";
import { computeExpiresAt, generateShareToken, isShareLinkExpired, isShareLinkLive, normalizeShareEmail, normalizeShareOwnerName, shareTimeToDate, isValidShareEmail } from "@/lib/sharing";
import type {
  PersonalPlaylist, PersonalVideo, ShareEntityType, ShareExpiryOption,
  ShareRecord, ShareRecipient, ShareRecipientStatus, ShareVideoSnapshot,
  SharedWithMe, VideoPlatform,
} from "@/types";

const MAX_SHARE_PEOPLE = 20;
const MAX_SHARE_VIDEOS = 500;

/** Thrown after a personal-content write committed but its shared copy failed
 *  to update. Pages show "Shared copy not updated" with a Retry action. */
export class ShareSyncError extends Error {
  code = "share-sync-failed" as const;
  playlistId?: string;
  constructor(playlistId?: string) {
    super("Shared copy not updated");
    this.name = "ShareSyncError";
    this.playlistId = playlistId;
  }
}

export function isShareSyncError(error: unknown): error is ShareSyncError {
  return typeof error === "object" && error !== null &&
    (error as { code?: unknown }).code === "share-sync-failed";
}

export async function syncShareChecked(ownerUid: string, playlistId: string): Promise<boolean> {
  try {
    return await syncShare(ownerUid, playlistId);
  } catch (error) {
    if (isShareSyncError(error)) throw error;
    throw new ShareSyncError(playlistId);
  }
}
const sharesCol = () => collection(db, "shares");
const recipientsCol = (token: string) => collection(db, "shares", token, "recipients");

export interface ShareTarget {
  ownerUid: string;
  ownerName: string;
  /** Owner's sign-in email, only used to refuse sharing with yourself. */
  ownerEmail?: string | null;
  entityType: ShareEntityType;
  entityId: string;
  playlistId: string;
  title: string;
  description?: string | null;
  thumbnailUrl?: string | null;
  categoryName?: string | null;
  videoUrl?: string | null;
  platform?: VideoPlatform | null;
  videos?: ShareVideoSnapshot[] | null;
}

export type ShareContent = Pick<
  ShareRecord,
  "title" | "description" | "thumbnailUrl" | "categoryName" | "videoUrl" | "platform" | "videos"
>;

/** A local mirror of the owner's share list (loaded once per session by
 *  useMyShares) so syncShare can skip all reads for unshared playlists. */
let ownerSharesCache: { uid: string; shares: ShareRecord[] } | null = null;
const ownerSharesListeners = new Set<(uid: string, shares: ShareRecord[]) => void>();

function emitOwnerShares(uid: string, shares: ShareRecord[]): void {
  ownerSharesListeners.forEach((listener) => listener(uid, shares));
}

/** Keeps useMyShares in sync after every share mutation without a re-query. */
export function subscribeOwnerShares(listener: (uid: string, shares: ShareRecord[]) => void): () => void {
  ownerSharesListeners.add(listener);
  return () => { ownerSharesListeners.delete(listener); };
}

export function setCachedOwnerShares(uid: string, shares: ShareRecord[]): void {
  ownerSharesCache = { uid, shares };
  emitOwnerShares(uid, shares);
}

export function clearCachedOwnerShares(): void {
  const previous = ownerSharesCache;
  ownerSharesCache = null;
  if (previous) emitOwnerShares(previous.uid, []);
}

function cacheUpsert(uid: string, share: ShareRecord): void {
  if (ownerSharesCache?.uid !== uid) return;
  const rest = ownerSharesCache.shares.filter((item) =>
    item.id !== share.id && !(item.entityType === share.entityType && item.entityId === share.entityId)
  );
  ownerSharesCache = { uid, shares: [...rest, share] };
  emitOwnerShares(uid, ownerSharesCache.shares);
}

function cacheRemove(uid: string, shareId: string): void {
  if (ownerSharesCache?.uid !== uid) return;
  ownerSharesCache = { uid, shares: ownerSharesCache.shares.filter((item) => item.id !== shareId) };
  emitOwnerShares(uid, ownerSharesCache.shares);
}

function cacheReplace(uid: string, oldId: string, share: ShareRecord): void {
  if (ownerSharesCache?.uid !== uid) return;
  const rest = ownerSharesCache.shares.filter((item) =>
    item.id !== oldId && item.id !== share.id &&
    !(item.entityType === share.entityType && item.entityId === share.entityId)
  );
  ownerSharesCache = { uid, shares: [...rest, share] };
  emitOwnerShares(uid, ownerSharesCache.shares);
}

function mapShare(snap: { id: string; data: () => Record<string, unknown> }): ShareRecord {
  return { id: snap.id, ...snap.data() } as ShareRecord;
}

function mapRecipient(snap: { id: string; data: () => Record<string, unknown> }): ShareRecipient {
  return { id: snap.id, ...snap.data() } as ShareRecipient;
}

function clampVideos(videos: ShareVideoSnapshot[] | null | undefined): ShareVideoSnapshot[] | null {
  if (!videos) return null;
  return videos.slice(0, MAX_SHARE_VIDEOS).map((video) => ({
    id: video.id,
    title: video.title,
    videoUrl: video.videoUrl,
    thumbnailUrl: video.thumbnailUrl ?? null,
    durationSeconds: video.durationSeconds ?? null,
    platform: video.platform,
    categoryName: video.categoryName ?? null,
  }));
}

function targetContent(item: ShareTarget): ShareContent {
  return {
    title: item.title.trim() || "Untitled",
    description: item.description ?? null,
    thumbnailUrl: item.thumbnailUrl ?? null,
    categoryName: item.categoryName ?? null,
    videoUrl: item.entityType === "video" ? item.videoUrl ?? null : null,
    platform: item.entityType === "video" ? item.platform ?? null : null,
    videos: item.entityType === "playlist" ? clampVideos(item.videos ?? []) : null,
  };
}

function sameVideoSnapshot(a: ShareVideoSnapshot, b: ShareVideoSnapshot): boolean {
  return a.id === b.id &&
    a.title === b.title &&
    a.videoUrl === b.videoUrl &&
    (a.thumbnailUrl ?? null) === (b.thumbnailUrl ?? null) &&
    (a.durationSeconds ?? null) === (b.durationSeconds ?? null) &&
    (a.platform ?? null) === (b.platform ?? null) &&
    (a.categoryName ?? null) === (b.categoryName ?? null);
}

/** Field-by-field comparison so it does not depend on object key order. */
export function contentMatches(share: ShareRecord, content: ShareContent): boolean {
  if (
    share.title !== content.title ||
    (share.description ?? null) !== (content.description ?? null) ||
    (share.thumbnailUrl ?? null) !== (content.thumbnailUrl ?? null) ||
    (share.categoryName ?? null) !== (content.categoryName ?? null) ||
    (share.videoUrl ?? null) !== (content.videoUrl ?? null) ||
    (share.platform ?? null) !== (content.platform ?? null)
  ) {
    return false;
  }
  const shareVideos = share.videos ?? null;
  const contentVideos = content.videos ?? null;
  if (shareVideos === null || contentVideos === null) return shareVideos === contentVideos;
  if (shareVideos.length !== contentVideos.length) return false;
  return shareVideos.every((video, index) => sameVideoSnapshot(video, contentVideos[index]));
}

function buildShareDoc(item: ShareTarget, token: string, existing: ShareRecord | null): Omit<ShareRecord, "id"> {
  const content = targetContent(item);
  return {
    ownerUid: item.ownerUid,
    ownerName: normalizeShareOwnerName(item.ownerName),
    entityType: item.entityType,
    entityId: item.entityId,
    playlistId: item.playlistId,
    linkEnabled: existing?.linkEnabled ?? false,
    linkExpiresAt: existing?.linkExpiresAt ?? null,
    peopleCount: existing?.peopleCount ?? 0,
    title: content.title,
    description: content.description,
    thumbnailUrl: content.thumbnailUrl,
    categoryName: content.categoryName,
    videoUrl: content.videoUrl,
    platform: content.platform,
    videos: content.videos,
    createdAt: existing?.createdAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function buildRecipient(
  token: string,
  email: string,
  ownerUid: string,
  entityType: ShareEntityType,
  status: ShareRecipientStatus = "pending",
): Omit<ShareRecipient, "id"> {
  return {
    email,
    ownerUid,
    token,
    entityType,
    status,
    addedAt: serverTimestamp(),
  };
}

export async function getShareByToken(token: string): Promise<ShareRecord | null> {
  if (!token) return null;
  const snap = await getDoc(doc(db, "shares", token));
  return snap.exists() ? mapShare(snap) : null;
}

export async function getMyShare(
  ownerUid: string,
  type: ShareEntityType,
  entityId: string,
): Promise<ShareRecord | null> {
  if (!ownerUid || !entityId) return null;
  const snap = await getDocs(query(
    sharesCol(),
    where("ownerUid", "==", ownerUid),
    where("entityType", "==", type),
    where("entityId", "==", entityId),
    limit(1),
  ));
  return snap.empty ? null : mapShare(snap.docs[0]);
}

export async function listMyShares(uid: string): Promise<ShareRecord[]> {
  if (!uid) return [];
  const snap = await getDocs(query(sharesCol(), where("ownerUid", "==", uid), limit(200)));
  return snap.docs.map(mapShare);
}

async function listSharesInPlaylist(ownerUid: string, playlistId: string): Promise<ShareRecord[]> {
  const snap = await getDocs(query(
    sharesCol(),
    where("ownerUid", "==", ownerUid),
    where("playlistId", "==", playlistId),
    limit(500),
  ));
  return snap.docs.map(mapShare);
}

export async function listShareRecipients(token: string): Promise<ShareRecipient[]> {
  if (!token) return [];
  const snap = await getDocs(query(recipientsCol(token), limit(MAX_SHARE_PEOPLE + 1)));
  return snap.docs.map(mapRecipient);
}

async function fetchShareDocs(recipients: ShareRecipient[]): Promise<SharedWithMe[]> {
  const items: SharedWithMe[] = [];
  const CHUNK = 10;
  for (let start = 0; start < recipients.length; start += CHUNK) {
    const chunk = recipients.slice(start, start + CHUNK);
    const loaded = await Promise.all(chunk.map(async (recipient) => {
      try {
        const snap = await getDoc(doc(db, "shares", recipient.token));
        return snap.exists() ? { share: mapShare(snap), recipient } : null;
      } catch {
        return null;
      }
    }));
    loaded.forEach((item) => { if (item) items.push(item); });
  }
  return items;
}

export async function listSharedWithMe(email: string): Promise<SharedWithMe[]> {
  const normalized = normalizeShareEmail(email);
  if (!normalized) return [];
  // Deliberately server-first (not readLocalFirst) so a cancelled share
  // cannot linger from the offline cache.
  const snap = await getDocs(query(
    collectionGroup(db, "recipients"),
    where("email", "==", normalized),
    limit(50),
  ));
  const recipients = snap.docs.map(mapRecipient);
  return fetchShareDocs(recipients);
}

/** The signed-in person's own recipient record for a share, if they have a
 *  verified email. Rules deny reading it when it does not exist, so a denied
 *  read means "not a recipient". */
export async function getMyShareRecipient(token: string): Promise<ShareRecipient | null> {
  if (!token) return null;
  const current = auth.currentUser;
  if (!current || !current.emailVerified || !current.email) return null;
  const email = normalizeShareEmail(current.email);
  if (!email) return null;
  try {
    const snap = await getDoc(doc(db, "shares", token, "recipients", email));
    return snap.exists() ? mapRecipient(snap) : null;
  } catch (error) {
    if (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "permission-denied") {
      return null;
    }
    throw error;
  }
}

export async function respond(
  share: ShareRecord,
  status: Extract<ShareRecipientStatus, "accepted" | "declined">,
): Promise<void> {
  const current = auth.currentUser;
  const email = current?.email ? normalizeShareEmail(current.email) : "";
  if (!current || !email) throw new Error("Sign in with a verified email to respond.");
  await updateDoc(doc(db, "shares", share.id, "recipients", email), { status });
}

export async function enableLink(item: ShareTarget): Promise<ShareRecord> {
  const existing = await getMyShare(item.ownerUid, item.entityType, item.entityId);
  const content = targetContent(item);
  if (existing) {
    const existingExpiry = shareTimeToDate(existing.linkExpiresAt);
    const keepExpiry = existingExpiry && existingExpiry.getTime() > Date.now()
      ? existing.linkExpiresAt
      : null;
    await updateDoc(doc(db, "shares", existing.id), {
      ...content,
      linkEnabled: true,
      linkExpiresAt: keepExpiry,
      updatedAt: serverTimestamp(),
    });
    const next: ShareRecord = {
      ...existing,
      ...content,
      linkEnabled: true,
      linkExpiresAt: keepExpiry,
      updatedAt: Timestamp.now(),
    };
    cacheUpsert(item.ownerUid, next);
    return next;
  }

  const token = generateShareToken();
  const data = buildShareDoc(item, token, null);
  const record: ShareRecord = { id: token, ...data, linkEnabled: true, linkExpiresAt: null, updatedAt: Timestamp.now() };
  await setDoc(doc(db, "shares", token), { ...data, linkEnabled: true, linkExpiresAt: null });
  cacheUpsert(item.ownerUid, record);
  return record;
}

export async function disableLink(share: ShareRecord): Promise<ShareRecord | null> {
  if (!share.linkEnabled) return share;
  const currentSnap = await getDoc(doc(db, "shares", share.id));
  if (!currentSnap.exists()) {
    cacheRemove(share.ownerUid, share.id);
    return null;
  }
  const current = mapShare(currentSnap);
  const recipients = await listShareRecipients(share.id);

  if (recipients.length === 0) {
    await deleteDoc(doc(db, "shares", share.id));
    cacheRemove(share.ownerUid, share.id);
    return null;
  }

  const newToken = generateShareToken();
  const batch = writeBatch(db);
  const nextShare: ShareRecord = {
    ...current,
    id: newToken,
    linkEnabled: false,
    linkExpiresAt: null,
    peopleCount: recipients.length,
    updatedAt: Timestamp.now(),
  };
  batch.set(doc(db, "shares", newToken), {
    ownerUid: current.ownerUid,
    ownerName: current.ownerName,
    entityType: current.entityType,
    entityId: current.entityId,
    playlistId: current.playlistId,
    linkEnabled: false,
    linkExpiresAt: null,
    peopleCount: recipients.length,
    title: current.title,
    description: current.description,
    thumbnailUrl: current.thumbnailUrl,
    categoryName: current.categoryName,
    videoUrl: current.videoUrl,
    platform: current.platform,
    videos: current.videos,
    createdAt: current.createdAt,
    updatedAt: serverTimestamp(),
  });
  recipients.forEach((recipient) => {
    batch.set(doc(db, "shares", newToken, "recipients", recipient.id), {
      email: recipient.email,
      ownerUid: current.ownerUid,
      token: newToken,
      entityType: current.entityType,
      status: recipient.status,
      addedAt: recipient.addedAt,
    });
    batch.delete(doc(db, "shares", share.id, "recipients", recipient.id));
  });
  batch.delete(doc(db, "shares", share.id));
  await batch.commit();
  cacheReplace(share.ownerUid, share.id, nextShare);
  return nextShare;
}

export async function setLinkExpiry(
  share: ShareRecord,
  option: ShareExpiryOption,
): Promise<ShareRecord> {
  const expires = computeExpiresAt(option);
  const linkExpiresAt = expires ? Timestamp.fromDate(expires) : null;
  await updateDoc(doc(db, "shares", share.id), {
    linkExpiresAt,
    updatedAt: serverTimestamp(),
  });
  const next: ShareRecord = { ...share, linkExpiresAt, updatedAt: Timestamp.now() };
  cacheUpsert(share.ownerUid, next);
  return next;
}

export async function addPerson(item: ShareTarget, rawEmail: string): Promise<ShareRecord> {
  const email = normalizeShareEmail(rawEmail);
  if (!isValidShareEmail(email)) throw new Error("Enter a valid email address.");
  const ownerEmail = normalizeShareEmail(item.ownerEmail || auth.currentUser?.email || "");
  if (ownerEmail && ownerEmail === email) {
    throw new Error("You can't share an item with yourself.");
  }

  const existing = await getMyShare(item.ownerUid, item.entityType, item.entityId);
  if (existing) {
    const recipientRef = doc(db, "shares", existing.id, "recipients", email);
    const recipientSnap = await getDoc(recipientRef);
    if (recipientSnap.exists()) return existing;
    if (existing.peopleCount >= MAX_SHARE_PEOPLE) {
      throw new Error(`You can share with at most ${MAX_SHARE_PEOPLE} people.`);
    }
    const nextCount = existing.peopleCount + 1;
    const batch = writeBatch(db);
    batch.set(recipientRef, buildRecipient(existing.id, email, existing.ownerUid, existing.entityType));
    batch.update(doc(db, "shares", existing.id), {
      peopleCount: nextCount,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    const next: ShareRecord = { ...existing, peopleCount: nextCount, updatedAt: Timestamp.now() };
    cacheUpsert(item.ownerUid, next);
    return next;
  }

  const token = generateShareToken();
  const data = buildShareDoc(item, token, null);
  const batch = writeBatch(db);
  batch.set(doc(db, "shares", token), { ...data, peopleCount: 1 });
  batch.set(doc(db, "shares", token, "recipients", email), buildRecipient(token, email, item.ownerUid, item.entityType));
  await batch.commit();
  const record: ShareRecord = { id: token, ...data, peopleCount: 1, updatedAt: Timestamp.now() };
  cacheUpsert(item.ownerUid, record);
  return record;
}

export async function removePerson(share: ShareRecord, rawEmail: string): Promise<ShareRecord | null> {
  const email = normalizeShareEmail(rawEmail);
  if (!email) return share;
  const recipientRef = doc(db, "shares", share.id, "recipients", email);
  const recipientSnap = await getDoc(recipientRef);
  if (!recipientSnap.exists()) return share;
  const remaining = Math.max(0, (share.peopleCount || 0) - 1);
  const batch = writeBatch(db);
  batch.delete(recipientRef);
  if (!isShareLinkLive(share) && remaining === 0) {
    batch.delete(doc(db, "shares", share.id));
    await batch.commit();
    cacheRemove(share.ownerUid, share.id);
    return null;
  }
  batch.update(doc(db, "shares", share.id), {
    peopleCount: remaining,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  const next: ShareRecord = { ...share, peopleCount: remaining, updatedAt: Timestamp.now() };
  cacheUpsert(share.ownerUid, next);
  return next;
}

export async function cancelShare(share: ShareRecord): Promise<void> {
  const recipients = await listShareRecipients(share.id);
  const batch = writeBatch(db);
  recipients.forEach((recipient) => {
    batch.delete(doc(db, "shares", share.id, "recipients", recipient.id));
  });
  batch.delete(doc(db, "shares", share.id));
  await batch.commit();
  cacheRemove(share.ownerUid, share.id);
}

export async function cancelEntityShare(
  ownerUid: string,
  type: ShareEntityType,
  entityId: string,
): Promise<void> {
  const share = await getMyShare(ownerUid, type, entityId);
  if (share) await cancelShare(share);
}

export async function cancelSharesForEntities(
  ownerUid: string,
  type: ShareEntityType,
  entityIds: string[],
  playlistId?: string,
): Promise<void> {
  if (entityIds.length === 0) return;
  const wanted = new Set(entityIds);
  const all = playlistId ? await listSharesInPlaylist(ownerUid, playlistId) : await listMyShares(ownerUid);
  const matches = all.filter((share) => share.entityType === type && wanted.has(share.entityId));
  for (const share of matches) await cancelShare(share);
}

/** Moves a video's share when the video document gets a new id in another
 *  playlist. Shares update rules keep entityId immutable, so this creates a
 *  new share document/recipient copies and deletes the old pair atomically. */
export async function moveVideoShare(
  ownerUid: string,
  oldVideoId: string,
  newVideoId: string,
  targetPlaylistId: string,
): Promise<void> {
  const oldShare = await getMyShare(ownerUid, "video", oldVideoId);
  if (!oldShare) return;
  const recipients = await listShareRecipients(oldShare.id);
  const newToken = generateShareToken();
  const batch = writeBatch(db);
  const nextShare: ShareRecord = {
    ...oldShare,
    id: newToken,
    entityId: newVideoId,
    playlistId: targetPlaylistId,
    updatedAt: Timestamp.now(),
  };
  batch.set(doc(db, "shares", newToken), {
    ownerUid: oldShare.ownerUid,
    ownerName: oldShare.ownerName,
    entityType: oldShare.entityType,
    entityId: newVideoId,
    playlistId: targetPlaylistId,
    linkEnabled: oldShare.linkEnabled,
    linkExpiresAt: oldShare.linkExpiresAt,
    peopleCount: oldShare.peopleCount,
    title: oldShare.title,
    description: oldShare.description,
    thumbnailUrl: oldShare.thumbnailUrl,
    categoryName: oldShare.categoryName,
    videoUrl: oldShare.videoUrl,
    platform: oldShare.platform,
    videos: oldShare.videos,
    createdAt: oldShare.createdAt,
    updatedAt: serverTimestamp(),
  });
  recipients.forEach((recipient) => {
    batch.set(doc(db, "shares", newToken, "recipients", recipient.id), {
      email: recipient.email,
      ownerUid,
      token: newToken,
      entityType: "video",
      status: recipient.status,
      addedAt: recipient.addedAt,
    });
    batch.delete(doc(db, "shares", oldShare.id, "recipients", recipient.id));
  });
  batch.delete(doc(db, "shares", oldShare.id));
  await batch.commit();
  cacheReplace(ownerUid, oldShare.id, nextShare);
}

// Removed: syncShare always reads shares from the server (ownerUid + playlistId)
// instead of trusting the in-memory session cache.

function buildPlaylistSnapshot(
  playlist: PersonalPlaylist,
  videos: PersonalVideo[],
  categoryNames: Map<string, string>,
): ShareContent {
  return {
    title: playlist.title.trim() || "Untitled",
    description: playlist.description ?? null,
    thumbnailUrl: playlist.summary?.covers?.[0] ?? null,
    categoryName: playlist.categoryId ? categoryNames.get(playlist.categoryId) ?? null : null,
    videoUrl: null,
    platform: null,
    videos: videos.slice(0, MAX_SHARE_VIDEOS).map((video) => ({
      id: video.id,
      title: video.title,
      videoUrl: video.videoUrl,
      thumbnailUrl: video.thumbnailUrl || null,
      durationSeconds: video.durationSeconds ?? null,
      platform: video.platform,
      categoryName: video.categoryId ? categoryNames.get(video.categoryId) ?? null : null,
    })),
  };
}

function buildVideoSnapshot(video: PersonalVideo, categoryNames: Map<string, string>): ShareContent {
  return {
    title: video.title.trim() || "Untitled",
    description: video.description ?? null,
    thumbnailUrl: video.thumbnailUrl || null,
    categoryName: video.categoryId ? categoryNames.get(video.categoryId) ?? null : null,
    videoUrl: video.videoUrl,
    platform: video.platform ?? null,
    videos: null,
  };
}

async function writeShareContent(share: ShareRecord, content: ShareContent): Promise<void> {
  await updateDoc(doc(db, "shares", share.id), {
    ...content,
    updatedAt: serverTimestamp(),
  });
  cacheUpsert(share.ownerUid, { ...share, ...content, updatedAt: Timestamp.now() });
}

/**
 * Rebuilds the shared copy for a playlist share and for every shared video in
 * that playlist. Writes only changed content; personal progress/favorite/
 * watch-later/priority never live on the share document.
 */
export async function syncShare(ownerUid: string, playlistId: string): Promise<boolean> {
  const relevant = await listSharesInPlaylist(ownerUid, playlistId);
  if (relevant.length === 0) return false;

  const playlistSnap = await getDoc(doc(db, "users", ownerUid, "personalPlaylists", playlistId));
  if (!playlistSnap.exists()) return false;
  const playlist = { id: playlistSnap.id, ownerId: ownerUid, ...playlistSnap.data() } as PersonalPlaylist;
  const [videosSnap, categories] = await Promise.all([
    getDocs(query(
      collection(db, "users", ownerUid, "personalPlaylists", playlistId, "videos"),
      orderBy("order", "asc"),
      limit(MAX_SHARE_VIDEOS),
    )),
    listAllCategories(ownerUid).catch(() => []),
  ]);
  const videos = videosSnap.docs.map((snap) => ({
    id: snap.id, playlistId, ownerId: ownerUid, ...snap.data(),
  })) as PersonalVideo[];
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const playlistContent = buildPlaylistSnapshot(playlist, videos, categoryNames);
  const videosById = new Map(videos.map((video) => [video.id, video]));

  let updated = false;
  const playlistShare = relevant.find((share) => share.entityType === "playlist" && share.entityId === playlistId);
  if (playlistShare && !contentMatches(playlistShare, playlistContent)) {
    await writeShareContent(playlistShare, playlistContent);
    updated = true;
  }

  for (const share of relevant) {
    if (share.entityType !== "video") continue;
    const video = videosById.get(share.entityId);
    if (!video) {
      await cancelShare(share);
      updated = true;
      continue;
    }
    const content = buildVideoSnapshot(video, categoryNames);
    if (!contentMatches(share, content)) {
      await writeShareContent(share, content);
      updated = true;
    }
  }
  return updated;
}

/** Cancels all shares belonging to a playlist and its videos (playlist delete). */
export async function cancelSharesInPlaylist(ownerUid: string, playlistId: string): Promise<void> {
  const shares = await listSharesInPlaylist(ownerUid, playlistId);
  for (const share of shares) await cancelShare(share);
}

export { isShareLinkExpired };
