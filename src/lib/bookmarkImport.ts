/**
 * Pure import planning for browser bookmarks (v13.2 BK6). No DOM, no Firebase.
 *
 * Turns parsed entries into a preview (whole-file and per-folder counts, new /
 * duplicate / invalid) and the exact list that will be written, respecting the
 * hard cap of 500 links per user (BK-D5).
 */

import { domainOf, isHttpUrl, normalizeUrl, MAX_LINKS, MAX_TITLE_LENGTH, MAX_URL_LENGTH } from "@/lib/links";
import type { ParsedBookmark } from "@/lib/bookmarksHtml";

export interface ImportFolderPreview {
  name: string;
  total: number;
  newCount: number;
  duplicateCount: number;
  invalidCount: number;
}

export interface ImportPreview {
  /** Valid entries in the file whose URL is not saved yet. */
  newCount: number;
  /** Valid entries whose normalized URL already exists (in links or earlier in the file). */
  duplicateCount: number;
  /** Non-http(s) or malformed URLs. */
  invalidCount: number;
  /** Per-folder stats, each classified on its own (so unselected folders never skew a row). */
  folders: ImportFolderPreview[];
  /** How many can still be added before the 500 cap. */
  remaining: number;
}

export interface ImportSelectionPreview {
  total: number;
  /** Unique valid entries in the selected folders that are not already saved. */
  newCount: number;
  duplicateCount: number;
  invalidCount: number;
}

export interface ImportPlanItem extends ParsedBookmark {
  categoryId?: string | null;
}

export interface ImportPlan {
  preview: ImportPreview;
  /** Counts for the ticked folders only; matches what Import considers. */
  selected: ImportSelectionPreview;
  /** New, valid entries in the selected folders, capped to `remaining` (links to write). */
  items: ImportPlanItem[];
  /** New, valid entries not written because the 500 cap was reached. */
  cappedCount: number;
}

export interface ImportPlanOptions {
  /** Selected folder names ("" = root-level links). Undefined = all folders; [] = none. */
  folders?: string[];
  /** Number of links the user already has. */
  existingCount: number;
  /** Normalized URL keys already saved. */
  existingKeys: Set<string>;
  /** Optional folder → categoryId mapping chosen in the preview (null = no category). */
  folderCategories?: Readonly<Record<string, string | null | undefined>>;
}

export interface PastedLinksParseResult {
  entries: ParsedBookmark[];
  /** Non-empty lines that are not safe http(s) URLs. */
  invalidLines: string[];
}

/**
 * Splits pasted text (one URL per line) into importable entries. Blank lines
 * are ignored; any other non-http(s) line is reported so the preview can say
 * how many lines cannot be imported instead of dropping them silently.
 */
export function parsePastedLinks(input: string): PastedLinksParseResult {
  const entries: ParsedBookmark[] = [];
  const invalidLines: string[] = [];
  for (const raw of (input ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (!isHttpUrl(line)) {
      invalidLines.push(line.slice(0, MAX_URL_LENGTH));
      continue;
    }
    const url = line.slice(0, MAX_URL_LENGTH);
    const title = (domainOf(url) || url).slice(0, MAX_TITLE_LENGTH);
    entries.push({ folder: "", title, url, addDate: null });
  }
  return { entries, invalidLines };
}

type FolderCounts = Omit<ImportFolderPreview, "name">;

/**
 * Classifies every parsed entry and returns the preview plus the entries to write.
 * A URL that appears twice in the selected folders counts as new once and
 * duplicate after. Entries in unselected folders never consume the cap or hide
 * a selected entry with the same URL.
 */
export function planBookmarkImport(entries: ParsedBookmark[], options: ImportPlanOptions): ImportPlan {
  const existing = options.existingKeys ?? new Set<string>();
  const selected = options.folders === undefined ? null : new Set(options.folders.map((folder) => folder.trim()));
  const folderStats = new Map<string, FolderCounts>();
  const folderSeen = new Map<string, Set<string>>();
  const fileSeen = new Set<string>(existing);
  const selectedSeen = new Set<string>(existing);
  const items: ParsedBookmark[] = [];
  const selectedPreview: ImportSelectionPreview = { total: 0, newCount: 0, duplicateCount: 0, invalidCount: 0 };
  const remainingAvailable = Math.max(0, MAX_LINKS - Math.max(0, options.existingCount));
  const folderCategories = options.folderCategories;
  let remaining = remainingAvailable;
  let newCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;
  let cappedCount = 0;

  for (const entry of entries ?? []) {
    const folderKey = (entry.folder ?? "").trim();
    let stat = folderStats.get(folderKey);
    if (!stat) {
      stat = { total: 0, newCount: 0, duplicateCount: 0, invalidCount: 0 };
      folderStats.set(folderKey, stat);
    }
    stat.total += 1;

    const url = (entry.url ?? "").trim();
    const key = isHttpUrl(url) ? normalizeUrl(url) : "";
    if (!key) {
      stat.invalidCount += 1;
      invalidCount += 1;
      if (!selected || selected.has(folderKey)) {
        selectedPreview.total += 1;
        selectedPreview.invalidCount += 1;
      }
      continue;
    }

    // Whole-file preview: independent of which folders are ticked.
    if (fileSeen.has(key)) {
      duplicateCount += 1;
    } else {
      fileSeen.add(key);
      newCount += 1;
    }

    // Per-folder preview: only duplicates within this folder or already saved.
    let seenInFolder = folderSeen.get(folderKey);
    if (!seenInFolder) {
      seenInFolder = new Set<string>(existing);
      folderSeen.set(folderKey, seenInFolder);
    }
    if (seenInFolder.has(key)) {
      stat.duplicateCount += 1;
    } else {
      seenInFolder.add(key);
      stat.newCount += 1;
    }

    if (selected && !selected.has(folderKey)) continue;
    selectedPreview.total += 1;
    if (selectedSeen.has(key)) {
      selectedPreview.duplicateCount += 1;
      continue;
    }
    selectedSeen.add(key);
    selectedPreview.newCount += 1;
    if (remaining > 0) {
      const item: ImportPlanItem = { ...entry, url, folder: folderKey };
      if (folderCategories !== undefined) item.categoryId = folderCategories[folderKey] ?? null;
      items.push(item);
      remaining -= 1;
    } else {
      cappedCount += 1;
    }
  }

  const folders = Array.from(folderStats.entries())
    .map(([name, stat]) => ({ name, ...stat }))
    .sort((a, b) => (a.name === "" ? -1 : b.name === "" ? 1 : a.name.localeCompare(b.name)));

  return {
    preview: {
      newCount,
      duplicateCount,
      invalidCount,
      folders,
      remaining: remainingAvailable,
    },
    selected: selectedPreview,
    items,
    cappedCount,
  };
}
