/**
 * Pure geometry helpers for the note editor's custom scrollbar thumb.
 * Keeps thumb size, offset, and drag math testable without a DOM.
 */

export const DEFAULT_MIN_SCROLL_THUMB = 32;

export interface ScrollThumbInput {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  topInset: number;
  minThumb?: number;
}

export interface ScrollThumbRect {
  top: number;
  height: number;
}

export interface ScrollThumbDragInput {
  startScrollTop: number;
  deltaY: number;
  scrollHeight: number;
  clientHeight: number;
  topInset: number;
  maxTravel?: number;
  minThumb?: number;
}

/**
 * Computes the vertical thumb top offset and height within `[topInset, clientHeight]`,
 * or returns `null` when the container does not scroll or has no positive track height.
 */
export function computeScrollThumb(input: ScrollThumbInput): ScrollThumbRect | null {
  const {
    scrollTop,
    scrollHeight,
    clientHeight,
    topInset,
    minThumb = DEFAULT_MIN_SCROLL_THUMB,
  } = input;

  if (
    !Number.isFinite(scrollTop) ||
    !Number.isFinite(scrollHeight) ||
    !Number.isFinite(clientHeight) ||
    !Number.isFinite(topInset) ||
    !Number.isFinite(minThumb)
  ) {
    return null;
  }

  const maxScroll = scrollHeight - clientHeight;
  if (clientHeight <= 0 || maxScroll <= 0) {
    return null;
  }

  const safeTopInset = Math.max(0, topInset);
  const track = clientHeight - safeTopInset;
  if (track <= 0) {
    return null;
  }

  const safeMinThumb = Math.max(0, minThumb);
  const rawHeight = (track * clientHeight) / scrollHeight;
  const height = Math.min(track, Math.max(safeMinThumb, rawHeight));
  const clampedScrollTop = Math.min(Math.max(0, scrollTop), maxScroll);
  const maxTravel = track - height;
  const top =
    safeTopInset + (maxTravel > 0 ? (maxTravel * clampedScrollTop) / maxScroll : 0);

  return { top, height };
}

/**
 * Maps a pointer drag delta in pixels to a clamped `scrollTop` value.
 */
export function computeScrollTopFromThumbDelta(input: ScrollThumbDragInput): number {
  const {
    startScrollTop,
    deltaY,
    scrollHeight,
    clientHeight,
    topInset,
    maxTravel: providedMaxTravel,
    minThumb = DEFAULT_MIN_SCROLL_THUMB,
  } = input;

  const maxScroll = Math.max(0, scrollHeight - clientHeight);
  if (maxScroll <= 0 || !Number.isFinite(startScrollTop) || !Number.isFinite(deltaY)) {
    return 0;
  }

  const clampedStart = Math.min(Math.max(0, startScrollTop), maxScroll);
  let maxTravel = providedMaxTravel;
  if (maxTravel === undefined || !Number.isFinite(maxTravel)) {
    const thumb = computeScrollThumb({
      scrollTop: clampedStart,
      scrollHeight,
      clientHeight,
      topInset,
      minThumb,
    });
    if (!thumb) return clampedStart;
    maxTravel = Math.max(0, clientHeight - Math.max(0, topInset) - thumb.height);
  }

  if (maxTravel <= 0) return clampedStart;
  return Math.min(Math.max(0, clampedStart + (deltaY / maxTravel) * maxScroll), maxScroll);
}
