/**
 * Pure link-bookmark helpers (v13.2 BK4). No DOM, no Firebase.
 *
 * A "Saved link" is a web page the student wants to keep (article, docs,
 * tutorial, tool). It is separate from a video moment (a time inside a
 * video). This module owns validation, URL normalization, the duplicate key,
 * search and grouping; the Firestore layer only calls these.
 */

import type { LinkBookmark } from "@/types";

export const MAX_LINKS = 500;
export const MAX_URL_LENGTH = 2048;
export const MAX_TITLE_LENGTH = 200;
export const MAX_NOTE_LENGTH = 500;
export const MAX_TAGS = 5;
export const MAX_TAG_LENGTH = 30;
export const MAX_FOLDER_LENGTH = 40;

const BLOCKED_SCHEMES = ["javascript:", "data:", "file:", "vbscript:", "blob:"];

export interface LinkInput {
  url: string;
  title?: string;
  note?: string;
  tags?: string[];
  folder?: string;
  categoryId?: string;
  roadmapId?: string;
  stepId?: string;
}

export interface ValidLinkValue {
  url: string;
  title: string;
  note: string;
  tags: string[];
  folder: string;
  categoryId: string;
  roadmapId: string;
  stepId: string;
}

export type ValidateLinkResult = { ok: true; value: ValidLinkValue; errors: [] } | { ok: false; errors: string[] };

/** True only for an absolute http(s) URL. Rejects javascript:, data:, file: and malformed input. */
export function isHttpUrl(url: string): boolean {
  const text = url.trim();
  if (!text || text.length > MAX_URL_LENGTH) return false;
  const lower = text.toLowerCase();
  if (BLOCKED_SCHEMES.some((scheme) => lower.startsWith(scheme))) return false;
  try {
    const parsed = new URL(text);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** Trims and returns the URL, or null when it is not a safe http(s) link. */
export function sanitizeUrl(url: string): string | null {
  const text = url.trim();
  return isHttpUrl(text) ? text : null;
}

const TRACKING_PARAM = /^(utm_[a-z0-9_]*|fbclid|gclid|dclid|msclkid|igshid)$/i;

/**
 * Normalized duplicate key (also stored as `urlKey`):
 * - lower-case scheme + host, drop a default port
 * - strip the #fragment and tracking params (utm_*, fbclid, gclid ...)
 * - keep other query params (sorted so the same page in another order matches)
 * - remove a trailing slash from the path (but keep "/" for the root)
 */
export function normalizeUrl(url: string): string {
  const safe = sanitizeUrl(url);
  if (!safe) return "";
  const parsed = new URL(safe);
  parsed.protocol = parsed.protocol.toLowerCase();
  parsed.hostname = parsed.hostname.toLowerCase();
  parsed.hash = "";
  if ((parsed.protocol === "http:" && parsed.port === "80") || (parsed.protocol === "https:" && parsed.port === "443")) {
    parsed.port = "";
  }
  const kept: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    if (!TRACKING_PARAM.test(key)) kept.push([key, value]);
  });
  kept.sort(([aKey, aValue], [bKey, bValue]) => (aKey === bKey ? aValue.localeCompare(bValue) : aKey.localeCompare(bKey)));
  const search = kept.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
  parsed.search = search ? `?${search}` : "";
  let path = parsed.pathname;
  if (path.length > 1 && path.endsWith("/")) path = path.replace(/\/+$/, "");
  parsed.pathname = path || "/";
  return parsed.toString();
}

/** Host without a leading "www." — used for the letter avatar and the domain label. */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    // Tolerate a schemeless input ("example.com/page") for display helpers; anything with
    // whitespace or no dot is not a domain.
    const head = url.trim().split(/[/?#]/)[0]?.replace(/^www\./i, "").toLowerCase() ?? "";
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(head) ? head : "";
  }
}

/** Uppercase first letter of the domain, for the letter avatar. */
export function letterAvatar(url: string): string {
  const domain = domainOf(url);
  const letter = domain.replace(/^[^a-z0-9]+/, "").charAt(0).toUpperCase();
  return letter || "?";
}

