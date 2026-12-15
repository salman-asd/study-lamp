export interface FacebookScaleInput {
  available: number;
  width: number;
  height: number;
  maxHeight?: number;
  viewportHeight?: number;
}

/**
 * Clamp the pixel width we ask Facebook's plugin to draw at (its supported
 * range) to the frame's real layout width.
 */
export function clampFacebookWidth(clientWidth: number): number {
  if (!Number.isFinite(clientWidth)) return 220;
  return Math.max(220, Math.min(750, Math.round(clientWidth)));
}

/**
 * Scale the Facebook player's fixed drawing down to fit the available box.
 * The result is never above 1: we repeatedly stopped upscaling the player,
 * because enlarging it made the video and controls look blurry and oversized
 * on phones. Returns null when a measured size is missing/zero so callers can
 * skip the layout update.
 */
export function computeFacebookScale({
  available,
  width,
  height,
  maxHeight,
  viewportHeight,
}: FacebookScaleInput): number | null {
  if (
    !Number.isFinite(available) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    available <= 0 ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }

  const heightLimit =
    viewportHeight !== undefined && Number.isFinite(viewportHeight)
      ? Math.max(200, viewportHeight - 64) / height
      : Infinity;
  const maxHeightLimit =
    maxHeight !== undefined && Number.isFinite(maxHeight) && maxHeight > 0
      ? maxHeight / height
      : Infinity;

  return Math.min(1, available / width, heightLimit, maxHeightLimit);
}
