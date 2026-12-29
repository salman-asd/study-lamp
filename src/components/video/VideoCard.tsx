"use client";

import * as React from "react";
import Link from "next/link";
import { Star, Clock, CheckCircle2, GripVertical, Play, Flag, Plus, Trash2, Share2, Users } from "lucide-react";
import { VideoThumbnail } from "@/components/video/VideoThumbnail";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PriorityMenuItems } from "@/components/video/PriorityMenu";
import { PlatformBadge } from "@/components/video/PlatformBadge";
import { SharedBadge } from "@/components/share/SharedBadge";
import { ShareDialog } from "@/components/share/ShareDialog";
import { useMyShares } from "@/components/share/MySharesProvider";
import { useWatchLink } from "@/hooks/useWatchLink";
import { detectVideoPlatform, extractExternalVideoId } from "@/lib/video-platforms";
import { getVideoWatchHref } from "@/lib/videoRoutes";
import { cn, formatDuration } from "@/lib/utils";
import type { PriorityLevel, VideoWithState } from "@/types";

const priorityTone: Record<"high" | "medium" | "low", string> = {
  high: "text-priorityHigh",
  medium: "text-priorityMedium",
  low: "text-priorityLow",
};

function SharedMark({ className }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Shared with you"
      title="Shared with you"
      className={cn("pointer-events-none flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white", className)}
    >
      <Users className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  );
}

