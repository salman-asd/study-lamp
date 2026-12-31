"use client";

import * as React from "react";
import { Copy, Download, Minus, MoreHorizontal, Palette, Plus, Search, X } from "lucide-react";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import { AppTooltip } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NOTE_PALETTES, type NoteBg } from "@/lib/notes/noteThemes";
import { cn } from "@/lib/utils";
import { NotePaletteDots, notePaletteSwatchProps } from "./NoteAppearanceMenu";

/** Slim top bar shown while reading (v11.3 N5). Never writes to Firestore. */
export function ReadingBar({
  title,
  progress,
  fontScale,
  onFontScale,
  onCopyWholeNote,
  copyDisabled,
  onExportPrint,
  exportDisabled,
  findOpen = false,
  onToggleFind,
  state,
  children,
  onExit,
}: {
  title: string;
  progress: number;
  fontScale: number;
  onFontScale: (value: number) => void;
  onCopyWholeNote?: () => void;
  copyDisabled?: boolean;
  onExportPrint?: () => void;
  exportDisabled?: boolean;
  findOpen?: boolean;
  onToggleFind?: () => void;
  state?: "open" | "closing";
  children?: React.ReactNode;
  onExit: () => void;
}) {
  const { prefs, setPref } = useGeneralPrefs();
  return (
    <div
      data-state={state}
      className="sl-switch-bar border-b border-border bg-background/95 backdrop-blur"
    >
      <div className="relative">
      <div className="mx-auto flex h-12 max-w-4xl items-center gap-1.5 px-2.5 sm:gap-2 sm:px-4">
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
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Minus className="h-4 w-4" aria-hidden />
          </button>
          <span className="w-10 text-center text-xs text-muted-foreground">{fontScale}%</span>
          <button
            type="button"
            onClick={() => onFontScale(Math.min(130, fontScale + 10))}
            disabled={fontScale >= 130}
            aria-label="Larger text"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="hidden items-center gap-2 sm:flex">
          <NotePaletteDots compact />
        </div>
        {onToggleFind && (
          <AppTooltip label="Find in note (Ctrl/Cmd+F)">
            <button
              type="button"
              onClick={onToggleFind}
              aria-label="Find in note"
              aria-pressed={findOpen}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <Search className="h-4 w-4" aria-hidden />
            </button>
          </AppTooltip>
        )}
        <DropdownMenu>
          <AppTooltip label="Note menu">
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Note menu"
                className={cn(
                  "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
                  !onCopyWholeNote && "sm:hidden"
                )}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
          </AppTooltip>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="sm:hidden">
                <Palette className="h-4 w-4" aria-hidden /> Background
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent collisionPadding={8} className="w-44">
                <DropdownMenuRadioGroup
                  value={prefs.noteBg}
                  onValueChange={(value) => void setPref("noteBg", value as NoteBg)}
                >
                  {NOTE_PALETTES.map((palette) => {
                    const swatch = notePaletteSwatchProps(palette, false);
                    return (
                      <DropdownMenuRadioItem
                        key={palette.key}
                        value={palette.key}
                        onSelect={(event) => event.preventDefault()}
                      >
                        <span
                          aria-hidden
                          className={cn("h-3.5 w-3.5 shrink-0 rounded-full", swatch.className)}
                          style={swatch.style}
                        />
                        <span>{palette.name}</span>
                      </DropdownMenuRadioItem>
                    );
                  })}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {onCopyWholeNote && (
              <>
                <DropdownMenuSeparator className="sm:hidden" />
                <DropdownMenuItem disabled={copyDisabled} onSelect={onCopyWholeNote}>
                  <Copy className="h-4 w-4" /> Copy whole note
                </DropdownMenuItem>
              </>
            )}
            {onExportPrint && (
              <>
                {onCopyWholeNote && <DropdownMenuSeparator />}
                <DropdownMenuItem disabled={exportDisabled} onSelect={onExportPrint}>
                  <Download className="h-4 w-4" /> Export &amp; print…
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <AppTooltip label="Exit reading (Esc)">
          <button
            type="button"
            onClick={onExit}
            aria-label="Exit reading (Esc)"
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </AppTooltip>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-0.5 w-full bg-border" aria-hidden>
        <div className="h-full bg-primary transition-[width] duration-150" style={{ width: `${Math.round(progress)}%` }} />
      </div>
      </div>
      <div className="sr-only" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} />
      {children}
    </div>
  );
}
