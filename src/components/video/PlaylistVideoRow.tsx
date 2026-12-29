"use client";

import Link from "next/link";
import * as React from "react";
import {
  GripVertical, CheckCircle2, Circle, Star, Clock, MoreVertical, Pencil, Trash2, ChevronUp, ChevronDown, SquareCheck, Share2,
} from "lucide-react";
import { useLongPress } from "@/hooks/useLongPress";
import { PriorityMenuItems } from "@/components/video/PriorityMenu";
import { VideoThumbnail } from "@/components/video/VideoThumbnail";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SharedBadge } from "@/components/share/SharedBadge";
import { ShareDialog } from "@/components/share/ShareDialog";
import { useMyShares } from "@/components/share/MySharesProvider";
import { formatDuration, cn } from "@/lib/utils";
import { parseLessonPartPage } from "@/lib/lessonPartPageSort";
import type { PersonalVideo, PriorityLevel } from "@/types";

const PRIORITY_DOT: Record<"high" | "medium" | "low", string> = {
  high: "bg-priorityHigh",
  medium: "bg-priorityMedium",
  low: "bg-priorityLow",
};

export function PlaylistVideoRow({
  video, watchHref, selected, selectionMode, dragHandleProps, canDrag, isSorting,
  canMoveUp, canMoveDown, onToggleSelect, onMoveUp, onMoveDown,
  onEdit, onRemove, onToggleFavorite, onToggleWatchLater, onSetPriority, onToggleWatched,
  onAddToPlaylist, tourAnchor, inSharedPlaylist, onOpenPlaylistShare,
}: {
  /** `data-tour` anchor name for the guided tour (first row only). */
  tourAnchor?: string;
  video: PersonalVideo;
  watchHref: string;
  /** True when the playlist containing this video is currently shared. */
  inSharedPlaylist?: boolean;
  onOpenPlaylistShare?: () => void;
  selected: boolean;
  /** True once any row is selected: checkboxes show and tapping a row toggles it. */
  selectionMode: boolean;
  dragHandleProps?: any;
  canDrag: boolean;
  isSorting: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onToggleSelect: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onToggleFavorite: () => void;
  onToggleWatchLater: () => void;
  onSetPriority: (p: PriorityLevel) => void;
  onToggleWatched: () => void;
  onAddToPlaylist?: () => void;
}) {
  const { lesson, part, page } = parseLessonPartPage(video.title);
  const lessonLabel = [
    lesson !== null ? `Lesson ${lesson}` : null,
    part !== null ? `Part ${part}` : null,
    page !== null ? `Page ${page}` : null,
  ].filter(Boolean).join(" · ");
  const isWatched = video.status === "completed";
  const longPress = useLongPress(() => { if (!selected) onToggleSelect(); });
  const { getShare } = useMyShares();
  const [shareOpen, setShareOpen] = React.useState(false);
  const share = getShare("video", video.id);

  // In selection mode a tap anywhere on the row (except its buttons) toggles it instead of opening the video.
  const handleClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    longPress.onClickCapture(event);
    if (event.isPropagationStopped() || !selectionMode) return;
    const target = event.target as HTMLElement;
    // Menus are portalled: their clicks bubble here through React but are not inside the row.
    if (!event.currentTarget.contains(target) || target.closest("button")) return;
    event.preventDefault();
    event.stopPropagation();
    onToggleSelect();
  };

  return (
    <div
      data-tour={tourAnchor}
      {...longPress}
      onClickCapture={handleClickCapture}
      className={cn(
        "group flex items-center gap-2 pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none] rounded-lg border border-border bg-card px-2 py-1.5 transition-colors sm:gap-3 sm:px-2.5",
        selected && "border-primary/70 bg-primary/5"
      )}
    >
      {selectionMode && (
        <Checkbox
          checked={selected}
          onCheckedChange={onToggleSelect}
          aria-label={`Select ${video.title}`}
          // Slightly larger box, with a bigger invisible touch area around it.
          className="relative h-[22px] w-[22px] shrink-0 rounded-md border-2 before:absolute before:-inset-2.5 [&_svg]:size-4"
        />
      )}

      <span
        {...(canDrag ? dragHandleProps : {})}
        data-no-hold
        className={cn(
          "hidden shrink-0 p-1 text-muted-foreground sm:block",
          canDrag ? "cursor-grab" : "pointer-events-none opacity-30"
        )}
        aria-hidden={!canDrag}
      >
        <GripVertical className="h-4 w-4" />
      </span>

      <Link href={watchHref} className="relative h-14 w-24 shrink-0 overflow-hidden rounded-md bg-secondary sm:h-12 sm:w-20">
        <VideoThumbnail
          src={video.thumbnailUrl}
          alt={video.title}
          title={video.title}
          videoUrl={video.videoUrl}
          sizes="96px"
          completed={isWatched}
          progressPercent={video.watchedPercentage}
        >
          {isWatched && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/40">
              <CheckCircle2 className="h-4 w-4 text-white" />
            </span>
          )}
        </VideoThumbnail>
      </Link>

      <div className="min-w-0 flex-1">
        <Link href={watchHref} className="block">
          <p className={cn("line-clamp-2 break-words text-sm leading-5 sm:line-clamp-1", isWatched ? "text-muted-foreground" : "font-medium")}>{video.title}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
            {lessonLabel && <span className="font-medium text-foreground/70">{lessonLabel}</span>}
            {video.durationSeconds ? <span>{formatDuration(video.durationSeconds)}</span> : null}
            {!isWatched && video.watchedPercentage > 0 && <span className="font-medium text-primary">{video.watchedPercentage}% watched</span>}
          </div>
        </Link>
        {(inSharedPlaylist || share) && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <SharedBadge share={share} onClick={() => setShareOpen(true)} />
            {inSharedPlaylist && (
              <SharedBadge
                label="In shared playlist"
                title="In shared playlist"
                onClick={onOpenPlaylistShare}
              />
            )}
          </div>
        )}
      </div>

      {/* Status indicators — compact icon row, hidden on the smallest
          screens where space is tightest; the overflow menu still exposes
          every action regardless of width. */}
      <div className="hidden shrink-0 items-center gap-0.5 sm:flex">
        {video.priority && (
          <span
            className={cn("h-2 w-2 rounded-full", PRIORITY_DOT[video.priority])}
            title={`${video.priority} priority`}
            aria-hidden
          />
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost" size="icon" onClick={onToggleFavorite}
              aria-label={video.isFavorite ? "Remove from favorites" : "Add to favorites"}
              title={video.isFavorite ? "Remove from favorites" : "Add to favorites"}
            >
              <Star className={cn("h-4 w-4", video.isFavorite && "fill-accent text-accent")} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{video.isFavorite ? "Remove from favorites" : "Add to favorites"}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost" size="icon" onClick={onToggleWatchLater}
              aria-label={video.isWatchLater ? "Remove from Watch Later" : "Add to Watch Later"}
              title={video.isWatchLater ? "Remove from Watch Later" : "Add to Watch Later"}
            >
              <Clock className={cn("h-4 w-4", video.isWatchLater && "text-accent")} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{video.isWatchLater ? "Remove from Watch Later" : "Add to Watch Later"}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost" size="icon" onClick={onToggleWatched}
              aria-label={isWatched ? "Mark unwatched" : "Mark watched"}
              title={isWatched ? "Mark unwatched" : "Mark watched"}
            >
              {isWatched ? <CheckCircle2 className="h-4 w-4 text-success" /> : <Circle className="h-4 w-4" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{isWatched ? "Mark unwatched" : "Mark watched"}</TooltipContent>
        </Tooltip>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="More actions">
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onToggleSelect}>
            <SquareCheck className="h-3.5 w-3.5" /> {selected ? "Deselect" : "Select"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {/* Favorite/Watch Later/Watched repeated here for narrow screens
              where the inline icon row above is hidden. */}
          <DropdownMenuItem className="sm:hidden" onClick={onToggleFavorite}>
            {video.isFavorite ? "Remove favorite" : "Add favorite"}
          </DropdownMenuItem>
          <DropdownMenuItem className="sm:hidden" onClick={onToggleWatchLater}>
            {video.isWatchLater ? "Remove from Watch Later" : "Add to Watch Later"}
          </DropdownMenuItem>
          <DropdownMenuItem className="sm:hidden" onClick={onToggleWatched}>
            {isWatched ? "Mark unwatched" : "Mark watched"}
          </DropdownMenuItem>
          <DropdownMenuSeparator className="sm:hidden" />
          <PriorityMenuItems priority={video.priority} onSetPriority={onSetPriority} />
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onMoveUp} disabled={!canMoveUp || isSorting}><ChevronUp className="h-3.5 w-3.5" /> Move up</DropdownMenuItem>
          <DropdownMenuItem onClick={onMoveDown} disabled={!canMoveDown || isSorting}><ChevronDown className="h-3.5 w-3.5" /> Move down</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onEdit}><Pencil className="h-3.5 w-3.5" /> Edit</DropdownMenuItem>
          {onAddToPlaylist && <DropdownMenuItem onClick={onAddToPlaylist}>Add to Playlist</DropdownMenuItem>}
          <DropdownMenuItem onClick={() => setShareOpen(true)}><Share2 className="h-3.5 w-3.5" /> Share</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onRemove} className="text-destructive focus:text-destructive"><Trash2 className="h-3.5 w-3.5" /> Remove</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
            description: video.description,
            categoryId: video.categoryId,
            platform: video.platform,
            durationSeconds: video.durationSeconds,
            ownerId: video.ownerId,
          },
        }}
      />
    </div>
  );
}
