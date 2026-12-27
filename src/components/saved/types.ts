import type { LinkGroupBy } from "@/lib/links";

export type SavedSort = "newest" | "title" | "domain";
/** Categories replaced folders on Saved; grouping is by category, tag, domain or day. */
export type SavedGroupMode = "none" | LinkGroupBy;
export type SavedViewMode = "grid" | "list";

export const SAVED_SORT_LABELS: Record<SavedSort, string> = {
  newest: "Newest",
  title: "Title",
  domain: "Domain",
};

export const SAVED_GROUP_LABELS: Record<SavedGroupMode, string> = {
  none: "No grouping",
  category: "Group: category",
  tag: "Group: tag",
  domain: "Group: domain",
  day: "Group: day",
};

export const SAVED_SORT_MODES: SavedSort[] = ["newest", "title", "domain"];
export const SAVED_GROUP_MODES: SavedGroupMode[] = ["none", "category", "tag", "domain", "day"];
