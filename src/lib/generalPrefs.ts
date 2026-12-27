/**
 * General (cross-device) preferences: one small map stored at users/{uid}.generalPrefs.
 * Pure: no React, no Firebase. Shared by the API route, the client store and the pages.
 */

import { NOTE_BG_DEFAULT, NOTE_BG_KEYS, NOTE_FONT_KEYS, NOTE_WIDTH_KEYS, type NoteBg, type NoteFont, type NoteWidth } from "@/lib/notes/noteThemes";

export type StudyDock = "right" | "bottom" | "hidden";
export type ReaderZoomPref = "fit-width" | "fit-page" | "actual";
/** D54: ask every time, always use Drive, or keep in Firebase while it fits. */
export type NotesLargeBodies = "ask" | "drive" | "keep";

export interface GeneralPrefs {
  studyViewMode: "grid" | "list";
  /** Saved page layout on desktop; phones keep their own choice in localStorage. */
  savedViewMode: "grid" | "list";
  studySort: "recent" | "title" | "size";
  /** null = automatic by screen width. */
  studyDock: StudyDock | null;
  readerZoom: ReaderZoomPref;
  viewerPdf: "reader" | "drive-preview";
  viewerGoogleDoc: "reader" | "google-preview";
  viewerGoogleSheet: "reader" | "google-preview";
  /** Word and Excel files. */
  viewerOffice: "reader" | "drive-preview";
  /** Where large note bodies go: ask, always Drive, or keep in Firebase while it fits. */
  notesLargeBodies: NotesLargeBodies;
  /** Note editor background palette (v11.3 N2). Cross-device. */
  noteBg: NoteBg;
  /** Note body font family. */
  noteFont: NoteFont;
  /** Note editor column width. */
  noteWidth: NoteWidth;
  /** Proposal ids the user asked not to see again (only "don't suggest again"
   *  proposals, currently video-matched step suggestions). Capped at 20 ids. */
  hiddenSuggestions: string[];
  /** Offline pinned-files storage cap in MB (100..2048, default 500). */
  offlineCapMb: number;
}

export const DEFAULT_OFFLINE_CAP_MB = 500;
export const MIN_OFFLINE_CAP_MB = 100;
export const MAX_OFFLINE_CAP_MB = 2048;

export function sanitizeOfflineCapMb(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  return Math.max(MIN_OFFLINE_CAP_MB, Math.min(MAX_OFFLINE_CAP_MB, rounded));
}

export const DEFAULT_GENERAL_PREFS: GeneralPrefs = {
  studyViewMode: "grid",
  savedViewMode: "grid",
  studySort: "recent",
  studyDock: null,
  readerZoom: "fit-width",
  viewerPdf: "reader",
  viewerGoogleDoc: "reader",
  viewerGoogleSheet: "reader",
  viewerOffice: "reader",
  notesLargeBodies: "ask",
  noteBg: NOTE_BG_DEFAULT,
  noteFont: "sans",
  noteWidth: "normal",
  hiddenSuggestions: [],
  offlineCapMb: DEFAULT_OFFLINE_CAP_MB,
};

export const MAX_HIDDEN_SUGGESTIONS = 20;
const MAX_HIDDEN_SUGGESTION_LENGTH = 160;

/** Keeps at most 20 unique, non-empty suggestion ids. Invalid input -> undefined. */
export function sanitizeHiddenSuggestions(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const next: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (!id || id.length > MAX_HIDDEN_SUGGESTION_LENGTH || seen.has(id)) continue;
    seen.add(id);
    next.push(id);
    if (next.length >= MAX_HIDDEN_SUGGESTIONS) break;
  }
  return next;
}

export const GENERAL_PREF_KEYS = Object.keys(DEFAULT_GENERAL_PREFS) as Array<keyof GeneralPrefs>;

export const MAX_GENERAL_PREFS_BYTES = 4096;

const ALLOWED: { [K in keyof GeneralPrefs]: ReadonlyArray<unknown> } = {
  studyViewMode: ["grid", "list"],
  savedViewMode: ["grid", "list"],
  studySort: ["recent", "title", "size"],
  studyDock: ["right", "bottom", "hidden", null],
  readerZoom: ["fit-width", "fit-page", "actual"],
  viewerPdf: ["reader", "drive-preview"],
  viewerGoogleDoc: ["reader", "google-preview"],
  viewerGoogleSheet: ["reader", "google-preview"],
  viewerOffice: ["reader", "drive-preview"],
  notesLargeBodies: ["ask", "drive", "keep"],
  noteBg: NOTE_BG_KEYS,
  noteFont: NOTE_FONT_KEYS,
  noteWidth: NOTE_WIDTH_KEYS,
  hiddenSuggestions: [],
  offlineCapMb: [],
};

export function isValidGeneralPref<K extends keyof GeneralPrefs>(key: K, value: unknown): value is GeneralPrefs[K] {
  if (key === "hiddenSuggestions") return Array.isArray(value);
  if (key === "offlineCapMb") return typeof value === "number" && Number.isFinite(value);
  return ALLOWED[key].includes(value);
}

/** Accepts the legacy booleans: true -> drive, false -> ask (D54). */
export function normalizeNotesLargeBodies(value: unknown): NotesLargeBodies | undefined {
  if (value === true) return "drive";
  if (value === false) return "ask";
  if (value === "ask" || value === "drive" || value === "keep") return value;
  return undefined;
}

/** Keeps only known keys with valid values; everything else is dropped. Never throws. */
export function sanitizePartialPrefs(input: unknown): Partial<GeneralPrefs> {
  const result: Record<string, unknown> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return result as Partial<GeneralPrefs>;
  const source = input as Record<string, unknown>;
  for (const key of GENERAL_PREF_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    if (key === "notesLargeBodies") {
      const normalized = normalizeNotesLargeBodies(source[key]);
      if (normalized) result[key] = normalized;
      continue;
    }
    if (key === "hiddenSuggestions") {
      const normalized = sanitizeHiddenSuggestions(source[key]);
      if (normalized) result[key] = normalized;
      continue;
    }
    if (key === "offlineCapMb") {
      const normalized = sanitizeOfflineCapMb(source[key]);
      if (normalized !== undefined) result[key] = normalized;
      continue;
    }
    if (isValidGeneralPref(key, source[key])) result[key] = source[key];
  }
  return result as Partial<GeneralPrefs>;
}

/** A complete, valid prefs object: invalid or missing values fall back to the defaults. */
export function sanitizeGeneralPrefs(input: unknown): GeneralPrefs {
  return { ...DEFAULT_GENERAL_PREFS, ...sanitizePartialPrefs(input) };
}

/** Merge a validated partial into the stored map. Only changed keys differ from `current`. */
export function mergeGeneralPrefs(current: unknown, partial: Partial<GeneralPrefs>): GeneralPrefs {
  return { ...sanitizeGeneralPrefs(current), ...sanitizePartialPrefs(partial) };
}

export function generalPrefsSize(prefs: GeneralPrefs): number {
  return new TextEncoder().encode(JSON.stringify(prefs)).length;
}
