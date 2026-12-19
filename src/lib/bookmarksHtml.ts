/**
 * Pure parser for a browser bookmarks export (v13.2 BK6).
 *
 * Chrome, Edge, Firefox and Safari all export the "Netscape bookmark file"
 * format (HTML). The file is parsed in the browser; nothing is uploaded.
 * This scanner is pure (no DOM) so it can be unit-tested in Node and also
 * works when DOMParser is unavailable.
 *
 * Returned shape: `{ folder, title, url, addDate }[]`.
 * - `folder` is the FIRST-LEVEL folder name only (links inside nested folders
 *   inherit their top-level folder); root-level links have `folder: ""`.
 * - `addDate` is a Unix time in milliseconds, or null when missing/invalid.
 * - URLs are NOT filtered here (the preview classifies non-http(s) as invalid).
 */

import { MAX_FOLDER_LENGTH, MAX_TITLE_LENGTH, MAX_URL_LENGTH } from "@/lib/links";

export interface ParsedBookmark {
  folder: string;
  title: string;
  url: string;
  addDate: number | null;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "'",
  nbsp: " ",
};

/** Decodes the common HTML entities found in browser exports. */
export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function readAttribute(attributes: string, name: string): string | null {
  const pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = pattern.exec(attributes);
  if (!match) return null;
  return decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? "");
}

function parseAddDate(value: string | null): number | null {
  if (!value || !/^\d+$/.test(value.trim())) return null;
  let seconds = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  // Some exports store microseconds (16 digits).
  if (seconds > 1e14) seconds = Math.floor(seconds / 1_000_000);
  return seconds * 1000;
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

const TOKEN = /<DL\b[^>]*>|<\/DL\s*>|<H3\b[^>]*>([\s\S]*?)<\/H3\s*>|<A\b([^>]*)>([\s\S]*?)<\/A\s*>/gi;

/**
 * Parses a Netscape bookmark export. Never throws: malformed markup simply
 * yields fewer entries. Folder names are capped at 40 chars, titles at 200,
 * URLs are trimmed and capped at 2048.
 */
export function parseBookmarksHtml(html: string): ParsedBookmark[] {
  const items: ParsedBookmark[] = [];
  if (typeof html !== "string" || html.length === 0) return items;

  // Depth 0 is the implicit root; the outer <DL> is depth 1.
  let depth = 0;
  const folderStack: Array<string | undefined> = [];
  let pendingFolder: string | undefined;

  TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN.exec(html)) !== null) {
    const token = match[0];
    if (/^<DL\b/i.test(token)) {
      depth += 1;
      // The folder name announced by the preceding <H3> belongs to this <DL>.
      const name = pendingFolder !== undefined ? pendingFolder.slice(0, MAX_FOLDER_LENGTH) : undefined;
      folderStack[depth] = name;
      pendingFolder = undefined;
      continue;
    }
    if (/^<\/DL/i.test(token)) {
      delete folderStack[depth];
      depth = Math.max(0, depth - 1);
      pendingFolder = undefined;
      continue;
    }
    if (/^<H3\b/i.test(token)) {
      pendingFolder = stripTags(match[1] ?? "");
      continue;
    }
    // <A HREF=...>title</A>
    const attributes = match[2] ?? "";
    const href = readAttribute(attributes, "HREF");
    if (href === null) continue;
    const url = href.trim().slice(0, MAX_URL_LENGTH);
    if (!url) continue;
    const title = (stripTags(match[3] ?? "") || url).slice(0, MAX_TITLE_LENGTH);
    // First-level folder only: links at depth 1 (directly inside the root list)
    // have no folder; deeper links inherit folderStack[2] (the first real folder).
    const folder = depth >= 2 ? (folderStack[2] ?? "") : "";
    items.push({
      folder,
      title,
      url,
      addDate: parseAddDate(readAttribute(attributes, "ADD_DATE")),
    });
  }
  return items;
}
