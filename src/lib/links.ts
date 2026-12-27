/**
 * Pure link-bookmark helpers (v13.2 BK4). No DOM, no Firebase.
 *
 * A "Saved link" is a web page the student wants to keep (article, docs,
 * tutorial, tool). It is separate from a video moment (a time inside a
 * video). This module owns validation, URL normalization, the duplicate key,
 * search and grouping; the Firestore layer only calls these.
 */

import type { LinkBookmark, LinkSource } from "@/types";

export const MAX_LINKS = 500;
export const MAX_URL_LENGTH = 2048;
export const MAX_TITLE_LENGTH = 200;
export const MAX_NOTE_LENGTH = 500;
export const MAX_TAGS = 5;
export const MAX_TAG_LENGTH = 30;

const BLOCKED_SCHEMES = ["javascript:", "data:", "file:", "vbscript:", "blob:"];

export interface LinkInput {
  url: string;
  title?: string;
  note?: string;
  tags?: string[];
  categoryId?: string;
  roadmapId?: string;
  stepId?: string;
}

export interface ValidLinkValue {
  url: string;
  title: string;
  note: string;
  tags: string[];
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

/** Public favicon URL for a link's domain, or null when no valid domain exists. */
export function faviconUrlOf(url: string, size = 64): string | null {
  const domain = domainOf(url);
  if (!domain) return null;
  const clampedSize = Math.max(16, Math.min(256, Math.round(size)));
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=${clampedSize}`;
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

export type CategoryNameMap = Readonly<Record<string, string | undefined>> | ReadonlyMap<string, string>;

/**
 * Display name for a link's category ID. Returns "" when the link has no
 * category or the category no longer exists (deleted); callers that display a
 * label use `linkCategoryLabel` so a missing category reads "Uncategorized".
 */
export function resolveCategoryName(
  categoryId: string | null | undefined,
  categoryNames?: CategoryNameMap,
): string {
  const id = (categoryId ?? "").trim();
  if (!id || !categoryNames) return "";
  const value = categoryNames instanceof Map
    ? categoryNames.get(id)
    : (categoryNames as Readonly<Record<string, string | undefined>>)[id];
  return (value ?? "").trim();
}

/** Category chip label: the category name, or "Uncategorized" for none/deleted. */
export function linkCategoryLabel(
  link: { categoryId?: string | null },
  categoryNames?: CategoryNameMap,
): string {
  return resolveCategoryName(link.categoryId, categoryNames) || "Uncategorized";
}

/** True when a link has no category or points at a category that was deleted. */
export function isUncategorizedLink(
  link: { categoryId?: string | null },
  categoryNames?: CategoryNameMap,
): boolean {
  return !resolveCategoryName(link.categoryId, categoryNames);
}

/**
 * Category filter used by the Saved toolbar. "all" keeps everything, "__none"
 * matches links without a category and links whose category was deleted
 * (shown as Uncategorized), and any other value is a category ID.
 */
export function linkMatchesCategoryFilter(
  link: { categoryId?: string | null },
  categoryFilter: string,
  categoryNames?: CategoryNameMap,
): boolean {
  if (categoryFilter === "all") return true;
  if (categoryFilter === "__none") return isUncategorizedLink(link, categoryNames);
  return (link.categoryId ?? "") === categoryFilter;
}

/** Finds an existing category whose name matches (case-insensitive, trimmed). */
export function findCategoryByName<T extends { id: string; name: string }>(
  categories: ReadonlyArray<T>,
  name: string,
): T | null {
  const needle = name.trim().toLowerCase();
  if (!needle) return null;
  return categories.find((category) => category.name.trim().toLowerCase() === needle) ?? null;
}

/** Case-insensitive search over title, note, tags, domain and (when supplied) category name. */
export function searchLinks<T extends Pick<LinkBookmark, "url" | "title" | "note" | "tags"> & { categoryId?: string | null }>(
  links: T[],
  query: string,
  categoryNames?: CategoryNameMap,
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return links;
  const words = needle.split(/\s+/).filter(Boolean);
  return links.filter((link) => {
    const parts = [link.title, link.note ?? "", ...(link.tags ?? []), domainOf(link.url)];
    if (categoryNames) parts.push(linkCategoryLabel(link, categoryNames));
    const haystack = parts.join(" ").toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

export type LinkGroupBy = "category" | "tag" | "domain" | "day";

export interface GroupLinksOptions {
  /** categoryId → name, used for "category" grouping. */
  categoryNames?: CategoryNameMap;
}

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

export function groupLinks<T extends { url: string; tags?: string[]; categoryId?: string | null; createdAt?: unknown }>(
  links: T[],
  by: LinkGroupBy,
  options?: GroupLinksOptions,
): LinkGroup<T>[] {
  const groups = new Map<string, LinkGroup<T>>();
  const push = (key: string, label: string, item: T) => {
    const existing = groups.get(key);
    if (existing) existing.items.push(item);
    else groups.set(key, { key, label, items: [item] });
  };
  for (const link of links) {
    if (by === "category") {
      const name = resolveCategoryName(link.categoryId, options?.categoryNames);
      const key = name ? (link.categoryId ?? "").trim() : "__none";
      push(key, name || "Uncategorized", link);
    } else if (by === "domain") {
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

/**
 * B1/B8/B5 pure link-write helpers. They live next to the rest of the pure
 * link rules so tests can cover the behaviour without Firebase.
 */

/**
 * Creation time for a link being written: the bookmark's original date when an
 * import has one (D4), otherwise the local clock at add time (B1). Returning a
 * real millisecond value means a newly added or imported link sorts correctly
 * under "Newest" before the server timestamp comes back.
 */
export function linkCreatedAtMillis(addDate: number | null | undefined, nowMillis: number): number {
  if (typeof addDate === "number" && Number.isFinite(addDate) && addDate > 0) return addDate;
  return nowMillis;
}

export interface LinkRestoreFields {
  url: string;
  urlKey: string;
  title: string;
  note: string | null;
  tags: string[];
  categoryId: string | null;
  roadmapId: string | null;
  stepId: string | null;
  pinned: boolean;
  source: LinkSource;
}

/** Every stored field needed to restore an undone deleted link under its original id (B5). */
export function linkRestoreFields(
  link: Pick<LinkBookmark, "url" | "urlKey" | "title" | "note" | "tags" | "categoryId" | "roadmapId" | "stepId" | "pinned" | "source">,
): LinkRestoreFields {
  return {
    url: link.url,
    urlKey: link.urlKey || normalizeUrl(link.url),
    title: link.title,
    note: link.note ?? null,
    tags: [...(link.tags ?? [])],
    categoryId: link.categoryId ?? null,
    roadmapId: link.roadmapId ?? null,
    stepId: link.stepId ?? null,
    pinned: Boolean(link.pinned),
    source: link.source,
  };
}

export interface TagAdditionPlan {
  tags: string[];
  /** The tag was newly added. */
  added: boolean;
  /** The link already has the maximum of 5 different tags, so the tag was not added (B6). */
  skipped: boolean;
}

/** Adds one tag to an existing tag list without silently dropping it past the 5-tag cap (B6). */
export function planTagAddition(existingTags: string[] | undefined, rawTag: string): TagAdditionPlan {
  const current = cleanTags(existingTags);
  const [tag] = cleanTags([rawTag]);
  if (!tag) return { tags: current, added: false, skipped: false };
  if (current.some((item) => item.toLowerCase() === tag.toLowerCase())) {
    return { tags: current, added: false, skipped: false };
  }
  if (current.length >= MAX_TAGS) return { tags: current, added: false, skipped: true };
  return { tags: [...current, tag], added: true, skipped: false };
}

export type LinkSort = "newest" | "title" | "domain";

export function sortLinks<T extends { url: string; title: string; pinned?: boolean; pinnedAt?: unknown; createdAt?: unknown }>(
  links: T[],
  sort: LinkSort,
): T[] {
  const copy = [...links];
  copy.sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    if (sort === "title") return a.title.localeCompare(b.title);
    if (sort === "domain") return domainOf(a.url).localeCompare(domainOf(b.url)) || a.title.localeCompare(b.title);
    if (a.pinned && b.pinned) {
      const pinnedDiff = asMillis(b.pinnedAt) - asMillis(a.pinnedAt);
      if (pinnedDiff !== 0) return pinnedDiff;
    }
    return asMillis(b.createdAt) - asMillis(a.createdAt);
  });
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
