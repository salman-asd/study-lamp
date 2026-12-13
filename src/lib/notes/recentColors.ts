/**
 * Recent custom colours (v11.4 P2). Pure list helpers; the component owns the
 * localStorage access and wraps it in try/catch. Never sent to Firebase.
 */

import { sanitizeNoteColor } from "./noteColors";

export const MAX_RECENT_COLORS = 8;

/** Newest first, de-duplicated, sanitised, capped. Invalid values are dropped. */
export function pushRecent(list: readonly string[], value: string, max = MAX_RECENT_COLORS): string[] {
  const safe = sanitizeNoteColor(value);
  if (!safe) return list.slice(0, max);
  return [safe, ...list.filter((item) => item !== safe)].slice(0, max);
}

/** Parse a JSON array from storage, keeping only valid colours. */
export function parseRecent(value: unknown, max = MAX_RECENT_COLORS): string[] {
  let source: unknown = value;
  if (typeof value === "string") {
    try {
      source = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(source)) return [];
  const result: string[] = [];
  for (const item of source) {
    const safe = sanitizeNoteColor(item);
    if (safe && !result.includes(safe)) result.push(safe);
    if (result.length >= max) break;
  }
  return result;
}

/** Stable JSON for localStorage (the array is already ordered newest first). */
export function serializeRecent(list: readonly string[], max = MAX_RECENT_COLORS): string {
  return JSON.stringify(parseRecent([...list], max));
}
