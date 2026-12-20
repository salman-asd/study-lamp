import { listPages, loadBody } from "@/lib/notes/data";
import { listOfflineBodyIds, setMakeAllNotesOfflineEnabled } from "@/lib/notes/drafts";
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

/**
 * Background idle job to cache all active notes on this device (P5).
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
  const cachedSet = new Set(await listOfflineBodyIds(uid));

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
    if (cachedSet.has(page.id)) continue;

    try {
      const est = await getStorageEstimate();
      if (est.quota > 0 && est.usage / est.quota > 0.92) {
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
