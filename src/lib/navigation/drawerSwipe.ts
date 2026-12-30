/**
 * Pure helpers for the phone navigation drawer's swipe-left-to-close gesture.
 */

export function clampDrawerSwipeOffset(dx: number): number {
  if (!Number.isFinite(dx)) return 0;
  return Math.min(0, dx);
}

export function computeDrawerBackdropOpacity(offsetPx: number, widthPx: number): number {
  const safeWidth = Math.max(1, widthPx);
  const ratio = 1 + clampDrawerSwipeOffset(offsetPx) / safeWidth;
  return Math.max(0, Math.min(1, ratio));
}

export function shouldCloseDrawerOnSwipe(input: {
  offsetPx: number;
  widthPx: number;
  velocityPxPerMs: number;
}): boolean {
  const offset = clampDrawerSwipeOffset(input.offsetPx);
  const safeWidth = Math.max(1, input.widthPx);
  if (offset <= -safeWidth * 0.35) return true;
  if (offset < -12 && input.velocityPxPerMs <= -0.45) return true;
  return false;
}
