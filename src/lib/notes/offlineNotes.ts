/**
 * Pure helpers for offline Note caching, eviction, and revision conflict handling (Step O5).
 */

export const AUTO_CACHE_NOTES_LIMIT = 30;

export interface CachedNoteEntry {
  pageId: string;
  savedAt: number;
  pinned?: boolean;
}

export function selectNotesToEvict(
  entries: CachedNoteEntry[],
  limit = AUTO_CACHE_NOTES_LIMIT,
): string[] {
  const pinned = entries.filter((e) => e.pinned);
  const unpinned = entries
    .filter((e) => !e.pinned)
    .sort((a, b) => b.savedAt - a.savedAt);
  const keepBudget = Math.max(0, limit - pinned.length);
  return unpinned.slice(keepBudget).map((e) => e.pageId);
}

export type NoteConflictOutcome = "ok" | "use-server" | "conflict";

/**
 * Decides how to reconcile a local note copy with the server revision (O5 / OD policy).
 * Never silently overwrites local edits when the server revision changed on another device.
 */
export function resolveNoteConflict(params: {
  localRev: number;
  serverRev: number;
  hasLocalEdits: boolean;
}): NoteConflictOutcome {
  if (params.serverRev <= params.localRev) return "ok";
  return params.hasLocalEdits ? "conflict" : "use-server";
}

/**
 * Guarantees an offline-created note produces exactly one note when synced online.
 */
export function dedupeSyncedNoteIds(existingIds: string[], localId: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of [...existingIds, localId]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}
