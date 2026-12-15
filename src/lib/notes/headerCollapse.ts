export const HEADER_COLLAPSE_START = 64;
export const HEADER_COLLAPSE_HYSTERESIS = 8;

export interface CompactInput {
  prev: boolean;
  scrollTop: number;
  delta: number;
  /** True while the header must stay visible (title focused or a banner showing). */
  pinned?: boolean;
}

/**
 * Decide whether the note page header should collapse on scroll.
 * Scrolling down past 64px collapses it; scrolling up or returning near the
 * top restores it. A small delta threshold stops touch jitter from flickering
 * the header, and a pinned header never collapses.
 */
export function nextCompactState({ prev, scrollTop, delta, pinned = false }: CompactInput): boolean {
  if (pinned) return false;
  if (!Number.isFinite(scrollTop) || scrollTop <= HEADER_COLLAPSE_START) return false;
  if (!Number.isFinite(delta)) return prev;
  if (delta >= HEADER_COLLAPSE_HYSTERESIS) return true;
  if (delta <= -HEADER_COLLAPSE_HYSTERESIS) return false;
  return prev;
}
