/**
 * Lightweight tracker of item IDs created or edited while not yet confirmed by the server.
 * Stores IDs only (never content) in memory + localStorage mirror so <SyncDot>
 * survives page reloads until waitForPendingWrites resolves.
 */

const STORAGE_KEY = "sl.unsyncedIds";
const DRAFTS_STORAGE_KEY = "sl.unsyncedDraftIds";
export type UnsyncedItemKind = "note" | "link";

const ids = new Set<string>();
/**
 * IDs backed by an unsent local draft. These stay marked until the draft itself
 * is confirmed synced or deleted, even when Firestore has no queued writes.
 */
const draftIds = new Set<string>();
const listeners = new Set<() => void>();
let hydrated = false;

const keyOf = (kind: UnsyncedItemKind, id: string) => `${kind}:${id}`;

function readStoredIds(key: string, target: Set<string>): void {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === "string" && item.includes(":")) target.add(item);
      }
    }
  } catch {
    // Ignore storage read errors.
  }
}

function writeStoredIds(key: string, source: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    if (source.size === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(Array.from(source)));
    }
  } catch {
    // Ignore storage quota errors.
  }
}

function ensureHydrated(): void {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  readStoredIds(STORAGE_KEY, ids);
  readStoredIds(DRAFTS_STORAGE_KEY, draftIds);
}

function persist(): void {
  writeStoredIds(STORAGE_KEY, ids);
  writeStoredIds(DRAFTS_STORAGE_KEY, draftIds);
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function markItemUnsynced(kind: UnsyncedItemKind, id: string): void {
  if (!id) return;
  ensureHydrated();
  const key = keyOf(kind, id);
  if (ids.has(key)) return;
  ids.add(key);
  persist();
  emit();
}

export function clearItemUnsynced(kind: UnsyncedItemKind, id: string): void {
  if (!id) return;
  ensureHydrated();
  const key = keyOf(kind, id);
  if (draftIds.has(key)) return;
  if (ids.delete(key)) {
    persist();
    emit();
  }
}

/** Marks an item as unsent because a local draft still holds text not confirmed by the server. */
export function markDraftUnsynced(kind: UnsyncedItemKind, id: string): void {
  if (!id) return;
  ensureHydrated();
  const key = keyOf(kind, id);
  if (draftIds.has(key)) return;
  draftIds.add(key);
  persist();
  emit();
}

export function clearDraftUnsynced(kind: UnsyncedItemKind, id: string): void {
  if (!id) return;
  ensureHydrated();
  if (!draftIds.delete(keyOf(kind, id))) return;
  persist();
  emit();
}

/** Keeps local draft markers aligned with the actual drafts stored on this device. */
export function reconcileDraftUnsyncedIds(kind: UnsyncedItemKind, activeIds: ReadonlySet<string>): void {
  ensureHydrated();
  const prefix = `${kind}:`;
  let changed = false;
  for (const key of Array.from(draftIds)) {
    if (!key.startsWith(prefix)) continue;
    const id = key.slice(prefix.length);
    if (!activeIds.has(id)) {
      draftIds.delete(key);
      changed = true;
    }
  }
  for (const id of activeIds) {
    const key = keyOf(kind, id);
    if (!draftIds.has(key)) {
      draftIds.add(key);
      changed = true;
    }
  }
  if (!changed) return;
  persist();
  emit();
}

export function clearAllDraftUnsyncedIds(): void {
  ensureHydrated();
  if (draftIds.size === 0) return;
  draftIds.clear();
  persist();
  emit();
}

/**
 * Clears queued-write markers (for example after Firestore reports no pending writes).
 * Draft-backed markers are kept unless `includeDrafts` is true, because a draft is not a
 * Firestore write and may still hold unsent text.
 */
export function clearAllUnsyncedIds(includeDrafts = false): void {
  ensureHydrated();
  const hadAny = ids.size > 0 || (includeDrafts && draftIds.size > 0);
  if (!hadAny) return;
  ids.clear();
  if (includeDrafts) draftIds.clear();
  persist();
  emit();
}

export function isItemUnsynced(kind: UnsyncedItemKind, id: string): boolean {
  ensureHydrated();
  const key = keyOf(kind, id);
  return ids.has(key) || draftIds.has(key);
}

export function getUnsyncedIdsSnapshot(): string[] {
  ensureHydrated();
  return Array.from(new Set([...ids, ...draftIds]));
}

export function subscribeUnsyncedIds(listener: () => void): () => void {
  ensureHydrated();
  listeners.add(listener);
  return () => listeners.delete(listener);
}
