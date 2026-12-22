import {
  getPinnedNoteIds,
  isMakeAllNotesOfflineEnabled,
  listOfflineBodyRevs,
  setMakeAllNotesOfflineEnabled,
} from "@/lib/notes/drafts";
import { listPages, listPagesLocalFirst, loadBody, refreshOfflineBody } from "@/lib/notes/data";
import { getConnectivityState } from "@/lib/offline/connectivity";
import { getStorageEstimate } from "@/lib/offline/pins";

export interface MakeAllNotesProgress {
  running: boolean;
  total: number;
  ready: number;
  cancelled: boolean;
  error: string | null;
}

function yieldIdle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve();
      return;
    }
    const win = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
    if (win.requestIdleCallback) {
      win.requestIdleCallback(() => resolve(), { timeout: 500 });
    } else {
      window.setTimeout(resolve, 40);
    }
  });
}

function isQuotaError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === "QuotaExceededError") return true;
  return err instanceof Error && /quota/i.test(err.message);
}

async function storageNearlyFull(): Promise<boolean> {
  const est = await getStorageEstimate();
  return est.quota > 0 && est.usage / est.quota > 0.92;
}

const REFRESH_EVERY_MS = 15 * 60_000;
/** Allows for clock differences between devices and the 2 minute gap between page touches. */
const CHANGED_MARGIN_MS = 10 * 60_000;
const refreshedKey = (uid: string) => `sl.notesRefreshedAt.${uid}`;

function lastRefreshAt(uid: string): number {
  try {
    return Number(window.localStorage.getItem(refreshedKey(uid))) || 0;
  } catch {
    return 0;
  }
}

function setLastRefreshAt(uid: string, at: number): void {
  try {
    window.localStorage.setItem(refreshedKey(uid), String(at));
  } catch {
    // Storage can be blocked: the next run checks every note again.
  }
}

/** Whether a cached note may have changed since `since` (keeps free-tier reads low). */
export function changedSince(updatedAt: { toMillis?: () => number } | undefined, since: number): boolean {
  if (!since || typeof updatedAt?.toMillis !== "function") return true;
  return updatedAt.toMillis() > since - CHANGED_MARGIN_MS;
}

/** Pages that are pinned on this device (including subpages pinned via their parent). */
function pinnedNoteIds(uid: string): string[] {
  return Array.from(getPinnedNoteIds(uid));
}

/**
 * Background idle job to cache or refresh all active notes on this device (P5, v16 N5).
 * Notes already cached are refreshed when the server revision changed, so a note
 * edited on another device does not stay old offline until opened.
 * Cancellable via AbortSignal and stops cleanly on storage quota/cap or offline.
 */
export async function runMakeAllNotesOffline(
  uid: string,
  onProgress: (progress: MakeAllNotesProgress) => void,
  signal?: AbortSignal,
  /** Background runs: false skips refreshing; a time limits it to notes changed since then. */
  refresh: false | { since: number } = { since: 0 },
): Promise<MakeAllNotesProgress> {
  setMakeAllNotesOfflineEnabled(uid, true);

  const allPages = await listPages(uid);
  const activePages = allPages.filter((p) => p.status === "active");
  const total = activePages.length;
  const cachedRevs = await listOfflineBodyRevs(uid);
  const cachedSet = new Set(Object.keys(cachedRevs));

  let ready = activePages.filter((p) => cachedSet.has(p.id)).length;
  const report = (running: boolean, cancelled = false, error: string | null = null): MakeAllNotesProgress => {
    const next = { running, total, ready, cancelled, error };
    onProgress(next);
    return next;
  };

  report(true);

  for (const page of activePages) {
    if (signal?.aborted) {
      return report(false, true, null);
    }
    if (getConnectivityState() !== "online") {
      return report(false, false, "Connection lost while caching notes.");
    }

    if (cachedSet.has(page.id)) {
      if (!refresh || !changedSince(page.updatedAt, refresh.since)) continue;
      // Refresh changed notes in the background instead of skipping them.
      try {
        await refreshOfflineBody(uid, page.id, cachedRevs[page.id] ?? 0);
      } catch {
        // Skip individual refresh errors.
      }
      await yieldIdle();
      continue;
    }

    try {
      if (await storageNearlyFull()) {
        return report(false, false, "Browser storage limit reached.");
      }

      await loadBody(uid, page.id);
      cachedSet.add(page.id);
      ready++;
      report(true);
    } catch (err: unknown) {
      if (isQuotaError(err)) {
        return report(false, false, "Storage quota exceeded.");
      }
      // Skip individual note read errors so one broken Drive note doesn't abort the rest.
    }

    await yieldIdle();
  }

  return report(false, false, null);
}

let backgroundRun: Promise<void> | null = null;

/**
 * Runs when the app is online: downloads pinned notes that are not on this device
 * yet, and keeps "Make all notes available" fresh if it was turned on.
 */
export async function runOfflineNotesBackgroundSync(uid: string): Promise<void> {
  if (getConnectivityState() !== "online") return;
  if (backgroundRun) return backgroundRun;
  backgroundRun = (async () => {
    try {
      const startedAt = Date.now();
      const last = lastRefreshAt(uid);
      const refresh = startedAt - last >= REFRESH_EVERY_MS ? { since: last } : false;
      const makeAll = isMakeAllNotesOfflineEnabled(uid);
      const pinned = pinnedNoteIds(uid);
      if (!makeAll && pinned.length === 0) return;
      const list = await listPagesLocalFirst(uid);
      // Wait for the server list, or a change made elsewhere would be skipped for good.
      await list.refreshPromise?.catch(() => {});
      if (makeAll) {
        await runMakeAllNotesOffline(uid, () => {}, undefined, refresh);
      } else {
        const pages = new Map((await listPages(uid)).map((page) => [page.id, page]));
        const cachedRevs = await listOfflineBodyRevs(uid);
        for (const pageId of pinned) {
          if (getConnectivityState() !== "online") break;
          if (await storageNearlyFull()) break;
          try {
            if (!(pageId in cachedRevs)) {
              await loadBody(uid, pageId);
            } else if (refresh && changedSince(pages.get(pageId)?.updatedAt, refresh.since)) {
              await refreshOfflineBody(uid, pageId, cachedRevs[pageId] ?? 0);
            }
          } catch {
            // Skip individual errors; try again on next online/visibility change.
          }
          await yieldIdle();
        }
      }
      if (refresh && getConnectivityState() === "online") setLastRefreshAt(uid, startedAt);
    } finally {
      backgroundRun = null;
    }
  })();
  return backgroundRun;
}
