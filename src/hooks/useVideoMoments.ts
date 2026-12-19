"use client";

import * as React from "react";
import { toast } from "sonner";
import { useShortcutHandler } from "@/components/shortcuts/ShortcutsProvider";
import { getActivePlayer } from "@/lib/playerControl";
import { clampToDuration, formatTimestamp } from "@/lib/bookmarkTime";
import { listBookmarks, removeBookmark } from "@/lib/firestore/bookmarks";
import {
  addVideoBookmark, BookmarkLimitError, listVideoBookmarksForVideo, MAX_VIDEO_BOOKMARKS,
  removeVideoBookmark, updateVideoBookmarkLabel,
} from "@/lib/firestore/videoBookmarks";
import type { VideoBookmark } from "@/types";

export interface MomentRow {
  id: string;
  seconds: number;
  label: string;
  /** True for an old bookmarks/{videoId}/items entry that the migration script has not copied yet. */
  legacy: boolean;
}

const EMPTY_MOMENTS: MomentRow[] = [];

function toRow(bookmark: VideoBookmark): MomentRow {
  return { id: bookmark.id, seconds: bookmark.seconds, label: bookmark.label ?? "", legacy: false };
}

function mergeMoments(current: VideoBookmark[], legacy: Array<{ id: string; timestampSeconds: number; label: string }>): MomentRow[] {
  const seenIds = new Set(current.map((item) => item.id));
  const seenPairs = new Set(current.map((item) => `${Math.round(item.seconds)}:${item.label.trim().toLowerCase()}`));
  const rows: MomentRow[] = current.map(toRow);
  for (const item of legacy) {
    // The migration script copies with the same id; until then the video page reads both.
    if (seenIds.has(item.id)) continue;
    const pair = `${Math.round(item.timestampSeconds)}:${(item.label ?? "").trim().toLowerCase()}`;
    if (seenPairs.has(pair)) continue;
    seenPairs.add(pair);
    rows.push({ id: item.id, seconds: item.timestampSeconds, label: item.label ?? "", legacy: true });
  }
  return rows.sort((a, b) => a.seconds - b.seconds);
}

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Video moments for one video (v13.2 BK2): load (new + legacy), "bookmark now"
 * (button and key `b`), rename, delete. The shortcut is registered here, at
 * page level, so it works whichever tab is open.
 */
