/**
 * Note colour palette (v11.3 N3, v11.4 P2). Values are CSS tokens, never fixed
 * hex, so a note looks right in light and dark. Old notes may still contain hex
 * colours; `colorLabelFor` reports those as "Custom".
 *
 * Every colour written into a note passes `sanitizeNoteColor` (D67) before it
 * reaches an inline style attribute.
 */

export interface NoteColor {
  id: string;
  label: string;
  /** A CSS value that resolves in the app (D65 defines the tokens on :root). */
  value: string;
}

export const TEXT_COLORS: NoteColor[] = [
  { id: "gray", label: "Gray", value: "var(--note-c-gray)" },
  { id: "red", label: "Red", value: "var(--note-c-red)" },
  { id: "orange", label: "Orange", value: "var(--note-c-orange)" },
  { id: "gold", label: "Gold", value: "var(--note-c-gold)" },
  { id: "green", label: "Green", value: "var(--note-c-green)" },
  { id: "teal", label: "Teal", value: "var(--note-c-teal)" },
  { id: "blue", label: "Blue", value: "var(--note-c-blue)" },
  { id: "purple", label: "Purple", value: "var(--note-c-purple)" },
  { id: "pink", label: "Pink", value: "var(--note-c-pink)" },
  { id: "brown", label: "Brown", value: "var(--note-c-brown)" },
];

export const HIGHLIGHT_COLORS: NoteColor[] = [
  { id: "yellow", label: "Yellow", value: "var(--note-h-yellow)" },
  { id: "orange", label: "Orange", value: "var(--note-h-orange)" },
  { id: "red", label: "Red", value: "var(--note-h-red)" },
  { id: "pink", label: "Pink", value: "var(--note-h-pink)" },
  { id: "purple", label: "Purple", value: "var(--note-h-purple)" },
  { id: "blue", label: "Blue", value: "var(--note-h-blue)" },
  { id: "teal", label: "Teal", value: "var(--note-h-teal)" },
  { id: "green", label: "Green", value: "var(--note-h-green)" },
  { id: "brown", label: "Brown", value: "var(--note-h-brown)" },
  { id: "gray", label: "Gray", value: "var(--note-h-gray)" },
];

/** The swatch colour to paint in the picker (token or an old hex value). */
export function colorLabelFor(value: string | null | undefined, list: NoteColor[] = TEXT_COLORS): string {
  if (!value) return "Default";
  return list.find((color) => color.value === value)?.label ?? "Custom";
}

export function colorFor(value: string | null | undefined, list: NoteColor[] = TEXT_COLORS): NoteColor | null {
  if (!value) return null;
  return list.find((color) => color.value === value) ?? null;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const TOKEN = /^var\(--note-(c|h)-[a-z]+\)$/;
const RGB = /^rgba?\(\s*\d{1,3}[\s,]+\d{1,3}[\s,]+\d{1,3}(?:\s*[,/]\s*(?:0|1|0?\.\d+))?\s*\)$/i;

/**
 * Allow-list for every colour stored in a note (D67): palette tokens, #rgb,
 * #rrggbb and `rgb()/rgba()` without CSS injection. Returns null for anything
 * else, so callers never write a raw user string into a style attribute.
 */
export function sanitizeNoteColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (v.length === 0 || v.length > 60) return null;
  if (TOKEN.test(v) || HEX.test(v) || RGB.test(v)) return v;
  return null;
}

/** Expand #abc to #aabbcc and lower-case it. Returns null for invalid input. */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!HEX.test(v)) return null;
  const body = v.slice(1).toLowerCase();
  return body.length === 3
    ? `#${body[0]}${body[0]}${body[1]}${body[1]}${body[2]}${body[2]}`
    : `#${body}`;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function hexToRgb(hex: string): Rgb {
  const normalized = normalizeHex(hex);
  if (!normalized) return { r: 0, g: 0, b: 0 };
  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
  };
}

/** `rgb(r g b / alpha)` for a hex colour; null when the hex is invalid. */
export function hexToRgbSlash(hex: string, alpha: number): string | null {
  const normalized = normalizeHex(hex);
  if (!normalized) return null;
  const { r, g, b } = hexToRgb(normalized);
  const safeAlpha = Math.min(1, Math.max(0, Math.round(alpha * 100) / 100));
  return `rgb(${r} ${g} ${b} / ${safeAlpha})`;
}

/** Highlights are translucent so text on top stays readable (D66). */
export function customHighlightValue(hex: string): string | null {
  return hexToRgbSlash(hex, 0.4);
}

/** WCAG relative luminance of an sRGB channel, for the contrast hint. */
export function contrastRatioHex(a: string, b: string): number {
  const luminance = (hex: string) => {
    const { r, g, b } = hexToRgb(hex);
    const channel = (value: number) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
