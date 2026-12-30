"use client";

import * as React from "react";
import { Copy, Minus, MoreHorizontal, Pencil, Plus } from "lucide-react";
import { AppTooltip } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NotePaletteDots } from "./NoteAppearanceMenu";

/** Slim top bar shown while reading (v11.3 N5). Never writes to Firestore. */
export function ReadingBar({
  title,
  progress,
  fontScale,
  onFontScale,
  onCopyWholeNote,
  copyDisabled,
  onExit,
}: {
  title: string;
  progress: number;
  fontScale: number;
  onFontScale: (value: number) => void;
  onCopyWholeNote?: () => void;
  copyDisabled?: boolean;
  onExit: () => void;
}) {
  return (
    <div className="page-enter-fade sticky top-[var(--app-header-offset)] z-30 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-center gap-1.5 px-2.5 py-2 sm:gap-2 sm:px-4">
        <AppTooltip label={title}>
          <p className="min-w-0 flex-1 truncate text-sm font-medium">
            {title}
          </p>
        </AppTooltip>
        <div className="flex items-center gap-1" role="group" aria-label="Text size">
          <button
            type="button"
            onClick={() => onFontScale(Math.max(90, fontScale - 10))}
            disabled={fontScale <= 90}
            aria-label="Smaller text"
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md border border-border text-xs hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="w-10 text-center text-xs text-muted-foreground">{fontScale}%</span>
          <button
            type="button"
            onClick={() => onFontScale(Math.min(130, fontScale + 10))}
            disabled={fontScale >= 130}
            aria-label="Larger text"
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md border border-border text-xs hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="hidden items-center gap-2 sm:flex">
          <NotePaletteDots compact />
        </div>
        {onCopyWholeNote && (
          <DropdownMenu>
            <AppTooltip label="Note menu">
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Note menu"
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
            </AppTooltip>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem disabled={copyDisabled} onSelect={onCopyWholeNote}>
                <Copy className="h-4 w-4" /> Copy whole note
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <button
          type="button"
          onClick={onExit}
          aria-label="Edit mode"
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 sm:px-3"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden />
          <span>Edit mode</span>
        </button>
      </div>
      <div className="h-0.5 w-full bg-border" aria-hidden>
        <div className="h-full bg-primary transition-[width] duration-150" style={{ width: `${Math.round(progress)}%` }} />
      </div>
      <div className="sr-only" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} />
    </div>
  );
}
