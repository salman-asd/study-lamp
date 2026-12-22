import {
  getPinnedNoteIds,
  isMakeAllNotesOfflineEnabled,
  listOfflineBodyIds,
  listOfflineBodyRevs,
  setMakeAllNotesOfflineEnabled,
} from "@/lib/notes/drafts";
import { listPages, loadBody, refreshOfflineBody } from "@/lib/notes/data";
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
      if (isMakeAllNotesOfflineEnabled(uid)) {
        await runMakeAllNotesOffline(uid, () => {});
        return;
      }
      const pinned = pinnedNoteIds(uid);
      if (pinned.length === 0) return;
      const cached = new Set(await listOfflineBodyIds(uid));
      const cachedRevs = await listOfflineBodyRevs(uid);
      for (const pageId of pinned) {
        if (getConnectivityState() !== "online") break;
        if (await storageNearlyFull()) break;
        try {
          if (cached.has(pageId)) {
            await refreshOfflineBody(uid, pageId, cachedRevs[pageId] ?? 0);
          } else {
            await loadBody(uid, pageId);
          }
        } catch {
          // Skip individual errors; try again on next online/visibility change.
        }
        await yieldIdle();
      }
    } finally {
      backgroundRun = null;
    }
  })();
  return backgroundRun;
}
