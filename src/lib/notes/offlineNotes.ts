/**
 * Pure helpers for offline Note caching, eviction, revision conflict handling,
 * ?new=1 shortcut parsing, and offline search/sync deduplication (Step O5 / P5).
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

export function conflictCopyTitle(title: string): string {
  const clean = title.trim() || "Untitled";
  return `${clean} (offline copy)`;
}

export function shouldCreateNewNoteFromQuery(params: {
  newParam: string | null;
  alreadyHandled: boolean;
  loading: boolean;
}): boolean {
  return params.newParam === "1" && !params.alreadyHandled && !params.loading;
}

export function filterActiveNotesForSearch<T extends { id: string; status: string }>(
  pages: T[],
  metaMap: ReadonlyMap<string, { title: string; tags: string[]; excerpt: string; failed?: boolean }>,
  queryText: string,
): Array<{ pageId: string; title: string; tags: string[]; excerpt: string }> {
  const needle = queryText.trim().toLowerCase();
  if (!needle) return [];
  const hits: Array<{ pageId: string; title: string; tags: string[]; excerpt: string }> = [];
  for (const page of pages) {
    if (page.status !== "active") continue;
    const info = metaMap.get(page.id);
    if (!info || info.failed) continue;
    const haystack = `${info.title} ${info.excerpt} ${info.tags.join(" ")}`.toLowerCase();
    if (haystack.includes(needle)) {
      hits.push({
        pageId: page.id,
        title: info.title,
        tags: info.tags,
        excerpt: info.excerpt,
      });
    }
  }
  return hits;
}