export function useVideoMoments(options: {
  uid: string | undefined;
  videoId: string;
  playlistId?: string | null;
  /** True when an admin views another user's personal video: read-only. */
  readOnly?: boolean;
  /** Fallback time when the active player cannot report its position. */
  fallbackSeconds?: number;
  durationSeconds?: number | null;
  onBookmarked?: () => void;
}) {
  const { uid, videoId, playlistId, readOnly = false, fallbackSeconds = 0, durationSeconds = null, onBookmarked } = options;
  const requestKey = `${uid ?? ""}:${videoId ?? ""}`;
  // Lists are keyed by account+video: navigating to another video never flashes
  // the previous video's moments and needs no synchronous reset in an effect.
  const [loaded, setLoaded] = React.useState<{ key: string; moments: MomentRow[] } | null>(null);
  const [justAdded, setJustAdded] = React.useState<{ key: string; id: string } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const moments = loaded && loaded.key === requestKey ? loaded.moments : EMPTY_MOMENTS;
  const justAddedId = justAdded && justAdded.key === requestKey ? justAdded.id : null;

  const momentsRef = React.useRef<MomentRow[]>(EMPTY_MOMENTS);
  React.useEffect(() => {
    momentsRef.current = moments;
  }, [moments]);

  const setMoments = React.useCallback(
    (updater: (prev: MomentRow[]) => MomentRow[]) => {
      setLoaded((prev) => {
        const base = prev && prev.key === requestKey ? prev.moments : [];
        return { key: requestKey, moments: updater(base) };
      });
    },
    [requestKey]
  );

  React.useEffect(() => {
    if (!uid || !videoId) return;
    let cancelled = false;
    const key = requestKey;
    Promise.all([
      listVideoBookmarksForVideo(uid, videoId),
      listBookmarks(uid, videoId).catch(() => []),
    ])
      .then(([fresh, legacy]) => {
        if (cancelled) return;
        const fetched = mergeMoments(fresh, legacy);
        setLoaded((prev) => {
          if (!prev || prev.key !== key) return { key, moments: fetched };
          const ids = new Set(fetched.map((row) => row.id));
          const extras = prev.moments.filter((row) => !ids.has(row.id));
          if (extras.length === 0) return { key, moments: fetched };
          return { key, moments: [...fetched, ...extras].sort((a, b) => a.seconds - b.seconds) };
        });
      })
      .catch(() => {
        if (!cancelled) setLoaded((prev) => (prev && prev.key === key ? prev : { key, moments: [] }));
      });
    return () => {
      cancelled = true;
    };
  }, [uid, videoId, requestKey]);

  const bookmarkNow = React.useCallback(async (): Promise<string | null> => {
    if (!uid || !videoId || readOnly || saving) return null;
    const current = momentsRef.current;
    if (current.length >= MAX_VIDEO_BOOKMARKS) {
      toast.error(`You have reached the limit of ${MAX_VIDEO_BOOKMARKS} video moments.`);
      return null;
    }
    const player = getActivePlayer();
    let secondsAtPlayer: number | null = null;
    try {
      secondsAtPlayer = player && typeof player.getCurrentTime === "function" ? player.getCurrentTime() : null;
    } catch {
      secondsAtPlayer = null;
    }
    const raw = typeof secondsAtPlayer === "number" && Number.isFinite(secondsAtPlayer) ? secondsAtPlayer : fallbackSeconds;
    const seconds = Math.round(clampToDuration(raw, durationSeconds));
    setSaving(true);
    try {
      const id = await addVideoBookmark(uid, { videoId, seconds, label: "", playlistId: playlistId ?? null }, current.length);
      const row: MomentRow = { id, seconds, label: "", legacy: false };
      setLoaded((prev) => {
        const base = prev && prev.key === requestKey ? prev.moments : current;
        return { key: requestKey, moments: [...base, row].sort((a, b) => a.seconds - b.seconds) };
      });
      setJustAdded({ key: requestKey, id });
      onBookmarked?.();
      toast.message(`Bookmarked ${formatTimestamp(seconds)} · Add a label`);
      return id;
    } catch (error) {
      if (error instanceof BookmarkLimitError) toast.error(error.message);
      else toast.error(message(error, "Couldn't save this moment. Try again."));
      return null;
    } finally {
      setSaving(false);
    }
  }, [uid, videoId, readOnly, saving, fallbackSeconds, durationSeconds, playlistId, onBookmarked, requestKey]);

  useShortcutHandler("player.bookmark", readOnly || !uid ? null : () => { void bookmarkNow(); });

  const rename = React.useCallback(async (id: string, label: string): Promise<boolean> => {
    if (!uid) return false;
    const row = momentsRef.current.find((item) => item.id === id);
    if (!row || row.legacy) return false;
    const clean = label.trim().slice(0, 200);
    const previous = row.label;
    if (clean === previous) return true;
    setMoments((prev) => prev.map((item) => (item.id === id ? { ...item, label: clean } : item)));
    try {
      await updateVideoBookmarkLabel(uid, id, clean);
      return true;
    } catch (error) {
      setMoments((prev) => prev.map((item) => (item.id === id ? { ...item, label: previous } : item)));
      toast.error(message(error, "Couldn't rename this moment."));
      return false;
    }
  }, [uid, setMoments]);

  const remove = React.useCallback(async (id: string): Promise<void> => {
    if (!uid) return;
    const row = momentsRef.current.find((item) => item.id === id);
    if (!row) return;
    setMoments((prev) => prev.filter((item) => item.id !== id));
    try {
      if (row.legacy) await removeBookmark(uid, videoId, id);
      else await removeVideoBookmark(uid, id);
    } catch (error) {
      setMoments((prev) => [...prev, row].sort((a, b) => a.seconds - b.seconds));
      toast.error(message(error, "Couldn't remove this moment."));
    }
  }, [uid, videoId, setMoments]);

  return { moments, saving, justAddedId, bookmarkNow, rename, remove };
}
