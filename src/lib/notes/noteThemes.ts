/**
 * Note editor appearance (v11.3 N2). Pure data + colour maths, no React.
 * The editor background is a cross-device preference; the actual colours live
 * in src/app/note-editor.css and follow the app's light/dark tokens.
 */

export type NoteBg = "paper" | "sage" | "sky" | "blush" | "sand" | "slate" | "plain";
export type NoteFont = "serif" | "sans";
export type NoteWidth = "narrow" | "normal" | "wide";

export interface NotePalette {
  key: NoteBg;
  name: string;
  /** HSL channel string used as `--note-bg` in light mode. */
  light: string;
  /** HSL channel string used as `--note-bg` in dark mode. */
  dark: string;
  /** HSL channel string used for the palette dot in light mode. */
  swatchLight: string;
  /** HSL channel string used for the palette dot in dark mode. */
  swatchDark: string;
}

export const NOTE_PALETTES: NotePalette[] = [
  { key: "paper", name: "Paper", light: "40 33% 98%", dark: "160 16% 12%", swatchLight: "40 55% 85%", swatchDark: "40 25% 34%" },
  { key: "sage", name: "Sage", light: "140 25% 95%", dark: "150 16% 12%", swatchLight: "140 35% 78%", swatchDark: "145 35% 30%" },
  { key: "sky", name: "Sky", light: "205 60% 96%", dark: "210 22% 13%", swatchLight: "205 70% 80%", swatchDark: "208 55% 34%" },
  { key: "blush", name: "Blush", light: "350 60% 97%", dark: "345 14% 13%", swatchLight: "350 70% 85%", swatchDark: "345 40% 36%" },
  { key: "sand", name: "Sand", light: "38 45% 93%", dark: "35 14% 13%", swatchLight: "35 65% 74%", swatchDark: "30 50% 32%" },
  { key: "slate", name: "Slate", light: "215 18% 95%", dark: "220 14% 12%", swatchLight: "215 22% 74%", swatchDark: "218 18% 38%" },
  { key: "plain", name: "Plain", light: "0 0% 100%", dark: "0 0% 9%", swatchLight: "0 0% 100%", swatchDark: "0 0% 6%" },
];

export const NOTE_BG_KEYS = NOTE_PALETTES.map((palette) => palette.key);
export const NOTE_BG_DEFAULT: NoteBg = "paper";

export const NOTE_FONT_KEYS: NoteFont[] = ["serif", "sans"];
export const NOTE_WIDTH_KEYS: NoteWidth[] = ["narrow", "normal", "wide"];

/** Text colours the palette is checked against (copies of globals.css tokens). */
export const NOTE_FOREGROUND_LIGHT = "160 30% 10%";
export const NOTE_FOREGROUND_DARK = "40 20% 94%";

export function isNoteBg(value: unknown): value is NoteBg {
  return typeof value === "string" && (NOTE_BG_KEYS as string[]).includes(value);
}

export function isNoteFont(value: unknown): value is NoteFont {
  return value === "serif" || value === "sans";
}

export function isNoteWidth(value: unknown): value is NoteWidth {
  return value === "narrow" || value === "normal" || value === "wide";
}

export function notePalette(key: NoteBg): NotePalette {
  return NOTE_PALETTES.find((palette) => palette.key === key) ?? NOTE_PALETTES[0];
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Parse an "H S% L%" CSS HSL channel string (as stored in the CSS variables). */
export function parseHslChannels(value: string): Rgb {
  const [hRaw, sRaw, lRaw] = value.trim().split(/\s+/);
  const h = Number.parseFloat(hRaw);
  const s = Number.parseFloat(sRaw) / 100;
  const l = Number.parseFloat(lRaw) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return { r: r + m, g: g + m, b: b + m };
}

function channel(value: number): number {
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hslChannels: string): number {
  const { r, g, b } = parseHslChannels(hslChannels);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio (1–21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}
