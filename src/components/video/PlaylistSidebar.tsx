"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, PlayCircle } from "lucide-react";
import { VideoThumbnail } from "@/components/video/VideoThumbnail";
import { cn, formatDuration } from "@/lib/utils";
import type { PersonalVideo, Video } from "@/types";

interface PlaylistSidebarProps {
  videos: Array<Video | PersonalVideo>;
  currentVideoId: string;
  playlistId: string;
  ownerId?: string | null;
  title?: string | null;
  className?: string;
}

export function PlaylistSidebar({ videos, currentVideoId, playlistId, ownerId, title, className }: PlaylistSidebarProps) {
  const listRef = React.useRef<HTMLOListElement>(null);
  const currentIndex = videos.findIndex((video) => video.id === currentVideoId);

  // Bring the playing row into view by scrolling the list only, never the page.
  React.useEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !row) return;
    list.scrollTop = row.offsetTop - list.clientHeight / 3;
  }, [currentVideoId, videos.length]);

  return (
    <aside className={cn("overflow-hidden rounded-xl border border-border bg-card", className)}>
      <div className="border-b border-border px-3 py-2.5">
        <p className="line-clamp-1 text-sm font-semibold">{title || "Current playlist"}</p>
        <p className="text-xs text-muted-foreground">{currentIndex + 1} of {videos.length} videos</p>
      </div>

      <ol ref={listRef} className="relative max-h-[55dvh] overflow-y-auto p-1.5 xl:max-h-[calc(100dvh-13rem)]">
        {videos.map((video, index) => {
          const isActive = video.id === currentVideoId;
          const isComplete = "status" in video && video.status === "completed";
          const percent = "watchedPercentage" in video ? Number(video.watchedPercentage ?? 0) : 0;
          return (
            <li key={video.id}>
              <Link
                href={getVideoHref(video.id, playlistId, ownerId)}
                aria-current={isActive ? "true" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg p-2 transition-colors",
                  isActive ? "bg-primary/10 shadow-[inset_3px_0_0_hsl(var(--accent))]" : "hover:bg-secondary/60",
                )}
              >
                <span className="w-5 shrink-0 text-center font-mono text-[11px] text-muted-foreground">
                  {isActive ? <PlayCircle className="mx-auto h-4 w-4 text-primary" aria-label="Playing" /> : index + 1}
                </span>
                <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-md bg-secondary">
                  <VideoThumbnail
                    src={video.thumbnailUrl}
                    alt=""
                    title={video.title}
                    videoUrl={video.videoUrl}
                    sizes="96px"
                    progressPercent={percent}
                    completed={isComplete}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className={cn("line-clamp-2 text-sm leading-snug", isActive && "font-medium")}>{video.title}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>{formatDuration(video.durationSeconds)}</span>
                    {isComplete && <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-label="Watched" />}
                  </p>
                </div>
              </Link>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

function getVideoHref(videoId: string, playlistId: string, ownerId?: string | null) {
  if (ownerId) return `/playlists/${playlistId}/${videoId}?owner=${ownerId}`;
  return `/video/${videoId}?playlist=${playlistId}`;
}
