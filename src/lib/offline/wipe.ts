/**
 * Privacy: sign-out wipe & shared-device mode (Step O9 / B14 / OD10).
 */

import { clearLocalBlobs, countDirtyBlobs, flushLocalBlobs } from "@/lib/blobClientBrowser";
import { clearNoteKey } from "@/lib/notes/keyCache";
import { countDrafts, deleteNoteDraftsDb } from "@/lib/notes/drafts";
import {
  getPendingWriteCount,
  hasFirestorePendingWritesNow,
  waitForFirestorePendingWrites,
} from "@/lib/firestore/offlineWrite";
import { clearAllPins } from "@/lib/offline/pins";
import { clearOutbox, deleteOutboxDb, flushOutbox, listOutbox, SHARED_DEVICE_KEY } from "@/lib/offline/outbox";
import { clearCachedUserProfile, getLastSignedInUid, setLastSignedInUid } from "@/lib/offline/profileCache";
import { clearAllUnsyncedIds } from "@/lib/offline/syncIds";
import { clearWarmMetadata } from "@/lib/offline/warmRoutes";
import { auth, db } from "@/lib/firebase";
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

export interface PendingBreakdown {
  firestorePendingCount: number;
  firestoreBooleanPending: boolean;
  outboxCount: number;
  dirtyBlobCount: number;
  noteDraftCount: number;
}

export type WipeGuardDecision =
  | { action: "proceed" }
  | { action: "wait_then_recheck" }
  | { action: "confirm"; totalCount: number; hasUnknownFirestoreCount: boolean; message: string };

export function evaluateWipeGuard(
  breakdown: PendingBreakdown,
  options: { isOnline: boolean; waitedAlready: boolean; actionLabel?: "sign_out" | "clear_data" },
): WipeGuardDecision {
  const totalKnown =
    Math.max(0, breakdown.firestorePendingCount) +
    Math.max(0, breakdown.outboxCount) +
    Math.max(0, breakdown.dirtyBlobCount) +
    Math.max(0, breakdown.noteDraftCount);
  const hasAny = totalKnown > 0 || Boolean(breakdown.firestoreBooleanPending);

  if (!hasAny) {
    return { action: "proceed" };
  }

  if (options.isOnline && !options.waitedAlready) {
    return { action: "wait_then_recheck" };
  }

  const count = totalKnown > 0 ? totalKnown : 1;
  const hasUnknownFirestoreCount =
    Boolean(breakdown.firestoreBooleanPending) && breakdown.firestorePendingCount === 0;
  const subject =
    hasUnknownFirestoreCount && totalKnown === 0
      ? "Unsynced changes"
      : `${count} change${count === 1 ? "" : "s"}`;
  const verb =
    hasUnknownFirestoreCount && totalKnown === 0 ? "have" : count === 1 ? "has" : "have";
  const tail =
    options.actionLabel === "clear_data"
      ? "Clearing offline data now will permanently lose them."
      : "Signing out now will permanently lose them on this device.";

  return {
    action: "confirm",
    totalCount: count,
    hasUnknownFirestoreCount,
    message: `${subject} ${verb} not reached your account. ${tail}`,
  };
}

export async function collectPendingBreakdown(uid: string | undefined): Promise<PendingBreakdown> {
  const [firestoreBooleanPending, outboxEntries, dirtyBlobCount, noteDraftCount] = await Promise.all([
    hasFirestorePendingWritesNow().catch(() => false),
    listOutbox().catch(() => []),
    countDirtyBlobs().catch(() => 0),
    uid ? countDrafts(uid).catch(() => 0) : Promise.resolve(0),
  ]);
  return {
    firestorePendingCount: getPendingWriteCount(),
    firestoreBooleanPending,
    outboxCount: outboxEntries.length,
    dirtyBlobCount,
    noteDraftCount,
  };
}

export async function waitForPendingBeforeWipe(uid: string | undefined, maxWaitMs = 10_000): Promise<void> {
  const tasks: Array<Promise<unknown>> = [
    waitForFirestorePendingWrites(maxWaitMs),
    flushLocalBlobs().catch(() => {}),
    flushOutbox({
      getToken: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null),
      currentUid: uid,
      force: true,
    }).catch(() => {}),
  ];
  let timer: number | undefined;
  try {
    await Promise.race([
      Promise.allSettled(tasks),
      new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, maxWaitMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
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
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      // Never await navigator.serviceWorker.ready here: when no service worker is
      // registered (such as in next dev), .ready stays pending forever.
      const reg = await navigator.serviceWorker.getRegistration();
      const worker = reg?.active;
      if (worker) {
        await new Promise<void>((resolve) => {
          const ch = new MessageChannel();
          const timer = window.setTimeout(resolve, 3_000);
          ch.port1.onmessage = () => {
            window.clearTimeout(timer);
            resolve();
          };
          worker.postMessage({ type: "CLEAR" }, [ch.port2]);
        });
        return;
      }
    } catch {
      // Fall through to direct Cache Storage cleanup.
    }
  }
  if (typeof caches !== "undefined") {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("sl-") && (k.endsWith("-shell") || k.endsWith("-rsc") || k === "sl-img"))
          .map((k) => caches.delete(k)),
      );
    } catch {
      // Ignore Cache Storage errors.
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
        clearAllUnsyncedIds();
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
