/**
 * Pure "click a moment -> seek the player" helper (v13.2 BK1).
 *
 * The video page passes its active PlayerController; the Saved page passes the
 * controller it registered while a moment preview is open, or null. When no
 * controller can seek (Facebook / Vimeo / generic embeds, or no player at all),
 * the caller falls back to a link that opens the video page at ?t=<seconds>.
 */

import type { PlayerController } from "@/lib/playerControl";

export interface SeekOutcome {
  ok: boolean;
  /** True when the page should fall back to "Open at this time". */
  fallback: boolean;
}

export function seekPlayerTo(player: PlayerController | null | undefined, seconds: number): SeekOutcome {
  if (!player || typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return { ok: false, fallback: true };
  }
  const target = Math.round(seconds);
  let current: number | null = null;
  try {
    current = typeof player.getCurrentTime === "function" ? player.getCurrentTime() : null;
  } catch {
    current = null;
  }
  if (typeof player.seekTo === "function") {
    try {
      const ok = player.seekTo(target);
      if (ok) return { ok: true, fallback: false };
    } catch {
      // fall through to the generic path
    }
  }
  if (typeof player.seekBy === "function" && typeof current === "number" && Number.isFinite(current)) {
    try {
      player.seekBy(target - current);
      return { ok: true, fallback: false };
    } catch {
      return { ok: false, fallback: true };
    }
  }
  return { ok: false, fallback: true };
}
