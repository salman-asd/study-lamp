"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, PlayCircle } from "lucide-react";
import { VideoThumbnail } from "@/components/video/VideoThumbnail";
import { cn, formatDuration } from "@/lib/utils";
import type { PersonalVideo, UserVideoState, Video } from "@/types";

interface PlaylistSidebarProps {
  videos: Array<Video | PersonalVideo>;
  currentVideoId: string;
  playlistId: string;
  /** True when the videos belong to a personal playlist (links to the personal watch page). */
  personal?: boolean;
  title?: string | null;
  watchStates?: Record<string, Pick<UserVideoState, "status" | "watchedPercentage" | "currentPositionSeconds">>;
  className?: string;
}

export function PlaylistSidebar({ videos, currentVideoId, playlistId, personal, title, watchStates, className }: PlaylistSidebarProps) {
  const listRef = React.useRef<HTMLOListElement>(null);
  const currentIndex = videos.findIndex((video) => video.id === currentVideoId);
  const totalDurationSeconds = videos.reduce((total, video) => total + positiveSeconds(video.durationSeconds), 0);
  const totalWatchedSeconds = videos.reduce((total, video) => {
    const state = "status" in video ? video : watchStates?.[video.id];
    if (!state) return total;
    const duration = positiveSeconds(video.durationSeconds);
    const currentPosition = positiveSeconds(state.currentPositionSeconds);
    const watched = state.status === "completed"
      ? duration || currentPosition
      : currentPosition || duration * clampPercent(state.watchedPercentage) / 100;
    return total + Math.min(duration || watched, watched);
  }, 0);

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
        <p className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground">
          <span>{currentIndex + 1} of {videos.length} videos</span>
          <span>· {formatPlaylistDuration(totalDurationSeconds)} total</span>
          <span>· {formatPlaylistDuration(totalWatchedSeconds)} watched</span>
        </p>
      </div>

      <ol ref={listRef} className="relative max-h-[55dvh] overflow-y-auto p-1.5 xl:max-h-[calc(100dvh-13rem)]">
        {videos.map((video, index) => {
          const isActive = video.id === currentVideoId;
          const state = "status" in video ? video : watchStates?.[video.id];
          const isComplete = state?.status === "completed";
          const percent = state?.watchedPercentage ?? 0;
          return (
            <li key={video.id}>
              <Link
                href={getVideoHref(video.id, playlistId, personal)}
                aria-current={isActive ? "true" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg p-2 transition-colors",
                  isActive ? "bg-primary/10 shadow-[inset_3px_0_0_hsl(var(--accent))]" : "hover:bg-secondary/60",
                )}
              >
                <span className="w-5 shrink-0 text-center font-mono text-xs text-muted-foreground">
                  {isActive ? <PlayCircle className="mx-auto h-4 w-4 text-[hsl(var(--accent))]" aria-label="Playing" /> : index + 1}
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
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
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

function positiveSeconds(value?: number | null): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function clampPercent(value?: number | null): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

function formatPlaylistDuration(seconds: number): string {
  return seconds > 0 ? formatDuration(seconds) : "0:00";
}

function getVideoHref(videoId: string, playlistId: string, personal?: boolean) {
  if (personal) return `/playlists/${playlistId}/${videoId}`;
  return `/video/${videoId}?playlist=${playlistId}`;
}
