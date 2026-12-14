"use client";

import { ChevronLeft, ChevronRight, Star, Clock, Flag, CheckCircle2, SquarePlay } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { PriorityLevel } from "@/types";

// Icon-only and equal-width on phones; icon + text once the bar itself is 36rem (576px) or wider.
const ITEM = "h-full min-w-0 px-0 @xl:px-2";
const TEXT = "sr-only @xl:not-sr-only";

export function VideoActionsBar({
  isFavorite, isWatchLater, priority, isCompleted, watch,
  onToggleFavorite, onToggleWatchLater, onSetPriority, onToggleWatched,
}: {
  isFavorite: boolean; isWatchLater: boolean; priority: PriorityLevel; isCompleted: boolean;
  watch: { href: string; label: string; newTab: boolean };
  onToggleFavorite: () => void; onToggleWatchLater: () => void;
  onSetPriority: (p: PriorityLevel) => void; onToggleWatched: () => void;
}) {
  return (
    <div className="@container">
      <div className="grid h-10 grid-cols-5 gap-1 rounded-xl border border-border bg-card p-1 @xl:flex @xl:flex-wrap @xl:items-center @xl:gap-1">
        <Button variant={isWatchLater ? "accent" : "ghost"} size="sm" className={ITEM} onClick={onToggleWatchLater}
          aria-pressed={isWatchLater} title="Watch later">
          <Clock /> <span className={TEXT}>Watch later</span>
        </Button>

        <Button variant={isFavorite ? "accent" : "ghost"} size="sm" className={ITEM} onClick={onToggleFavorite}
          aria-pressed={isFavorite} title="Favorite">
          <Star className={cn(isFavorite && "fill-current")} /> <span className={TEXT}>Favorite</span>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant={priority ? "accent" : "ghost"} size="sm" className={ITEM}
              title={priority ? `Priority: ${priority}` : "Set priority"}>
              <Flag className={cn(priority && "fill-current")} />
              <span className={cn(TEXT, "capitalize")}>{priority ?? "Priority"}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center">
            <DropdownMenuItem onClick={() => onSetPriority("high")}><Flag className="h-3.5 w-3.5 text-priorityHigh" /> High</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onSetPriority("medium")}><Flag className="h-3.5 w-3.5 text-priorityMedium" /> Medium</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onSetPriority("low")}><Flag className="h-3.5 w-3.5 text-priorityLow" /> Low</DropdownMenuItem>
            {priority && <DropdownMenuItem onClick={() => onSetPriority(null)}>Clear priority</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>

        <Button variant="ghost" size="sm" className={cn(ITEM, isCompleted && "bg-success text-success-foreground hover:bg-success/90")}
          onClick={onToggleWatched} aria-pressed={isCompleted} title={isCompleted ? "Mark as not watched" : "Mark as watched"}>
          <CheckCircle2 /> <span className={TEXT}>{isCompleted ? "Watched" : "Mark watched"}</span>
        </Button>

        <a
          href={watch.href}
          {...(watch.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          title={watch.label}
          className={cn(buttonVariants({ size: "sm" }), ITEM, "@xl:ml-auto")}
        >
          <SquarePlay /> <span className={TEXT}>{watch.label}</span>
        </a>
      </div>
    </div>
  );
}

export function VideoNavigation({
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
}: {
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5" disabled={!hasPrevious} onClick={onPrevious} title="Previous video">
        <ChevronLeft /> Prev
      </Button>
      <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5" disabled={!hasNext} onClick={onNext} title="Next video">
        Next <ChevronRight />
      </Button>
    </div>
  );
}
