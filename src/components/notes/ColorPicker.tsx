"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { AppTooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { parseHslChannels } from "@/lib/notes/noteThemes";
import {
  HIGHLIGHT_COLORS,
  TEXT_COLORS,
  contrastRatioHex,
  customHighlightValue,
  normalizeHex,
  sanitizeNoteColor,
  type NoteColor,
} from "@/lib/notes/noteColors";
import { MAX_RECENT_COLORS, parseRecent, pushRecent } from "@/lib/notes/recentColors";

export type ColorKind = "text" | "highlight";

interface ColorPickerProps {
  kind: ColorKind;
  value: string | null;
  onPick: (value: string) => void;
  onClear: () => void;
  className?: string;
}

const RECENT_KEY: Record<ColorKind, string> = {
  text: "sl:note-recent-colors:text",
  highlight: "sl:note-recent-colors:highlight",
};

function readRecent(kind: ColorKind): string[] {
  try {
    return parseRecent(window.localStorage.getItem(RECENT_KEY[kind]));
  } catch {
    return [];
  }
}

function writeRecent(kind: ColorKind, list: string[]) {
  try {
    window.localStorage.setItem(RECENT_KEY[kind], JSON.stringify(list));
  } catch {
    // Private mode or full storage: recents are a convenience, not data.
  }
}

function toHexChannels(channels: string): string {
  const { r, g, b } = parseHslChannels(channels);
  const channel = (value: number) =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

/** One swatch, shared by the pickers and the selection toolbar. */
export function ColorSwatch({
  kind,
  color,
  active,
  onPick,
  onHover,
  className,
}: {
  kind: ColorKind;
  color: NoteColor;
  active?: boolean;
  onPick: (value: string) => void;
  onHover?: (label: string | null) => void;
  className?: string;
}) {
  return (
    <AppTooltip label={color.label}>
      <button
        type="button"
        aria-label={color.label}
        aria-pressed={active}
        onClick={() => onPick(color.value)}
      onMouseEnter={() => onHover?.(color.label)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(color.label)}
      onBlur={() => onHover?.(null)}
      className={cn(
        "relative grid h-8 w-8 cursor-pointer place-items-center overflow-hidden rounded-md border border-border bg-background transition-transform hover:scale-105",
        active && "ring-2 ring-primary ring-offset-1",
        className
      )}
    >
      {kind === "text" ? (
        <span aria-hidden className="text-sm font-bold leading-none" style={{ color: color.value }}>
          A
        </span>
      ) : (
        <span aria-hidden className="absolute inset-0" style={{ backgroundColor: color.value }} />
      )}
      </button>
    </AppTooltip>
  );
}

export function ColorPicker({ kind, value, onPick, onClear, className }: ColorPickerProps) {
  const colors = kind === "text" ? TEXT_COLORS : HIGHLIGHT_COLORS;
  const [caption, setCaption] = React.useState<string | null>(null);
  const [recent, setRecent] = React.useState<string[]>(() =>
    typeof window === "undefined" ? [] : readRecent(kind)
  );
  const [hex, setHex] = React.useState("#1d4ed8");
  const [hint, setHint] = React.useState<string | null>(null);

  const remember = React.useCallback(
    (next: string) => {
      setRecent((current) => {
        const list = pushRecent(current, next, MAX_RECENT_COLORS);
        writeRecent(kind, list);
        return list;
      });
    },
    [kind]
  );

  const pick = (next: string) => {
    const safe = sanitizeNoteColor(next);
    if (!safe) return;
    onPick(safe);
  };

  const applyCustom = () => {
    const normalized = normalizeHex(hex);
    if (!normalized) return;
    const stored = kind === "text" ? normalized : customHighlightValue(normalized);
    if (!stored) return;
    pick(stored);
    remember(stored);

    const surface = document.querySelector<HTMLElement>(".note-surface");
    if (!surface) return;
    const bg = getComputedStyle(surface).getPropertyValue("--note-bg").trim();
    if (!bg) return;
    const ratio = contrastRatioHex(normalized, toHexChannels(bg));
    setHint(ratio < 3 ? "Hard to read on this background" : null);
  };

  const swatchCaption = caption ?? "Hover a colour to see its name";

  return (
    <div className={cn("w-60 space-y-2", className)}>
      <div className="grid grid-cols-5 gap-1.5" role="group" aria-label={kind === "text" ? "Text colours" : "Highlight colours"}>
        {colors.map((color) => (
          <ColorSwatch
            key={color.id}
            kind={kind}
            color={color}
            active={value === color.value}
            onHover={setCaption}
            onPick={pick}
          />
        ))}
      </div>
      <p className="min-h-4 text-[11px] leading-4 text-muted-foreground">{swatchCaption}</p>

      <div className="space-y-1 rounded-md border border-border p-2">
        <div className="flex items-center gap-1.5">
          <input
            type="color"
            aria-label="Custom colour wheel"
            value={normalizeHex(hex) ?? "#1d4ed8"}
            onChange={(event) => setHex(event.target.value)}
            onMouseEnter={() => setCaption("Custom colour")}
            onFocus={() => setCaption("Custom colour")}
            className="h-7 w-8 cursor-pointer rounded border border-border bg-transparent p-0"
          />
          <span aria-hidden className="text-xs text-muted-foreground">#</span>
          <input
            value={hex.replace(/^#/, "")}
            onChange={(event) => setHex(`#${event.target.value.replace(/^#/, "").slice(0, 6)}`)}
            aria-label="Custom colour hex"
            placeholder="rrggbb"
            className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-primary/40"
          />
          <button
            type="button"
            onClick={applyCustom}
            className="h-7 cursor-pointer rounded border border-border px-2 text-xs transition-colors hover:bg-secondary"
          >
            Apply
          </button>
        </div>
        <p className="text-[10px] leading-4 text-muted-foreground">Custom colours stay the same in light and dark.</p>
        {hint && <p className="text-[10px] leading-4 text-amber-600 dark:text-amber-400">{hint}</p>}
      </div>

      {recent.length > 0 && (
        <div>
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Recent</p>
          <div className="flex flex-wrap gap-1">
            {recent.map((next) => (
              <AppTooltip key={next} label={next}>
                <button
                  type="button"
                  aria-label={`Recent colour ${next}`}
                  onClick={() => {
                    pick(next);
                    remember(next);
                  }}
                  className={cn(
                    "relative h-5 w-5 cursor-pointer overflow-hidden rounded border border-border bg-background",
                    value === next && "ring-2 ring-primary ring-offset-1"
                  )}
                >
                  <span aria-hidden className="absolute inset-0" style={{ backgroundColor: next }} />
                </button>
              </AppTooltip>
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={onClear}
        className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs transition-colors hover:bg-secondary"
      >
        <RotateCcw className="h-3 w-3" />
        {kind === "text" ? "Default colour" : "No highlight"}
      </button>
    </div>
  );
}