export function cleanTags(tags: string[] | undefined): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().replace(/^#/, "").slice(0, MAX_TAG_LENGTH);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(tag);
    if (result.length >= MAX_TAGS) break;
  }
  return result;
}

/** Splits a comma/space-separated tag field ("react, hooks #web") into clean tags (max 5, 30 chars each). */
export function parseTagList(input: string): string[] {
  return cleanTags(input.split(/[,\n]+/).map((part) => part.trim()).filter(Boolean));
}

/** Validates and normalizes a link form. `requireTitle` is false for imports where the tab title may be blank. */
export function validateLinkInput(input: LinkInput, options?: { requireTitle?: boolean }): ValidateLinkResult {
  const errors: string[] = [];
  const url = sanitizeUrl(input.url);
  if (!url) errors.push("Enter a valid http or https URL.");
  else if (url.length > MAX_URL_LENGTH) errors.push(`URL is longer than ${MAX_URL_LENGTH} characters.`);

  const title = (input.title ?? "").trim();
  if (options?.requireTitle !== false && !title) errors.push("Title is required.");
  if (title.length > MAX_TITLE_LENGTH) errors.push(`Title must be ${MAX_TITLE_LENGTH} characters or fewer.`);

  const note = (input.note ?? "").trim();
  if (note.length > MAX_NOTE_LENGTH) errors.push(`Note must be ${MAX_NOTE_LENGTH} characters or fewer.`);

  const folder = (input.folder ?? "").trim().slice(0, MAX_FOLDER_LENGTH);
  const tags = cleanTags(input.tags);
  const categoryId = (input.categoryId ?? "").trim();
  const roadmapId = (input.roadmapId ?? "").trim();
  const stepId = (input.stepId ?? "").trim();

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      url: url as string,
      title,
      note,
      tags,
      folder,
      categoryId,
      roadmapId,
      stepId,
    },
  };
}

/** Finds the already-saved link with the same normalized URL (duplicate check before add). */
export function findDuplicate(links: Array<Pick<LinkBookmark, "id" | "url" | "urlKey" | "title">>, url: string): Pick<LinkBookmark, "id" | "url" | "urlKey" | "title"> | null {
  const key = normalizeUrl(url);
  if (!key) return null;
  return links.find((link) => (link.urlKey || normalizeUrl(link.url)) === key) ?? null;
}

