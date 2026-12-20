/**
 * Drag-and-drop planning for the Notes page tree (v11.3 N6). Pure: it turns a
 * pointer drop into a parent + order, and decides whether the sibling orders
 * need to be rewritten in the same batch. No Firestore, no React.
 */

import {
  canMove,
  depthOf,
  effectiveParents,
  orderBetween,
  type PageNode,
} from "./tree";

/** Before/after reorder a sibling; inside makes the target the new parent. */
export type DropPosition = "before" | "after" | "inside";

export type DropPlan =
  | {
      ok: true;
      /** Everything the store needs to write, including any rebalanced siblings. */
      parentId: string | null;
      order: number;
      depth: number;
      orders: Array<{ id: string; order: number }>;
      rebalanced: boolean;
    }
  | { ok: false; reason: "self" | "cycle" | "depth" | "missing" | "noop" };

/** A gap this small means midpoint inserts are running out of float room. */
export const MIN_ORDER_GAP = 2;

export function computeDropMove(
  pages: PageNode[],
  draggedId: string,
  targetId: string,
  position: DropPosition
): DropPlan {
  if (draggedId === targetId) return { ok: false, reason: "self" };
  if (!pages.some((page) => page.id === draggedId) || !pages.some((page) => page.id === targetId)) {
    return { ok: false, reason: "missing" };
  }

  const parents = effectiveParents(pages);
  const parentId = position === "inside" ? targetId : (parents.get(targetId) ?? null);
  const check = canMove(pages, draggedId, parentId);
  if (!check.ok) return { ok: false, reason: check.reason };

  const siblings = pages
    .filter((page) => page.id !== draggedId && (parents.get(page.id) ?? null) === parentId)
    .sort((a, b) => a.order - b.order);
  const targetIndex = siblings.findIndex((page) => page.id === targetId);

  let insertAt: number;
  if (position === "inside") {
    insertAt = siblings.length;
  } else if (targetIndex < 0) {
    return { ok: false, reason: "missing" };
  } else {
    insertAt = position === "before" ? targetIndex : targetIndex + 1;
  }

  const previous = siblings[insertAt - 1];
  const next = siblings[insertAt];
  const current = pages.find((page) => page.id === draggedId)!;
  const order = orderBetween(previous?.order ?? null, next?.order ?? null);

  // The move is a no-op when the page already sits exactly between these two.
  if ((parents.get(draggedId) ?? null) === parentId && Math.abs(current.order - order) < 1e-9) {
    return { ok: false, reason: "noop" };
  }

  const gapTooSmall =
    previous !== undefined && next !== undefined && next.order - previous.order < MIN_ORDER_GAP;
  const outOfRange =
    (previous !== undefined && order <= previous.order) || (next !== undefined && order >= next.order);

  if (!gapTooSmall && !outOfRange) {
    return {
      ok: true,
      parentId,
      order,
      depth: parentId ? depthOf(pages, parentId) + 1 : 1,
      orders: [{ id: draggedId, order }],
      rebalanced: false,
    };
  }

  // Rewrite the whole level with room to breathe, in the same single batch.
  const ordered = [...siblings];
  ordered.splice(insertAt, 0, current);
  const orders = ordered.map((page, index) => ({ id: page.id, order: (index + 1) * 1000 }));
  return {
    ok: true,
    parentId,
    order: (insertAt + 1) * 1000,
    depth: parentId ? depthOf(pages, parentId) + 1 : 1,
    orders,
    rebalanced: true,
  };
}

/**
 * Which part of the target row the pointer is over: top quarter = before, bottom quarter = after,
 * the generous middle half = inside (make a subpage), so nesting is easy to hit.
 */
export function dropPositionFor(ratio: number): DropPosition {
  if (ratio < 0.25) return "before";
  if (ratio > 0.75) return "after";
  return "inside";
}

/**
 * Resolves the drop position against a row's inner `[data-page-row]` hitbox so
 * mounting a list-item-shaped drop placeholder before, inside, or after the row
 * inside the droppable wrapper never flickers.
 */
export function resolveTreeRowDropPosition(params: {
  pointerY: number | null;
  rowTop: number;
  rowBottom: number;
  currentPosition: DropPosition | null;
}): DropPosition {
  const { pointerY, rowTop, rowBottom, currentPosition } = params;
  if (pointerY === null || rowBottom <= rowTop) return "inside";
  if (pointerY < rowTop) return "before";
  if (pointerY > rowBottom) {
    return currentPosition === "inside" ? "inside" : "after";
  }
  return dropPositionFor((pointerY - rowTop) / (rowBottom - rowTop));
}

export function dropFailureMessage(reason: Exclude<DropPlan, { ok: true }>["reason"]): string {
  switch (reason) {
    case "self":
      return "A page can't move onto itself";
    case "cycle":
      return "Can't move a page into its own subpage";
    case "depth":
      return "Too deeply nested";
    case "missing":
      return "That page no longer exists";
    case "noop":
      return "";
  }
}

export const NOTES_SIDEBAR_DEFAULT_PX = 288;
export const NOTES_SIDEBAR_MIN_PX = 180;
export const NOTES_SIDEBAR_MAX_PX = 480;

export function clampNotesSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return NOTES_SIDEBAR_DEFAULT_PX;
  return Math.min(NOTES_SIDEBAR_MAX_PX, Math.max(NOTES_SIDEBAR_MIN_PX, Math.round(width)));
}
