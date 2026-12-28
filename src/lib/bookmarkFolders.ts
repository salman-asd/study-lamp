import type { Category, LinkBookmark } from "@/types";

/**
 * Bookmark folders live beside video/playlist categories (users/{uid}/categories) and are
 * told apart by `scope: "bookmark"`. A document without a scope is a video/playlist category.
 */
export function isBookmarkFolder(category: Pick<Category, "scope">): boolean {
  return category.scope === "bookmark";
}

type FiledLink = Pick<LinkBookmark, "id" | "categoryId">;

/** Video categories that bookmarks filed before folders existed still point at. */
export function legacyLinkCategories(all: Category[], links: FiledLink[]): Category[] {
  const used = new Set(links.map((link) => link.categoryId).filter(Boolean));
  return all.filter((category) => !isBookmarkFolder(category) && used.has(category.id));
}

/** What the Bookmarks page offers: its folders, plus legacy categories until they are moved. */
export function bookmarkFolderOptions(all: Category[], links: FiledLink[]): Category[] {
  return [...all.filter(isBookmarkFolder), ...legacyLinkCategories(all, links)];
}
