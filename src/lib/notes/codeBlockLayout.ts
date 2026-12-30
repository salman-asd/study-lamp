/**
 * Pure dimension parsing and clamping helpers for resizable code blocks.
 */

export const MIN_CODE_WIDTH = 220;
export const MAX_CODE_WIDTH = 1600;
export const MIN_CODE_HEIGHT = 80;
export const MAX_CODE_HEIGHT = 1200;

export function parseCodeBlockDimension(
  raw: unknown,
  min: number,
  max: number,
): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = typeof raw === "number" ? raw : Number.parseFloat(String(raw));
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(Math.min(max, Math.max(min, num)));
}

export function clampCodeWidth(width: number, maxContainerWidth: number): number {
  const upper = Math.max(MIN_CODE_WIDTH, Math.min(MAX_CODE_WIDTH, Math.floor(maxContainerWidth)));
  return Math.round(Math.min(upper, Math.max(MIN_CODE_WIDTH, width)));
}

export function clampCodeHeight(height: number): number {
  return Math.round(Math.min(MAX_CODE_HEIGHT, Math.max(MIN_CODE_HEIGHT, height)));
}

export interface ScrollbarMetrics {
  rectLeft: number;
  rectTop: number;
  rectRight: number;
  rectBottom: number;
  clientLeft: number;
  clientTop: number;
  clientWidth: number;
  clientHeight: number;
  scrollWidth: number;
  scrollHeight: number;
}

/**
 * Returns true when pointer coordinates fall on the element's horizontal or
 * vertical scrollbar track so ProseMirror can let native scrolling run untouched.
 */
export function isPointInScrollbarTrack(
  clientX: number,
  clientY: number,
  metrics: ScrollbarMetrics,
): boolean {
  if (clientX < metrics.rectLeft || clientX > metrics.rectRight) return false;
  if (clientY < metrics.rectTop || clientY > metrics.rectBottom) return false;

  const hasHScroll = metrics.scrollWidth > metrics.clientWidth + 1;
  const hasVScroll = metrics.scrollHeight > metrics.clientHeight + 1;

  const hTrackTop = metrics.rectTop + metrics.clientTop + metrics.clientHeight;
  const vTrackLeft = metrics.rectLeft + metrics.clientLeft + metrics.clientWidth;

  const inHorizontalBar = hasHScroll && clientY >= hTrackTop - 1 && clientY <= metrics.rectBottom;
  const inVerticalBar = hasVScroll && clientX >= vTrackLeft - 1 && clientX <= metrics.rectRight;

  return inHorizontalBar || inVerticalBar;
}

export function isCodeBlockScrollbarEvent(event: Event): boolean {
  if (typeof Element === "undefined") return false;
  const target = event.target instanceof Element ? event.target.closest("pre") : null;
  if (!target || !target.closest(".sl-codeblock")) return false;
  if (!("clientX" in event) || !("clientY" in event)) return false;
  const clientX = Number((event as MouseEvent).clientX);
  const clientY = Number((event as MouseEvent).clientY);
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return false;
  const rect = target.getBoundingClientRect();
  return isPointInScrollbarTrack(clientX, clientY, {
    rectLeft: rect.left,
    rectTop: rect.top,
    rectRight: rect.right,
    rectBottom: rect.bottom,
    clientLeft: target.clientLeft,
    clientTop: target.clientTop,
    clientWidth: target.clientWidth,
    clientHeight: target.clientHeight,
    scrollWidth: target.scrollWidth,
    scrollHeight: target.scrollHeight,
  });
}
