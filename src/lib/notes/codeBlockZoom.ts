/**
 * Pure text-size stepping and fit-to-width helpers for code blocks.
 * Zoom is view-only state and never persisted into ProseMirror attributes.
 */

export const CODE_ZOOM_STEPS = [8, 9, 10, 11, 12, 14, 16, 18] as const;
export const DEFAULT_CODE_FONT_SIZE = 14;
export const MIN_CODE_FIT_SIZE = 8;
export const MAX_CODE_FIT_SIZE = 14;
export const DEFAULT_TAB_WIDTH = 8;

const FIT_CANDIDATES = CODE_ZOOM_STEPS.filter(
  (size) => size >= MIN_CODE_FIT_SIZE && size <= MAX_CODE_FIT_SIZE,
).reverse();

export interface CodeFitInput {
  longestLineChars: number;
  charWidthPerPx: number;
  availableWidth: number;
}

export interface CodeSizeFitCheckInput extends CodeFitInput {
  fontSize?: number;
}

/** Returns the next larger zoom step, or the maximum step (18px). */
export function nextSize(current: number): number {
  if (!Number.isFinite(current)) return DEFAULT_CODE_FONT_SIZE;
  for (const step of CODE_ZOOM_STEPS) {
    if (step > current) return step;
  }
  return CODE_ZOOM_STEPS[CODE_ZOOM_STEPS.length - 1];
}

/** Returns the next smaller zoom step, or the minimum step (8px). */
export function previousSize(current: number): number {
  if (!Number.isFinite(current)) return DEFAULT_CODE_FONT_SIZE;
  for (let i = CODE_ZOOM_STEPS.length - 1; i >= 0; i -= 1) {
    if (CODE_ZOOM_STEPS[i] < current) return CODE_ZOOM_STEPS[i];
  }
  return CODE_ZOOM_STEPS[0];
}

/** Formats a font size in px as a percentage relative to the 14px default. */
export function zoomPercent(sizePx: number): number {
  if (!Number.isFinite(sizePx) || sizePx <= 0) return 100;
  return Math.round((sizePx / DEFAULT_CODE_FONT_SIZE) * 100);
}

/**
 * Counts the widest line in rendered monospace columns, expanding each tab
 * to the next tab stop of width `tabWidth`.
 */
export function countLongestLineChars(
  text: string,
  tabWidth = DEFAULT_TAB_WIDTH,
): number {
  if (!text) return 0;
  const safeTab =
    Number.isFinite(tabWidth) && tabWidth >= 1
      ? Math.floor(tabWidth)
      : DEFAULT_TAB_WIDTH;

  let maxCols = 0;
  const lines = text.split(/\r\n|\r|\n/);
  for (const line of lines) {
    let cols = 0;
    for (const ch of line) {
      if (ch === "\t") {
        cols += safeTab - (cols % safeTab);
      } else {
        cols += 1;
      }
    }
    if (cols > maxCols) maxCols = cols;
  }
  return maxCols;
}

/** Returns true if the longest line fits inside `availableWidth` at `fontSize`. */
export function doesCodeSizeFit({
  longestLineChars,
  charWidthPerPx,
  availableWidth,
  fontSize = MIN_CODE_FIT_SIZE,
}: CodeSizeFitCheckInput): boolean {
  if (!Number.isFinite(longestLineChars) || longestLineChars <= 0) return true;
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) return false;
  if (!Number.isFinite(charWidthPerPx) || charWidthPerPx <= 0) return true;
  if (!Number.isFinite(fontSize) || fontSize <= 0) return false;
  return longestLineChars * charWidthPerPx * fontSize <= availableWidth;
}

/**
 * Returns the largest zoom step in `8..14` px at which `longestLineChars` fits
 * within `availableWidth`, clamped to `[8, 14]`.
 */
export function fitSize({
  longestLineChars,
  charWidthPerPx,
  availableWidth,
}: CodeFitInput): number {
  if (!Number.isFinite(longestLineChars) || longestLineChars <= 0) {
    return MAX_CODE_FIT_SIZE;
  }
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) {
    return MIN_CODE_FIT_SIZE;
  }
  if (!Number.isFinite(charWidthPerPx) || charWidthPerPx <= 0) {
    return DEFAULT_CODE_FONT_SIZE;
  }

  for (const candidate of FIT_CANDIDATES) {
    if (
      doesCodeSizeFit({
        longestLineChars,
        charWidthPerPx,
        availableWidth,
        fontSize: candidate,
      })
    ) {
      return candidate;
    }
  }
  return MIN_CODE_FIT_SIZE;
}
