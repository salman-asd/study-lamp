/**
 * Pure scroll reducer behind the phone title bar and bottom navigation bar.
 *
 * - always visible under 48 px from the top
 * - hide after 24 px of downward movement in one direction
 * - show after 12 px of upward movement in one direction
 * - short pages (under 180 px of scroll range) never hide
 * - rubber-band overscroll is clamped before comparing
 */

export const CHROME_TOP_ZONE = 48;
export const CHROME_HIDE_AFTER = 24;
export const CHROME_SHOW_AFTER = 12;
export const CHROME_SHORT_PAGE = 180;
export const KEYBOARD_HEIGHT_DELTA = 150;

export interface ChromeScrollState {
  visible: boolean;
  lastScrollTop: number;
  direction: -1 | 0 | 1;
  /** Distance accumulated in the current direction. */
  distance: number;
}

export interface ChromeScrollSample {
  scrollTop: number;
  maxScroll: number;
}

export function initialChromeScrollState(scrollTop = 0): ChromeScrollState {
  return { visible: true, lastScrollTop: scrollTop, direction: 0, distance: 0 };
}

export function nextChromeScrollState(
  state: ChromeScrollState,
  sample: ChromeScrollSample,
): ChromeScrollState {
  const maxScroll = Math.max(0, sample.maxScroll);
  const scrollTop = Math.min(Math.max(sample.scrollTop, 0), maxScroll);

  if (maxScroll < CHROME_SHORT_PAGE || scrollTop < CHROME_TOP_ZONE) {
    if (
      state.visible &&
      state.lastScrollTop === scrollTop &&
      state.direction === 0 &&
      state.distance === 0
    ) {
      return state;
    }
    return { visible: true, lastScrollTop: scrollTop, direction: 0, distance: 0 };
  }

  const delta = scrollTop - state.lastScrollTop;
  if (delta === 0) return state;

  const direction: -1 | 1 = delta > 0 ? 1 : -1;
  const stepped = state.direction === direction ? state.distance + Math.abs(delta) : Math.abs(delta);
  let visible = state.visible;
  if (visible && direction === 1 && stepped >= CHROME_HIDE_AFTER) visible = false;
  else if (!visible && direction === -1 && stepped >= CHROME_SHOW_AFTER) visible = true;

  return {
    visible,
    lastScrollTop: scrollTop,
    direction,
    distance: visible === state.visible ? stepped : 0,
  };
}

/** Phones detect the software keyboard as a large shrink between layout and visual viewport. */
export function isKeyboardHeightDelta(innerHeight: number, viewportHeight: number): boolean {
  return innerHeight - viewportHeight > KEYBOARD_HEIGHT_DELTA;
}
