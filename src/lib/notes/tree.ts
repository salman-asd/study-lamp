/**
 * Page tree logic for Notes feature.
 * Uses midpoint ordering for stable tree ordering.
 * Max depth 8, max 500 pages per user.
 */

export const MAX_DEPTH = 8;
export const MAX_PAGES = 500;

/** Minimal fields the tree helpers need; NotePageMeta is structurally compatible. */
export interface PageTreeFields {
  id: string;
  parentId: string | null;
  order: number;
  depth: number;
  status: "active" | "archived" | "trashed";
}

export interface TreePage extends PageTreeFields {
  title: string;
  isFavorite: boolean;
}

export function buildForest(pages: TreePage[]): Map<string, TreePage[]> {
  const childrenMap = new Map<string, TreePage[]>();
  for (const page of pages) {
    const parentKey = page.parentId ?? "root";
    const arr = childrenMap.get(parentKey) ?? [];
    arr.push(page);
    childrenMap.set(parentKey, arr);
  }
  for (const arr of childrenMap.values()) {
    arr.sort((a, b) => a.order - b.order);
  }
  return childrenMap;
}

export function flattenForest(childrenMap: Map<string, TreePage[]>): TreePage[] {
  const result: TreePage[] = [];
  function visit(parentId: string | null) {
    const key = parentId ?? "root";
    const children = childrenMap.get(key) ?? [];
    for (const child of children) {
      result.push(child);
      visit(child.id);
    }
  }
  visit(null);
  return result;
}

export function getOrderBetween(prev: number | null, next: number | null): number {
  if (prev === null && next === null) return 0;
  if (prev === null) return next! / 2;
  if (next === null) return prev + 1000;
  return (prev + next) / 2;
}

export function validateDepth(pages: PageTreeFields[], parentId: string | null, maxDepth = MAX_DEPTH): number {
  if (!parentId) return 1;
  const parent = pages.find((p) => p.id === parentId);
  if (!parent) return 1;
  return parent.depth + 1;
}

export function countDescendants(pages: PageTreeFields[], pageId: string): number {
  let count = 0;
  for (const page of pages) {
    if (page.parentId === pageId) {
      count++;
      count += countDescendants(pages, page.id);
    }
  }
  return count;
}

export function getSubtreeIds(pages: PageTreeFields[], pageId: string): string[] {
  const result = [pageId];
  for (const page of pages) {
    if (page.parentId === pageId) {
      result.push(...getSubtreeIds(pages, page.id));
    }
  }
  return result;
}

export function wouldExceedMaxPages(pages: readonly unknown[], addCount = 1): boolean {
  return pages.length + addCount > MAX_PAGES;
}

export function findAvailableParent(pages: PageTreeFields[], preferredParent: string | null): string | null {
  if (!preferredParent) return null;
  const parent = pages.find((p) => p.id === preferredParent);
  if (!parent) return null;
  if (parent.status === "trashed") return null;
  if (parent.depth >= MAX_DEPTH) return null;
  return preferredParent;
}

/* ==========================================================================
 * v11.2 tree helpers (D52: depth is computed, never trusted from storage)
 * ========================================================================== */

export interface PageNode {
  id: string;
  parentId: string | null;
  order: number;
  status: "active" | "archived" | "trashed";
}

export const indexById = <T extends { id: string }>(pages: T[]) => new Map(pages.map((p) => [p.id, p]));

/** Parent that really exists and does not create a loop; otherwise the page is shown as a root. */
export function effectiveParents(pages: PageNode[]): Map<string, string | null> {
  const byId = indexById(pages);
  const out = new Map<string, string | null>();
  for (const p of pages) {
    let parent = p.parentId && byId.has(p.parentId) ? p.parentId : null;
    const seen = new Set<string>([p.id]);
    let cur = parent;
    while (cur) {
      if (seen.has(cur)) {
        parent = null; // cycle: this page becomes a root
        break;
      }
      seen.add(cur);
      const next = byId.get(cur)?.parentId ?? null;
      if (next && !byId.has(next)) break;
      cur = next;
    }
    out.set(p.id, parent);
  }
  return out;
}

