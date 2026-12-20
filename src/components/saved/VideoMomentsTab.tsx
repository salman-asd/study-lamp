"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, Clock, PencilLine, PlayCircle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { usePromptText } from "@/components/ui/confirm-provider";
import { detectVideoPlatform } from "@/lib/video-platforms";
import { PlatformIcon } from "@/components/video/PlatformBadge";
import { formatTimestamp, momentHref } from "@/lib/bookmarkTime";
import { MAX_BOOKMARK_LABEL, removeVideoBookmark, updateVideoBookmarkLabel } from "@/lib/firestore/videoBookmarks";
import type { VideoBookmark, VideoPlatform } from "@/types";

export interface MomentVideoInfo {
  title: string;
  platform: VideoPlatform | null;
  playlistId?: string | null;
  personal?: boolean;
}

/**
 * The "Video moments" tab of /saved (v13.2 BK5): moments grouped by video
 * (title + platform badge), rows with time + label. Clicking a row opens the
 * video at that time (`/video/<id>?t=<seconds>`, or the personal-playlist
 * path when the moment came from one).
 */
export function SavedVideoMomentsTab({
  uid,
  moments,
  loading,
  videoInfo,
  onRemoved,
  onRenamed,
}: {
  uid: string | undefined;
  moments: VideoBookmark[];
  loading: boolean;
  /** Title/platform per videoId, from the shared AllVideos cache (no extra reads). */
  videoInfo: Map<string, MomentVideoInfo>;
  onRemoved: (id: string) => void;
  onRenamed?: (id: string, label: string) => void;
}) {
  const router = useRouter();
  const promptText = usePromptText();
  const groups = React.useMemo(() => {
    const map = new Map<string, VideoBookmark[]>();
    for (const moment of moments) {
      const list = map.get(moment.videoId);
      if (list) list.push(moment);
      else map.set(moment.videoId, [moment]);
    }
    return Array.from(map.entries())
      .map(([videoId, items]) => ({
        videoId,
        info: videoInfo.get(videoId) ?? null,
        items: [...items].sort((a, b) => a.seconds - b.seconds),
      }))
      .sort((a, b) => Math.max(...b.items.map((item) => item.seconds)) - Math.max(...a.items.map((item) => item.seconds)));
  }, [moments, videoInfo]);

  async function handleRename(moment: VideoBookmark) {
    if (!uid) return;
    const next = await promptText({
      title: `Edit moment label (${formatTimestamp(moment.seconds)})`,
      defaultValue: moment.label ?? "",
      placeholder: "What happens at this timestamp?",
      confirmLabel: "Save",
    });
    if (next === null) return;
    const cleaned = next.trim().slice(0, MAX_BOOKMARK_LABEL);
    onRenamed?.(moment.id, cleaned);
    try {
      await updateVideoBookmarkLabel(uid, moment.id, cleaned);
    } catch {
      onRenamed?.(moment.id, moment.label ?? "");
      toast.error("Couldn't update this moment label.");
    }
  }

  async function handleRemove(moment: VideoBookmark) {
    if (!uid) return;
    onRemoved(moment.id);
    try {
      await removeVideoBookmark(uid, moment.id);
    } catch {
      toast.error("Couldn't remove this moment.");
      // Put it back by reloading the list on the next open; the caller refreshes on focus.
    }
  }

  if (loading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, index) => <div key={index} className="h-16 animate-pulse rounded-lg bg-muted" />)}
      </div>
    );
  }

  if (moments.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-6 text-center">
        <Bookmark className="mx-auto mb-2 h-7 w-7 text-muted-foreground" aria-hidden="true" />
        <p className="font-medium">No video moments yet</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          A video moment is a point inside a video, like &ldquo;at 12:34 — explains closures&rdquo;. While a video
          plays, press <kbd className="rounded border border-border bg-muted px-1 font-mono text-[11px]">b</kbd> to
          bookmark that moment, then click it later to jump straight there.
        </p>
        <Button asChild size="sm" variant="outline" className="mt-3">
          <Link href="/library"><PlayCircle className="h-4 w-4" /> Find a video to watch</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const title = group.info?.title ?? group.videoId;
        const platform = group.info?.platform ?? detectVideoPlatform(title) ?? "generic";
        return (
          <section key={group.videoId} className="overflow-hidden rounded-lg border border-border bg-card">
            <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-secondary text-muted-foreground" aria-hidden="true">
                <PlatformIcon platform={platform} className="h-3.5 w-3.5" />
              </span>
              <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h3>
              <Badge variant="secondary" className="shrink-0 text-[10px] capitalize">{platform === "google_drive" ? "Drive" : platform === "youtube-shorts" ? "Shorts" : platform}</Badge>
              <span className="shrink-0 text-xs text-muted-foreground">{group.items.length} moment{group.items.length === 1 ? "" : "s"}</span>
            </header>
            <ul className="divide-y divide-border">
              {group.items.map((moment) => {
                const href = momentHref(group.videoId, moment.seconds, {
                  playlistId: moment.playlistId ?? group.info?.playlistId,
                  personal: group.info?.personal,
                });
                return (
                  <li key={moment.id} className="flex items-center gap-1 p-1.5">
                    <button
                      type="button"
                      onClick={() => router.push(href)}
                      className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-secondary sm:min-h-9"
                      aria-label={moment.label ? `Open at ${formatTimestamp(moment.seconds)}: ${moment.label}` : `Open at ${formatTimestamp(moment.seconds)}`}
                    >
                      <Badge variant="secondary" className="shrink-0 font-mono">
                        <Clock className="mr-1 h-3 w-3" aria-hidden="true" />{formatTimestamp(moment.seconds)}
                      </Badge>
                      <span className={moment.label ? "min-w-0 flex-1 truncate text-sm" : "min-w-0 flex-1 truncate text-sm italic text-muted-foreground"}>
                        {moment.label || "No label"}
                      </span>
                    </button>
                    <Button size="icon" variant="ghost" aria-label={`Edit label at ${formatTimestamp(moment.seconds)}`} onClick={() => void handleRename(moment)}>
                      <PencilLine className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" aria-label={`Remove moment at ${formatTimestamp(moment.seconds)}`} onClick={() => void handleRemove(moment)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
