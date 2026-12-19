/**
 * The page-level keyboard handler does not know which player (YouTube iframe or native Drive <video>)
 * is on screen. Each player registers a controller here while it is mounted; the shortcut handler talks
 * to the most recently registered one. Pure module: no DOM, no React.
 */

export interface PlayerController {
  togglePlay(): void;
  /** Move playback by a number of seconds (negative = back). */
  seekBy(deltaSeconds: number): void;
  /** 0 = start, 0.5 = middle. */
  seekToFraction(fraction: number): void;
  /**
   * Jump to an absolute second in the video (video moments, v13.2 BK1).
   * Returns false only when the player cannot seek right now; the bookmark row
   * then falls back to actually calling seekBy(delta) itself.
   */
  seekTo?(seconds: number): boolean;
  /** Current playback position in seconds, or null when the player cannot report it yet. */
  getCurrentTime?(): number | null;
  /** Change volume by a number of percentage points. */
  changeVolume(delta: number): void;
  toggleMute(): void;
  toggleFullscreen(): void;
  /** +1 = faster, -1 = slower. */
  changeSpeed(direction: 1 | -1): void;
}

interface Entry {
  token: symbol;
  controller: PlayerController;
}

const stack: Entry[] = [];

/** Registers a controller. Returns the function that removes it again (call it on unmount). */
export function registerPlayer(controller: PlayerController): () => void {
  const token = Symbol("player");
  stack.push({ token, controller });
  return () => {
    const index = stack.findIndex((entry) => entry.token === token);
    if (index >= 0) stack.splice(index, 1);
  };
}

/** The player that should receive keyboard shortcuts, or null when no controllable player is mounted. */
export function getActivePlayer(): PlayerController | null {
  return stack.length > 0 ? stack[stack.length - 1].controller : null;
}
