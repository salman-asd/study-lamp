/**
 * Pure geometry and collision helpers for the note editor's "+" insert button.
 * Keeps layout calculations testable without a browser DOM.
 */

export type PlusButtonMode = "desktop" | "compact";

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PlusButtonLayoutInput {
  mode: PlusButtonMode;
  /** Viewport rect of the current empty line (from ProseMirror coordsAtPos). */
  line: { top: number; bottom: number };
  /** Horizontal bounds of the block containing the empty line (outside markers/checkboxes/borders). */
  blockBounds: { left: number; right: number };
  /** Unobstructed visible area of the editor scroll container in viewport coordinates. */
  visibleArea: Rect;
  /** Active floating UI bars (block toolbar, selection toolbar, mobile nav/fab) to avoid. */
  obstacles?: Rect[];
  /** Minimum vertical height needed to open the insert menu downward without flipping up. */
  menuMinHeight?: number;
}

export interface PlusButtonLayoutResult {
  /** Top coordinate of the interactive button box (equals visibleTop on desktop). */
  top: number;
  /** Left coordinate of the interactive button box (equals visibleLeft on desktop). */
  left: number;
  /** Top coordinate of the visible 24px or 32px button graphic. */
  visibleTop: number;
  /** Left coordinate of the visible 24px or 32px button graphic. */
  visibleLeft: number;
  visibleSize: 24 | 32;
  tapSize: 24 | 44;
  /** True when there isn't enough room below the button and there is more room above. */
  preferUpward: boolean;
}

export const DESKTOP_BUTTON_SIZE = 24;
export const DESKTOP_GUTTER_GAP = 8;
export const COMPACT_VISIBLE_SIZE = 32;
export const COMPACT_TAP_SIZE = 44;
export const COMPACT_RIGHT_GAP = 4;
export const DEFAULT_MENU_MIN_HEIGHT = 260;

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function intersectRects(rects: Rect[]): Rect {
  if (rects.length === 0) {
    return { left: 0, top: 0, right: 0, bottom: 0 };
  }
  let left = rects[0].left;
  let top = rects[0].top;
  let right = rects[0].right;
  let bottom = rects[0].bottom;
  for (let i = 1; i < rects.length; i += 1) {
    left = Math.max(left, rects[i].left);
    top = Math.max(top, rects[i].top);
    right = Math.min(right, rects[i].right);
    bottom = Math.min(bottom, rects[i].bottom);
  }
  return { left, top, right, bottom };
}

/**
 * Computes the "+" button position, or `null` if the empty line's button would sit
 * outside the unobstructed visible scroll area or overlap another control.
 * Never clamps the vertical position to the bottom or top edge.
 */
export function computePlusButtonPosition(
  input: PlusButtonLayoutInput,
): PlusButtonLayoutResult | null {
  const {
    mode,
    line,
    blockBounds,
    visibleArea,
    obstacles = [],
    menuMinHeight = DEFAULT_MENU_MIN_HEIGHT,
  } = input;

  if (visibleArea.right <= visibleArea.left || visibleArea.bottom <= visibleArea.top) {
    return null;
  }

  const lineCenter = (line.top + line.bottom) / 2;
  const visibleSize: 24 | 32 = mode === "desktop" ? DESKTOP_BUTTON_SIZE : COMPACT_VISIBLE_SIZE;
  const tapSize: 24 | 44 = mode === "desktop" ? DESKTOP_BUTTON_SIZE : COMPACT_TAP_SIZE;
  const tapPad = (tapSize - visibleSize) / 2;

  const visibleTop = Math.round(lineCenter - visibleSize / 2);
  const visibleBottom = visibleTop + visibleSize;

  // Never clamp to the screen bottom or top: hide whenever outside the visible scroll area.
  if (visibleTop < visibleArea.top || visibleBottom > visibleArea.bottom) {
    return null;
  }

  const visibleLeft =
    mode === "desktop"
      ? Math.round(blockBounds.left - visibleSize - DESKTOP_GUTTER_GAP)
      : Math.round(blockBounds.right + COMPACT_RIGHT_GAP);
  const visibleRight = visibleLeft + visibleSize;

  if (visibleLeft < visibleArea.left + 2 || visibleRight > visibleArea.right - 2) {
    return null;
  }

  const visibleRect: Rect = {
    left: visibleLeft,
    top: visibleTop,
    right: visibleRight,
    bottom: visibleBottom,
  };

  for (const obstacle of obstacles) {
    if (obstacle.right <= obstacle.left || obstacle.bottom <= obstacle.top) continue;
    if (rectsOverlap(visibleRect, obstacle)) {
      return null;
    }
  }

  const roomBelow = visibleArea.bottom - visibleBottom - 8;
  const roomAbove = visibleTop - visibleArea.top - 8;
  const preferUpward = roomBelow < menuMinHeight && roomAbove > roomBelow;

  return {
    top: visibleTop - tapPad,
    left: visibleLeft - tapPad,
    visibleTop,
    visibleLeft,
    visibleSize,
    tapSize,
    preferUpward,
  };
}
