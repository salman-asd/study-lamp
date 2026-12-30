import { isNavActive } from "./navConfig";

export type IndicatorDirection = "left" | "right" | "none";

export interface VisualIndexInput {
  pathname: string;
  pendingHref: string | null;
  items: ReadonlyArray<{ href: string; aliases?: readonly string[] }>;
}

export interface ShouldAnimateIndicatorInput {
  prevIndex: number;
  nextIndex: number;
  reducedMotion: boolean;
  isResize?: boolean;
}

export interface PlainLeftClickLike {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Resolves the active bar item index for visual rendering: `pendingHref` takes
 * priority immediately on tap; otherwise falls back to the current `pathname`.
 */
export function resolveVisualIndex({
  pathname,
  pendingHref,
  items,
}: VisualIndexInput): number {
  if (pendingHref) {
    const pendingIndex = items.findIndex((item) => item.href === pendingHref);
    if (pendingIndex !== -1) return pendingIndex;
  }
  return items.findIndex((item) => isNavActive(pathname, item.href, item.aliases));
}

/**
 * Computes the indicator's horizontal slide direction between two bar indices.
 */
export function getIndicatorDirection(
  fromIndex: number,
  toIndex: number,
): IndicatorDirection {
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return "none";
  return toIndex > fromIndex ? "right" : "left";
}

/**
 * Returns true only when transitioning between two distinct valid bar items and
 * neither reduced motion nor layout resize suppresses animation.
 */
export function shouldAnimateIndicator({
  prevIndex,
  nextIndex,
  reducedMotion,
  isResize = false,
}: ShouldAnimateIndicatorInput): boolean {
  if (isResize || reducedMotion) return false;
  if (prevIndex < 0 || nextIndex < 0 || prevIndex === nextIndex) return false;
  return true;
}

/** True for an unmodified primary (left) click that triggers client navigation. */
export function isPlainLeftClick(event: PlainLeftClickLike): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}
