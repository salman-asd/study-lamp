export interface FacebookFitInput {
  /** Width of the box the player sits in (the page column). */
  available: number;
  /** Size Facebook actually drew its iframe at (layout size, unaffected by our scaling). */
  width: number;
  height: number;
  /** The page's own max-height for the player (e.g. `xl:max-h-[72vh]`), if any. */
  maxHeight?: number;
  viewportHeight?: number;
}

/**
 * Facebook sizes its whole player UI (play button, volume, seek bar, "More in Video" cards) in
 * proportion to the width it is drawn at, so a wide player gets huge controls. We cannot change
 * that inside Facebook's iframe, so the only lever is how large we SHOW the player.
 *
 * Tuning knobs:
 *  - FACEBOOK_MAX_DISPLAY_WIDTH: the widest a player is shown, whatever the column width. Lower it
 *    (try 560) if controls still look too big on desktop; raise it (try 720) if the video looks
 *    too small. Phones are narrower than this, so they are not affected.
 *  - FACEBOOK_MAX_DISPLAY_HEIGHT: the tallest a player is shown (tall Reels).
 */
export const FACEBOOK_MAX_DISPLAY_WIDTH = 640;
export const FACEBOOK_MAX_DISPLAY_HEIGHT = 720;

function isPositive(n: number | undefined): n is number {
  return n !== undefined && Number.isFinite(n) && n > 0;
}

/** The box (width, height) the player may occupy on screen. */
export function facebookDisplayBox({
  available,
  maxHeight,
  viewportHeight,
}: Pick<FacebookFitInput, "available" | "maxHeight" | "viewportHeight">): { width: number; height: number } {
  const width = Math.min(available, FACEBOOK_MAX_DISPLAY_WIDTH);
  const fromViewport = isPositive(viewportHeight) ? Math.max(200, viewportHeight - 64) : Infinity;
  const fromPage = isPositive(maxHeight) ? maxHeight : Infinity;
  return { width, height: Math.min(FACEBOOK_MAX_DISPLAY_HEIGHT, fromViewport, fromPage) };
}

/**
 * Scale for Facebook's fixed-size drawing so it fits the display box in both directions. Landscape
 * (16:9), square, 4:5 and portrait (9:16) all end up as the largest size that fits, with the same
 * relative control size. Can be above 1 when the box grew after the player was drawn.
 * Returns null when a measured size is missing/zero so callers can skip the layout update.
 */
export function computeFacebookScale(input: FacebookFitInput): number | null {
  const { available, width, height } = input;
  if (!isPositive(available) || !isPositive(width) || !isPositive(height)) return null;
  const box = facebookDisplayBox(input);
  return Math.min(box.width / width, box.height / height);
}