/** Case-insensitive search over title, note, tags and domain. */
export function searchLinks<T extends Pick<LinkBookmark, "url" | "title" | "note" | "tags">>(links: T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return links;
  const words = needle.split(/\s+/).filter(Boolean);
  return links.filter((link) => {
    const haystack = [link.title, link.note ?? "", ...(link.tags ?? []), domainOf(link.url)].join(" ").toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

export type LinkGroupBy = "folder" | "tag" | "domain" | "day";

export interface LinkGroup<T> {
  key: string;
  label: string;
  items: T[];
}

/**
 * Groups links for the Saved page. "day" uses createdAt (yyyy-mm-dd, "Unknown
 * date" when missing); "tag" puts a multi-tag link in every tag group and
 * untagged links under "Untagged".
 */
function asDate(createdAt: unknown): Date | null {
  if (createdAt instanceof Date) return createdAt;
  const candidate = createdAt as { toDate?: () => Date } | null | undefined;
  if (candidate && typeof candidate.toDate === "function") {
    try {
      return candidate.toDate();
    } catch {
      return null;
    }
  }
  return null;
}

function asMillis(createdAt: unknown): number {
  if (createdAt instanceof Date) return createdAt.getTime();
  const candidate = createdAt as { toMillis?: () => number; toDate?: () => Date } | null | undefined;
  if (candidate && typeof candidate.toMillis === "function") return candidate.toMillis();
  if (candidate && typeof candidate.toDate === "function") return candidate.toDate().getTime();
  return 0;
}

export function groupLinks<T extends { url: string; tags?: string[]; folder?: string | null; createdAt?: unknown }>(links: T[], by: LinkGroupBy): LinkGroup<T>[] {
  const groups = new Map<string, LinkGroup<T>>();
  const push = (key: string, label: string, item: T) => {
    const existing = groups.get(key);
    if (existing) existing.items.push(item);
    else groups.set(key, { key, label, items: [item] });
  };
  for (const link of links) {
    if (by === "folder") push(link.folder?.trim() || "No folder", link.folder?.trim() || "No folder", link);
    else if (by === "domain") {
      const domain = domainOf(link.url) || "Other";
      push(domain, domain, link);
    } else if (by === "tag") {
      const tags = link.tags?.length ? link.tags : ["Untagged"];
      for (const tag of tags) push(tag.toLowerCase(), tag, link);
    } else {
      const date = asDate(link.createdAt);
      const key = date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}` : "unknown";
      const label = date ? date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Unknown date";
      push(key, label, link);
    }
  }
  const list = Array.from(groups.values());
  if (by === "day") list.sort((a, b) => (a.key === "unknown" ? 1 : b.key === "unknown" ? -1 : b.key.localeCompare(a.key)));
  else list.sort((a, b) => a.label.localeCompare(b.label));
  return list;
}

export function uniqueFolders(links: Array<Pick<LinkBookmark, "folder">>): string[] {
  const set = new Set<string>();
  for (const link of links) {
    const folder = link.folder?.trim();
    if (folder) set.add(folder);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function uniqueTags(links: Array<Pick<LinkBookmark, "tags">>): string[] {
  const seen = new Map<string, string>();
  for (const link of links) {
    for (const tag of link.tags ?? []) {
      const key = tag.toLowerCase();
      if (!seen.has(key)) seen.set(key, tag);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export type LinkSort = "newest" | "title" | "domain";

export function sortLinks<T extends { url: string; title: string; createdAt?: unknown }>(links: T[], sort: LinkSort): T[] {
  const copy = [...links];
  if (sort === "title") copy.sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === "domain") copy.sort((a, b) => domainOf(a.url).localeCompare(domainOf(b.url)) || a.title.localeCompare(b.title));
  else copy.sort((a, b) => asMillis(b.createdAt) - asMillis(a.createdAt));
  return copy;
}

/** An "Open" href that is safe to render: only http(s) URLs survive. */
export function safeOpenHref(url: string): string | null {
  return sanitizeUrl(url);
}

export interface SharedCapturePayload {
  url: string;
  title: string;
  note: string;
}

/**
 * Extracts a clean URL, title, and note from Web Share Target query params.
 * Accepts both URL shares and text-only shares (e.g. Android share sheets that put URLs in `text`).
 */
export function extractSharedLinkPayload(params: {
  url?: string | null;
  text?: string | null;
  title?: string | null;
}): SharedCapturePayload {
  const rawUrl = (params.url ?? "").trim();
  const rawText = (params.text ?? "").trim();
  const rawTitle = (params.title ?? "").trim();

  let url = sanitizeUrl(rawUrl) ?? "";
  let note = "";

  if (!url && rawText) {
    const match = /https?:\/\/[^\s<>"']+/i.exec(rawText);
    if (match) {
      const candidate = sanitizeUrl(match[0]);
      if (candidate) {
        url = candidate;
        const remainder = rawText.replace(match[0], "").trim();
        if (remainder) note = remainder.slice(0, MAX_NOTE_LENGTH);
      }
    }
    if (!url) {
      note = rawText.slice(0, MAX_NOTE_LENGTH);
    }
  } else if (rawText && rawText !== url) {
    note = rawText.slice(0, MAX_NOTE_LENGTH);
  }

  let title = rawTitle.slice(0, MAX_TITLE_LENGTH);
  if (!title && url) {
    try {
      title = new URL(url).hostname;
    } catch {
      title = "";
    }
  }

  return { url, title, note };
}

export function buildCaptureSaveMessage(isOnline: boolean): string {
  return isOnline
    ? "Saved to Links."
    : "Saved on this device. It will sync when you are online.";
}
