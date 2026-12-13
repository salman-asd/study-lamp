/**
 * Note colour palette (v11.3 N3). Values are CSS tokens, never fixed hex, so a
 * note looks right in light and dark. Old notes may still contain hex colours;
 * `colorLabelFor` reports those as "Custom".
 */

export interface NoteColor {
  id: string;
  label: string;
  /** A CSS value that resolves inside .note-surface (D59). */
  value: string;
}

export const TEXT_COLORS: NoteColor[] = [
  { id: "gray", label: "Gray", value: "var(--note-c-gray)" },
  { id: "red", label: "Red", value: "var(--note-c-red)" },
  { id: "orange", label: "Orange", value: "var(--note-c-orange)" },
  { id: "green", label: "Green", value: "var(--note-c-green)" },
  { id: "blue", label: "Blue", value: "var(--note-c-blue)" },
  { id: "purple", label: "Purple", value: "var(--note-c-purple)" },
];

export const HIGHLIGHT_COLORS: NoteColor[] = [
  { id: "yellow", label: "Yellow", value: "var(--note-h-yellow)" },
  { id: "green", label: "Green", value: "var(--note-h-green)" },
  { id: "blue", label: "Blue", value: "var(--note-h-blue)" },
  { id: "pink", label: "Pink", value: "var(--note-h-pink)" },
  { id: "orange", label: "Orange", value: "var(--note-h-orange)" },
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