export function depthOf(pages: PageNode[], id: string): number {
  const parents = effectiveParents(pages);
  let d = 1;
  let cur = parents.get(id) ?? null;
  while (cur && d <= MAX_DEPTH + 1) {
    d += 1;
    cur = parents.get(cur) ?? null;
  }
  return d;
}

function childrenIndex(pages: PageNode[]): Map<string, string[]> {
  const kids = new Map<string, string[]>();
  for (const [child, parent] of effectiveParents(pages)) {
    if (!parent) continue;
    const arr = kids.get(parent) ?? [];
    arr.push(child);
    kids.set(parent, arr);
  }
  return kids;
}

export function subtreeHeight(pages: PageNode[], id: string): number {
  const kids = childrenIndex(pages);
  const walk = (n: string, depth: number): number => {
    if (depth > MAX_DEPTH + 1) return depth;
    const children = kids.get(n) ?? [];
    if (children.length === 0) return depth;
    return Math.max(...children.map((c) => walk(c, depth + 1)));
  };
  return walk(id, 1);
}

/** True when the page itself or an ancestor has one of `statuses` (trash/archive inheritance). */
export function isEffectivelyHidden(
  pages: PageNode[],
  id: string,
  statuses: PageNode["status"][] = ["trashed"]
): boolean {
  const byId = indexById(pages);
  const parents = effectiveParents(pages);
  for (let cur: string | null = id, guard = 0; cur && guard < 20; cur = parents.get(cur) ?? null, guard++) {
    const page = byId.get(cur);
    if (page && statuses.includes(page.status)) return true;
  }
  return false;
}

export type MoveCheck = { ok: true } | { ok: false; reason: "self" | "cycle" | "depth" | "missing" };

export function canMove(pages: PageNode[], id: string, newParentId: string | null): MoveCheck {
  if (newParentId === id) return { ok: false, reason: "self" };
  if (newParentId && !pages.some((p) => p.id === newParentId)) return { ok: false, reason: "missing" };
  if (newParentId) {
    const parents = effectiveParents(pages);
    for (let cur: string | null = newParentId, guard = 0; cur && guard < 50; cur = parents.get(cur) ?? null, guard++) {
      if (cur === id) return { ok: false, reason: "cycle" };
    }
  }
  const parentDepth = newParentId ? depthOf(pages, newParentId) : 0;
  if (parentDepth + subtreeHeight(pages, id) > MAX_DEPTH) return { ok: false, reason: "depth" };
  return { ok: true };
}

/** Midpoint ordering. Null prev/next mean "first" / "last" at that level. */
export function orderBetween(prev: number | null, next: number | null): number {
  if (prev === null && next === null) return 1000;
  if (prev === null) return next! / 2;
  if (next === null) return prev + 1000;
  return (prev + next) / 2;
}

export const needsRebalance = (orders: number[]) =>
  orders.some((value, index) => index > 0 && value - orders[index - 1] < 1e-6);

export const rebalance = (ids: string[]) => ids.map((id, index) => ({ id, order: (index + 1) * 1000 }));

/** Indent: become the last child of the previous sibling. */
export function indentTarget(siblings: PageNode[], id: string): { parentId: string; order: number } | null {
  const sorted = [...siblings].sort((a, b) => a.order - b.order);
  const index = sorted.findIndex((p) => p.id === id);
  if (index <= 0) return null;
  const previous = sorted[index - 1];
  return { parentId: previous.id, order: previous.order + 1000 };
}

/** Outdent: become the next sibling of the parent. */
export function outdentTarget(
  pages: PageNode[],
  id: string
): { parentId: string | null; order: number } | null {
  const parents = effectiveParents(pages);
  const parentId = parents.get(id) ?? null;
  if (!parentId) return null;
  const parent = pages.find((p) => p.id === parentId);
  if (!parent) return null;
  const grandParentId = parents.get(parentId) ?? null;
  const siblings = pages
    .filter((p) => (parents.get(p.id) ?? null) === grandParentId)
    .sort((a, b) => a.order - b.order);
  const parentIndex = siblings.findIndex((p) => p.id === parentId);
  const next = parentIndex >= 0 ? siblings[parentIndex + 1] : undefined;
  return { parentId: grandParentId, order: orderBetween(parent.order, next?.order ?? null) };
}
