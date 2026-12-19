/**
 * Pure timestamp helpers for video moments (v13.2 BK1). No DOM, no Firebase.
 *
 * A moment stores a number of seconds. Users type and read "1:02:03" /
 * "62:03" / "123"; both directions round-trip without losing a second.
 */

/** Hard ceiling for a stored moment (48 h): rules enforce the same bound. */
export const MAX_BOOKMARK_SECONDS = 86400 * 2;

/**
 * "1:02:03" -> 3723, "62:03" -> 3723, "123" -> 123.
 * Returns null for empty, negative, non-numeric or out-of-range input.
 * Seconds/minutes beyond 59 are allowed in the last two positions only when
 * there are just two parts (e.g. "62:03"); a three-part value must be
 * h:mm:ss with mm and ss under 60.
 */
export function parseTimestamp(input: string): number | null {
  const text = input.trim();
  if (!text) return null;
  if (/^-/.test(text)) return null;
  const parts = text.split(":");
  if (parts.length < 1 || parts.length > 3) return null;
  if (parts.some((part) => !/^\d+$/.test(part))) return null;

  let seconds: number;
  if (parts.length === 3) {
    const [hours, minutes, secs] = parts.map((part) => Number.parseInt(part, 10));
    if (minutes >= 60 || secs >= 60) return null;
    seconds = hours * 3600 + minutes * 60 + secs;
  } else if (parts.length === 2) {
    const [minutes, secs] = parts.map((part) => Number.parseInt(part, 10));
    if (secs >= 60) return null;
    seconds = minutes * 60 + secs;
  } else {
    seconds = Number.parseInt(parts[0], 10);
  }
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_BOOKMARK_SECONDS) return null;
  return seconds;
}

/** 3723 -> "1:02:03", 62 -> "1:02", 5 -> "0:05". Invalid input -> "0:00". */
export function formatTimestamp(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) return `${hours}:${mm}:${ss}`;
  return `${minutes}:${ss}`;
}

/** Clamps a moment to the video's duration when it is known (leaves 0.5 s before the end, like clampSeek). */
export function clampToDuration(seconds: number, durationSeconds?: number | null): number {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (typeof durationSeconds !== "number" || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return Math.min(safe, MAX_BOOKMARK_SECONDS);
  }
  const ceiling = Math.max(0, durationSeconds - 0.5);
  return Math.min(safe, ceiling);
}

/** A link to the video page opened at a moment: /video/<id>?playlist=<p>&t=<seconds> or personal playlist path. */
export function momentHref(
  videoId: string,
  seconds: number,
  options?: { playlistId?: string | null; personal?: boolean },
): string {
  const t = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  if (options?.personal && options.playlistId) {
    return `/playlists/${options.playlistId}/${videoId}?t=${t}`;
  }
  const playlist = options?.playlistId ? `playlist=${encodeURIComponent(options.playlistId)}&` : "";
  return `/video/${videoId}?${playlist}t=${t}`;
}

/** Reads a `?t=` value from a URL (seconds). Returns null when absent or invalid. */
export function parseStartSeconds(value: string | null | undefined): number | null {
  if (!value) return null;
  // Accept plain digits only so "12abc" never turns into 12.
  if (!/^\d+$/.test(value.trim())) return null;
  const seconds = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_BOOKMARK_SECONDS) return null;
  return seconds;
}