export function VideoCard({
  video, dragHandleProps, className, showActions = false, showSelection = false, selected = false, priority = false,
  onToggleSelect, onToggleFavorite, onToggleWatchLater, onSetPriority, onToggleWatched, onDelete, onAddToPlaylist, onShare,
}: {
  video: VideoWithState; dragHandleProps?: any; className?: string; showActions?: boolean; showSelection?: boolean; selected?: boolean;
  /** Mark true only for the first card above the fold — hints Next/Image to preload it as the LCP element instead of lazy-loading. */
  priority?: boolean;
  onToggleSelect?: () => void; onToggleFavorite?: () => void; onToggleWatchLater?: () => void; onSetPriority?: (p: PriorityLevel) => void; onToggleWatched?: () => void;
  onDelete?: () => void; onAddToPlaylist?: () => void; onShare?: () => void;
}) {
  const watchHref = getVideoWatchHref(video);
  const completed = video.state?.status === "completed";
  const platform = detectVideoPlatform(video.videoUrl) || video.platform || "generic";
  const youtubeVideoId = video.youtubeVideoId || extractExternalVideoId(video.videoUrl);
  const watch = useWatchLink(video.videoUrl, youtubeVideoId, completed ? 0 : video.state?.currentPositionSeconds || 0);
  const creator = video.creatorName || "Unknown creator";
  const addedAt = video.createdAt && typeof video.createdAt.toDate === "function"
    ? new Date(video.createdAt.toDate()).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
    : "Recently";
  const { getShare } = useMyShares();
  const [shareOpen, setShareOpen] = React.useState(false);
  const isOwnPersonal = video.source === "personal";
  const share = isOwnPersonal ? getShare("video", video.id) : null;
  const openShare = onShare ?? (isOwnPersonal ? () => setShareOpen(true) : undefined);

  return (
    <div className={cn("group flex flex-col overflow-hidden rounded-lg border border-border bg-card transition-shadow hover:shadow-md", selected && "border-primary/70 bg-primary/5", className)}>
      {showSelection && (
        <div className="flex items-center justify-end px-3 pt-3">
          <input
            type="checkbox"
            checked={selected}
            onChange={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggleSelect?.();
            }}
            className="h-4 w-4 rounded border-border text-primary"
            aria-label={`Select ${video.title}`}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
      <div className="relative">
        <Link href={watchHref} className="block">
          <VideoThumbnail
            src={video.thumbnailUrl}
            alt={video.title}
            title={video.title}
            videoUrl={video.videoUrl}
            className="aspect-video"
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            priority={priority}
            completed={completed}
            // The card renders its own completed overlay below, so the bar is
            // the only thing the thumbnail needs to contribute for that state.
            progressPercent={video.state?.watchedPercentage || 0}
            overlayStart={dragHandleProps && (
              <div
                {...dragHandleProps}
                className="absolute left-2 top-2 cursor-grab rounded bg-black/50 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100"
              >
                <GripVertical className="h-4 w-4" />
              </div>
            )}
          >
            <div className="absolute right-2 top-2 flex gap-1">
              {video.state?.isFavorite && (
                <span className="rounded-full bg-black/60 p-1"><Star className="h-3.5 w-3.5 fill-accent text-accent" /></span>
              )}
              {video.state?.isWatchLater && (
                <span className="rounded-full bg-black/60 p-1"><Clock className="h-3.5 w-3.5 text-white" /></span>
              )}
              {video.state?.priority && (
                <span className="rounded-full bg-black/60 p-1" title={`${video.state.priority} priority`}>
                  <Flag className={cn("h-3.5 w-3.5 fill-current", priorityTone[video.state.priority])} aria-hidden="true" />
                </span>
              )}
            </div>
            {video.durationSeconds ? (
              <span className="absolute bottom-3 right-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-xs text-white">{formatDuration(video.durationSeconds)}</span>
            ) : null}
            {completed && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity group-hover:opacity-100">
                <CheckCircle2 className="h-8 w-8 text-white" />
              </span>
            )}
          </VideoThumbnail>
        </Link>
        {video.source === "shared" && <SharedMark className="absolute left-2 top-2" />}
        <PlatformBadge platform={platform} href={watch.href} newTab={watch.newTab} className="absolute bottom-3 left-2 z-10" />
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="space-y-1">
          <h3 className="line-clamp-2 text-sm font-medium leading-snug">{video.title}</h3>
          <p className="truncate text-xs text-muted-foreground">{creator}</p>
          <div className="flex min-w-0 items-center justify-between gap-1">
            <p className="min-w-0 truncate text-xs text-muted-foreground">
              {video.playlistTitle || "User library"} · Added {addedAt}
            </p>
            {!showActions && openShare && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="-my-1 -mr-1.5 shrink-0 text-muted-foreground hover:text-foreground"
                    aria-label={`Share ${video.title}`}
                    onClick={(e) => {
                      e.preventDefault();
                      openShare();
                    }}
                  >
                    <Share2 aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Share video</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>

        {(completed || (isOwnPersonal && share)) && (
          <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
            {isOwnPersonal && share && <SharedBadge share={share} onClick={() => setShareOpen(true)} />}
            {completed && <Badge variant="success">Completed</Badge>}
          </div>
        )}

        {showActions && (
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline" size="sm" className="w-full px-2.5 sm:w-auto" onClick={(e) => { e.preventDefault(); window.location.href = watchHref; }}>
                  <Play className="h-3.5 w-3.5" /> Watch
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">Open video</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant={completed ? "accent" : "outline"} size="sm" className="w-full px-2.5 sm:w-auto" onClick={(e) => { e.preventDefault(); onToggleWatched?.(); }}>
                  <CheckCircle2 className="h-3.5 w-3.5" /> {completed ? "Watched" : "Mark"}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">{completed ? "Mark as not watched" : "Mark as watched"}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant={video.state?.isFavorite ? "accent" : "outline"} size="sm" className="w-full px-2.5 sm:w-auto" onClick={(e) => { e.preventDefault(); onToggleFavorite?.(); }}>
                  <Star className={cn("h-3.5 w-3.5", video.state?.isFavorite && "fill-current")} /> Favorite
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">{video.state?.isFavorite ? "Remove favorite" : "Add favorite"}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant={video.state?.isWatchLater ? "accent" : "outline"} size="sm" className="w-full px-2.5 sm:w-auto" onClick={(e) => { e.preventDefault(); onToggleWatchLater?.(); }}>
                  <Clock className="h-3.5 w-3.5" /> Later
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">{video.state?.isWatchLater ? "Remove from watch later" : "Add to watch later"}</TooltipContent>
            </Tooltip>
            {onSetPriority && (
              <Tooltip>
                <DropdownMenu>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button variant={video.state?.priority ? "accent" : "outline"} size="sm" className="w-full px-2.5 sm:w-auto">
                        <Flag className="h-3.5 w-3.5" /> Priority
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="top">Set priority</TooltipContent>
                  <DropdownMenuContent align="end">
                    <PriorityMenuItems priority={video.state?.priority} onSetPriority={onSetPriority} />
                  </DropdownMenuContent>
                </DropdownMenu>
              </Tooltip>
            )}
            {onAddToPlaylist && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline" size="sm" className="w-full px-2.5 sm:w-auto" onClick={(e) => { e.preventDefault(); onAddToPlaylist(); }}>
                    <Plus className="h-3.5 w-3.5" /> Add
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Add to playlist</TooltipContent>
              </Tooltip>
            )}
            {openShare && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline" size="sm" className="w-full px-2.5 sm:w-auto" onClick={(e) => { e.preventDefault(); openShare(); }}>
                    <Share2 className="h-3.5 w-3.5" /> Share
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Share video</TooltipContent>
              </Tooltip>
            )}
            {onDelete && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline" size="sm" className="w-full px-2.5 text-destructive sm:w-auto" onClick={(e) => { e.preventDefault(); onDelete(); }}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Delete video</TooltipContent>
              </Tooltip>
            )}
          </div>
        )}
      </div>
      {isOwnPersonal && (
        <ShareDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          item={{
            type: "video",
            video: {
              id: video.id,
              playlistId: video.playlistId,
              title: video.title,
              videoUrl: video.videoUrl,
              thumbnailUrl: video.thumbnailUrl,
              description: video.description || null,
              categoryId: video.categoryId || null,
              platform: video.platform,
              durationSeconds: video.durationSeconds,
            },
          }}
        />
      )}
    </div>
  );
}
