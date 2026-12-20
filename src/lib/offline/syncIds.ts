/**
 * Lightweight tracker of item IDs created or edited while not yet confirmed by the server.
 * Stores IDs only (never content) in memory + localStorage mirror so <SyncDot>
 * survives page reloads until waitForPendingWrites resolves.
 */

const STORAGE_KEY = "sl.unsyncedIds";
export type UnsyncedItemKind = "note" | "link";

const ids = new Set<string>();
const listeners = new Set<() => void>();
let hydrated = false;

const keyOf = (kind: UnsyncedItemKind, id: string) => `${kind}:${id}`;

function ensureHydrated(): void {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === "string" && item.includes(":")) ids.add(item);
      }
    }
  } catch {
    // Ignore storage read errors.
  }
}

function persist(): void {
  if (typeof window === "undefined") return;
  try {
    if (ids.size === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(ids)));
    }
  } catch {
    // Ignore storage quota errors.
  }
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
  if (ids.delete(keyOf(kind, id))) {
    persist();
    emit();
  }
}

export function clearAllUnsyncedIds(): void {
  ensureHydrated();
  if (ids.size === 0) return;
  ids.clear();
  persist();
  emit();
}

export function isItemUnsynced(kind: UnsyncedItemKind, id: string): boolean {
  ensureHydrated();
  return ids.has(keyOf(kind, id));
}

export function getUnsyncedIdsSnapshot(): string[] {
  ensureHydrated();
  return Array.from(ids);
}

export function subscribeUnsyncedIds(listener: () => void): () => void {
  ensureHydrated();
  listeners.add(listener);
  return () => listeners.delete(listener);
}
