"use client";

import * as React from "react";
import { Check, Palette, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppTooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { NOTE_BG_DEFAULT, NOTE_PALETTES, type NoteBg, type NoteFont, type NotePalette, type NoteWidth } from "@/lib/notes/noteThemes";

const WIDTHS: Array<{ key: NoteWidth; label: string }> = [
  { key: "narrow", label: "Narrow" },
  { key: "normal", label: "Normal" },
  { key: "wide", label: "Wide" },
];

/** CSS variables and theme-aware classes for a note palette swatch dot. */
export function notePaletteSwatchProps(palette: NotePalette, active = false) {
  return {
    style: {
      "--swatch-light": `hsl(${palette.swatchLight})`,
      "--swatch-dark": `hsl(${palette.swatchDark})`,
    } as React.CSSProperties,
    className: cn(
      "bg-[var(--swatch-light)] dark:bg-[var(--swatch-dark)] border",
      active ? "border-primary ring-2 ring-primary/40" : "border-foreground/25 dark:border-foreground/30"
    ),
  };
}

/** Palette dots, reused by the toolbar and the reading bar. */
export function NotePaletteDots({ compact = false }: { compact?: boolean }) {
  const { prefs, setPref } = useGeneralPrefs();
  return (
    <div className={cn("flex items-center gap-1.5", compact && "gap-1")}>
      {NOTE_PALETTES.map((palette) => {
        const active = prefs.noteBg === palette.key;
        const swatch = notePaletteSwatchProps(palette, active);
        return (
          <AppTooltip key={palette.key} label={palette.name}>
            <button
              type="button"
              onClick={() => void setPref("noteBg", palette.key as NoteBg)}
              aria-label={`${palette.name} background`}
              aria-pressed={active}
              className={cn(
                "relative grid h-6 w-6 place-items-center rounded-full transition-transform hover:scale-110",
                swatch.className
              )}
              style={swatch.style}
            >
              {active && <Check className="h-3 w-3 stroke-[2.5] text-foreground" aria-hidden />}
            </button>
          </AppTooltip>
        );
      })}
    </div>
  );
}

/** Background, column width and font controls (shared by the popover and the dialog). */
export function AppearanceControls() {
  const { prefs, setPref, setPrefs } = useGeneralPrefs();
  const isDefault =
    prefs.noteBg === NOTE_BG_DEFAULT && prefs.noteFont === "sans" && prefs.noteWidth === "normal";
  const resetAppearance = () => {
    if (isDefault) return;
    const previous = { noteBg: prefs.noteBg, noteFont: prefs.noteFont, noteWidth: prefs.noteWidth };
    void setPrefs({ noteBg: NOTE_BG_DEFAULT, noteFont: "sans", noteWidth: "normal" }).then(() => {
      toast("Appearance reset", {
        action: { label: "Undo", onClick: () => void setPrefs(previous) },
      });
    });
  };
  return (
    <div className="space-y-4">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Background</p>
          <NotePaletteDots />
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Column width</p>
          <div className="grid grid-cols-3 gap-1">
            {WIDTHS.map((width) => (
              <button
                key={width.key}
                type="button"
                onClick={() => void setPref("noteWidth", width.key)}
                aria-pressed={prefs.noteWidth === width.key}
                className={cn(
                  "cursor-pointer rounded-md border px-2 py-1 text-xs transition-colors",
                  prefs.noteWidth === width.key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border hover:bg-secondary"
                )}
              >
                {width.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Body font</p>
          <div className="grid grid-cols-2 gap-1">
            {(["sans", "serif"] as NoteFont[]).map((font) => (
              <button
                key={font}
                type="button"
                onClick={() => void setPref("noteFont", font)}
                aria-pressed={prefs.noteFont === font}
                className={cn(
                  "cursor-pointer rounded-md border px-2 py-1 text-xs capitalize transition-colors",
                  prefs.noteFont === font
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border hover:bg-secondary",
                  font === "serif" && "font-display"
                )}
              >
                {font}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Saved to your account, so it follows you to every device.
          </p>
          <button
            type="button"
            disabled={isDefault}
            onClick={resetAppearance}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border px-2 py-1 text-xs transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
            Reset
          </button>
        </div>
      </div>
  );
}

/** Appearance as a dialog, opened from the page "…" menu. */
export function NoteAppearanceDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Appearance</DialogTitle>
          <DialogDescription>How notes look on your screen.</DialogDescription>
        </DialogHeader>
        <AppearanceControls />
      </DialogContent>
    </Dialog>
  );
}

export function NoteAppearanceMenu() {
  return (
    <Popover>
      <AppTooltip label="Appearance">
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Note appearance"
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Palette className="h-4 w-4" />
            <span className="hidden lg:inline">Appearance</span>
          </button>
        </PopoverTrigger>
      </AppTooltip>
      <PopoverContent align="end" className="w-72">
        <AppearanceControls />
      </PopoverContent>
    </Popover>
  );
}
