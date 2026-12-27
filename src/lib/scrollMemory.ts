/** Scroll positions per path, kept in memory for this tab only. */
const positions = new Map<string, number>();
let history: { path: string; at: number } | null = null;

/** A Back/Forward older than this no longer explains a page that mounts now. */
const HISTORY_WINDOW_MS = 5000;

export function rememberScroll(path: string, top: number): void {
  positions.set(path, top);
}

export function markHistoryNavigation(path: string, now: number): void {
  history = { path, at: now };
}

/** The position to restore, or null for a normal (forward link) visit. */
export function takeRestoreTarget(path: string, now: number): number | null {
  if (!history || history.path !== path) return null;
  const fresh = now - history.at <= HISTORY_WINDOW_MS;
  history = null;
  const top = positions.get(path) ?? 0;
  return fresh && top > 0 ? top : null;
}
