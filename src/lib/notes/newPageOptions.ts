import { depthOf, isEffectivelyHidden, MAX_DEPTH, MAX_PAGES, wouldExceedMaxPages, type PageNode } from "./tree";

export interface NewOptionAvailability {
  allowed: boolean;
  reason: string | null;
}

/**
 * Checks whether a new top-level page can be created under the 500-page limit.
 */
export function getNewPageAvailability(pages: PageNode[]): NewOptionAvailability {
  if (wouldExceedMaxPages(pages)) {
    return { allowed: false, reason: `Page limit (${MAX_PAGES}) reached` };
  }
  return { allowed: true, reason: null };
}

/**
 * Checks whether a subpage can be created beneath `parentId`, enforcing
 * the page limit, an open active parent page, and the max nesting depth (8).
 */
export function getNewSubpageAvailability(
  pages: PageNode[],
  parentId: string | null,
): NewOptionAvailability {
  if (wouldExceedMaxPages(pages)) {
    return { allowed: false, reason: `Page limit (${MAX_PAGES}) reached` };
  }
  if (!parentId) {
    return { allowed: false, reason: "Open a page first" };
  }
  const parent = pages.find((page) => page.id === parentId);
  if (!parent || isEffectivelyHidden(pages, parentId, ["trashed", "archived"])) {
    return { allowed: false, reason: "Open a page first" };
  }
  if (depthOf(pages, parentId) >= MAX_DEPTH) {
    return { allowed: false, reason: `Max depth (${MAX_DEPTH}) reached` };
  }
  return { allowed: true, reason: null };
}
