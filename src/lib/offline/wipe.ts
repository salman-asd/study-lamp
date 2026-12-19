/**
 * Privacy: sign-out wipe & shared-device mode (Step O9 / B14 / OD10).
 */

import { clearLocalBlobs } from "@/lib/blobClientBrowser";
import { clearNoteKey } from "@/lib/notes/keyCache";
import { deleteNoteDraftsDb } from "@/lib/notes/drafts";
import { clearAllPins } from "@/lib/offline/pins";
import { clearOutbox, deleteOutboxDb, SHARED_DEVICE_KEY } from "@/lib/offline/outbox";
import { clearCachedUserProfile, getLastSignedInUid, setLastSignedInUid } from "@/lib/offline/profileCache";
import { clearWarmMetadata } from "@/lib/offline/warmRoutes";
import { db } from "@/lib/firebase";
import { clearIndexedDbPersistence, terminate } from "firebase/firestore";

export const KEEP_OFFLINE_AFTER_SIGNOUT_KEY = "sl.keepOfflineAfterSignout";
export { SHARED_DEVICE_KEY };

export function shouldKeepOfflineAfterSignout(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(KEEP_OFFLINE_AFTER_SIGNOUT_KEY) === "1";
  } catch {
    return false;
  }
}

export function setKeepOfflineAfterSignout(value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEEP_OFFLINE_AFTER_SIGNOUT_KEY, value ? "1" : "0");
  } catch {
    // Ignore storage errors.
  }
}

export function setSharedDeviceMode(value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SHARED_DEVICE_KEY, value ? "1" : "0");
  } catch {
    // Ignore storage errors.
  }
}

export function shouldWipeOnAccountSwitch(previousUid: string | null, nextUid: string | null): boolean {
  if (!previousUid || !nextUid) return false;
  return previousUid !== nextUid;
}

export function shouldBlockSignOutForPending(pendingCount: number, forceDiscard = false): boolean {
  return pendingCount > 0 && !forceDiscard;
}

export function buildClearDataConfirmText(pendingCount: number): string {
  const base =
    "This removes cached pages, pinned offline files, encrypted note drafts, and the offline sync queue on this device.";
  if (pendingCount > 0) {
    return `${base} Warning: ${pendingCount} unsent change${pendingCount === 1 ? "" : "s"} will be permanently lost.`;
  }
  return base;
}

export interface WipeSteps {
  clearOutbox: () => Promise<void>;
  clearNoteKey: () => void;
  clearLocalBlobs: () => Promise<void>;
  deleteNoteDrafts: () => Promise<void>;
  deletePins: () => Promise<void>;
  clearServiceWorkerUserCaches: () => Promise<void>;
  clearProfilesAndMeta: () => void;
  clearFirestorePersistence: () => Promise<void>;
}

/**
 * Pure orchestrator that runs each wipe step in exact order inside its own try/catch
 * so a single failure never blocks clearing the remaining stores.
 */
export async function runWipeSequence(
  options: { keepPins?: boolean; keepDrafts?: boolean; clearFirestore?: boolean },
  steps: WipeSteps,
): Promise<string[]> {
  const errors: string[] = [];

  const run = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
    } catch (error: unknown) {
      errors.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  await run("outbox", () => steps.clearOutbox());
  await run("noteKey", () => steps.clearNoteKey());
  await run("blobs", () => steps.clearLocalBlobs());
  if (!options.keepDrafts) {
    await run("drafts", () => steps.deleteNoteDrafts());
  }
  if (!options.keepPins) {
    await run("pins", () => steps.deletePins());
  }
  await run("swCaches", () => steps.clearServiceWorkerUserCaches());
  await run("profiles", () => steps.clearProfilesAndMeta());
  if (options.clearFirestore !== false) {
    await run("firestore", () => steps.clearFirestorePersistence());
  }

  return errors;
}

async function postSwClear(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const worker = reg.active;
    if (!worker) return;
    await new Promise<void>((resolve) => {
      const ch = new MessageChannel();
      const timer = window.setTimeout(resolve, 3_000);
      ch.port1.onmessage = () => {
        window.clearTimeout(timer);
        resolve();
      };
      worker.postMessage({ type: "CLEAR" }, [ch.port2]);
    });
  } catch {
    // Fallback: delete directly from Cache Storage if SW message fails.
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("sl-") && (k.endsWith("-shell") || k.endsWith("-rsc") || k === "sl-img"))
          .map((k) => caches.delete(k)),
      );
    }
  }
}

export async function wipeDeviceData(options?: {
  keepPins?: boolean;
  keepDrafts?: boolean;
  clearFirestore?: boolean;
  reloadAfter?: boolean;
}): Promise<string[]> {
  const errors = await runWipeSequence(
    {
      keepPins: options?.keepPins ?? false,
      keepDrafts: options?.keepDrafts ?? false,
      clearFirestore: options?.clearFirestore ?? true,
    },
    {
      clearOutbox: async () => {
        await clearOutbox();
        await deleteOutboxDb();
      },
      clearNoteKey: () => clearNoteKey(),
      clearLocalBlobs: () => clearLocalBlobs(),
      deleteNoteDrafts: () => deleteNoteDraftsDb(),
      deletePins: () => clearAllPins(),
      clearServiceWorkerUserCaches: () => postSwClear(),
      clearProfilesAndMeta: () => {
        clearCachedUserProfile();
        clearWarmMetadata();
        setLastSignedInUid(null);
      },
      clearFirestorePersistence: async () => {
        await terminate(db);
        await clearIndexedDbPersistence(db);
      },
    },
  );

  if (options?.reloadAfter && typeof window !== "undefined") {
    window.location.reload();
  }
  return errors;
}

export async function wipeIfAccountChanged(nextUid: string): Promise<boolean> {
  const previousUid = getLastSignedInUid();
  if (!shouldWipeOnAccountSwitch(previousUid, nextUid)) {
    setLastSignedInUid(nextUid);
    return false;
  }
  await wipeDeviceData({ keepPins: false, keepDrafts: false, clearFirestore: false });
  setLastSignedInUid(nextUid);
  return true;
}
