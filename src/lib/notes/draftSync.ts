/**
 * Background sender for encrypted note drafts (v16 N1).
 * Drafts are sent on app start, on reconnect (connectivity state) and when the app becomes visible.
 * A draft is only deleted after the server confirms the new copy is saved.
 */
import { toast } from "sonner";
import { decideDraft, type DraftPageStatus } from "./draftDecision";
import {
  clearDraftUnlocked,
  listDrafts,
  loadDraft,
  withDraftLock,
  type NoteDraft,
} from "./drafts";
import {
  createPage,
  decryptMetaFields,
  deletePagesPermanently,
  getPageFresh,
  listPages,
  loadBodyFromServer,
  NoteConflictError,
  saveBody,
  touchPage,
} from "./data";
import { plainTextOf } from "./excerpt";
import { orderBetween } from "./tree";
import { conflictCopyTitle } from "./offlineNotes";
import { getConnectivityState } from "@/lib/offline/connectivity";
import { waitForFirestorePendingWrites } from "@/lib/firestore/offlineWrite";

export { decideDraft } from "./draftDecision";

export const DRAFT_NOTE_CREATED_EVENT = "study-lamp:draft-note-created";

export interface DraftSyncResult {
  synced: number;
  copied: number;
  kept: number;
  deferred: boolean;
}

const EMPTY_RESULT: DraftSyncResult = { synced: 0, copied: 0, kept: 0, deferred: false };
const runningByUid = new Map<string, Promise<DraftSyncResult>>();
const retryTimers = new Map<string, number>();

function scheduleRetry(uid: string, delayMs = 5_000): void {
  if (typeof window === "undefined" || retryTimers.has(uid)) return;
  const timer = window.setTimeout(() => {
    retryTimers.delete(uid);
    if (getConnectivityState() === "online") void syncPendingDrafts(uid);
  }, delayMs);
  retryTimers.set(uid, timer);
}

function notifyNotesChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(DRAFT_NOTE_CREATED_EVENT));
}

async function createNoteFromDraft(
  uid: string,
  title: string,
  content: unknown,
  store: "inline" | "drive",
): Promise<string> {
  const pages = await listPages(uid).catch(() => []);
  const topLevel = pages.filter((page) => page.parentId === null && page.status !== "trashed");
  const lastOrder = topLevel.reduce<number | null>(
    (max, page) => (max === null || page.order > max ? page.order : max),
    null,
  );
  const order = orderBetween(lastOrder, null);
  const excerpt = plainTextOf(content);
  const page = await createPage(uid, null, order, 1, title, [], excerpt);
  try {
    const saved = await saveBody(uid, page.id, content, {
      expectedRev: 0,
      store,
      queueOffline: false,
      strictRev: true,
    });
    await touchPage(uid, page.id, {
      excerpt,
      bodyRef: {
        kind: saved.store,
        key: page.id,
        bytes: saved.storedBytes,
        version: String(saved.rev),
      },
    }).catch(() => {});
    return page.id;
  } catch (error) {
    await deletePagesPermanently(uid, [page.id]).catch(() => {});
    throw error;
  }
}

async function saveDraftToServer(
  uid: string,
  pageId: string,
  draft: NoteDraft,
  expectedRev: number,
  store: "inline" | "drive",
): Promise<boolean> {
  const saved = await saveBody(uid, pageId, draft.json, {
    expectedRev,
    store,
    queueOffline: true,
    writeWaitMs: 5_000,
    strictRev: true,
  });
  if (!saved.confirmed) {
    // Keep the draft until the server acknowledges the write; the queued write will
    // settle and the next sync will see identical server content and discard the draft.
    scheduleRetry(uid);
    return false;
  }
  await touchPage(uid, pageId, {
    excerpt: plainTextOf(draft.json),
    bodyRef: {
      kind: saved.store,
      key: pageId,
      bytes: saved.storedBytes,
      version: String(saved.rev),
    },
  }).catch(() => {});
  await clearDraftUnlocked(uid, pageId);
  notifyNotesChanged();
  return true;
}

async function createOfflineCopy(
  uid: string,
  sourcePageId: string,
  draft: NoteDraft,
  title: string,
  store: "inline" | "drive",
): Promise<boolean> {
  const copyTitle = conflictCopyTitle(title);
  await createNoteFromDraft(uid, copyTitle, draft.json, store);
  await clearDraftUnlocked(uid, sourcePageId);
  notifyNotesChanged();
  toast.success(`Saved your offline edits as “${copyTitle}”`, {
    id: `draft-copy-${sourcePageId}`,
  });
  return true;
}

async function restoreDraftAsNew(
  uid: string,
  sourcePageId: string,
  title: string,
  store: "inline" | "drive",
): Promise<void> {
  try {
    await withDraftLock(uid, sourcePageId, async () => {
      const draft = await loadDraft(uid, sourcePageId);
      if (!draft) return;
      await createNoteFromDraft(uid, `${title} (recovered)`, draft.json, store);
      await clearDraftUnlocked(uid, sourcePageId);
    });
    notifyNotesChanged();
    toast.success("Restored the offline edits as a new note");
  } catch (error) {
    console.error("Could not restore the offline note draft", error);
    toast.error("Couldn't restore the offline note. It is still kept on this device.");
    scheduleRetry(uid);
  }
}

function offerRestore(
  uid: string,
  pageId: string,
  title: string,
  store: "inline" | "drive",
): void {
  toast("Offline edits were kept", {
    id: `draft-keep-${pageId}`,
    description: `“${title}” is in Trash or was deleted. Restore your edits as a new note?`,
    duration: Infinity,
    action: {
      label: "Restore as new note",
      onClick: () => {
        void restoreDraftAsNew(uid, pageId, title, store);
      },
    },
  });
}

async function syncOneDraft(uid: string, pageId: string): Promise<"synced" | "copied" | "kept" | "none"> {
  return withDraftLock(uid, pageId, async () => {
    const draft = await loadDraft(uid, pageId);
    if (!draft) return "none";

    const fresh = await getPageFresh(uid, pageId);
    if (fresh.status === "error") {
      scheduleRetry(uid);
      return "none";
    }

    const page = fresh.status === "ok" ? fresh.page : null;
    const pageStatus: DraftPageStatus =
      !page
        ? "gone"
        : page.status === "trashed"
          ? "trashed"
          : page.status === "archived"
            ? "archived"
            : "active";

    let title = "Untitled";
    if (page) {
      try {
        title = (await decryptMetaFields(uid, pageId, page)).title.trim() || "Untitled";
      } catch {
        title = "Untitled";
      }
    }

    const restoreStore: "inline" | "drive" = page?.bodyRef?.kind === "drive" ? "drive" : "inline";
    if (pageStatus === "trashed" || pageStatus === "gone") {
      offerRestore(uid, pageId, title, restoreStore);
      return "kept";
    }

    const serverBody = await loadBodyFromServer(uid, pageId);
    if (serverBody.status === "drive-unreachable") {
      scheduleRetry(uid);
      return "none";
    }
    if (serverBody.status === "error") {
      scheduleRetry(uid);
      return "none";
    }

    const same = JSON.stringify(serverBody.content) === JSON.stringify(draft.json);
    const decision = decideDraft(draft.baseRev, serverBody.rev, same, pageStatus);

    if (decision === "discard") {
      await clearDraftUnlocked(uid, pageId);
      return "none";
    }
    if (decision === "keep") {
      offerRestore(uid, pageId, title, serverBody.store);
      return "kept";
    }
    if (decision === "save") {
      try {
        const saved = await saveDraftToServer(uid, pageId, draft, serverBody.rev, serverBody.store);
        return saved ? "synced" : "none";
      } catch (error) {
        if (error instanceof NoteConflictError) {
          // Server changed between the read and the write: keep both copies.
          try {
            await createOfflineCopy(uid, pageId, draft, title, serverBody.store);
            return "copied";
          } catch (copyError) {
            console.error("Could not save the offline copy", copyError);
            scheduleRetry(uid);
            return "none";
          }
        }
        console.error("Could not sync the offline note draft", error);
        scheduleRetry(uid);
        return "none";
      }
    }

    try {
      await createOfflineCopy(uid, pageId, draft, title, serverBody.store);
      return "copied";
    } catch (error) {
      console.error("Could not save the offline copy", error);
      scheduleRetry(uid);
      return "none";
    }
  });
}

async function runSync(uid: string): Promise<DraftSyncResult> {
  if (getConnectivityState() !== "online") return { ...EMPTY_RESULT, deferred: true };
  const drafts = await listDrafts(uid);
  if (drafts.length === 0) return EMPTY_RESULT;

  // Let any Firestore-queued writes land before deciding about drafts for the same pages.
  const settled = await waitForFirestorePendingWrites(3_000).catch(() => false);
  if (!settled) {
    scheduleRetry(uid);
    return { ...EMPTY_RESULT, deferred: true };
  }

  const result: DraftSyncResult = { ...EMPTY_RESULT };
  for (const draft of drafts) {
    if (getConnectivityState() !== "online") {
      result.deferred = true;
      break;
    }
    try {
      const outcome = await syncOneDraft(uid, draft.pageId);
      if (outcome === "synced") result.synced += 1;
      else if (outcome === "copied") result.copied += 1;
      else if (outcome === "kept") result.kept += 1;
    } catch (error) {
      console.error("Could not sync a note draft", error);
      scheduleRetry(uid);
    }
  }
  return result;
}

/** Sends every unsent draft for this user, one page lock at a time. */
export function syncPendingDrafts(uid: string): Promise<DraftSyncResult> {
  if (typeof window === "undefined" || !uid) return Promise.resolve(EMPTY_RESULT);
  const existing = runningByUid.get(uid);
  if (existing) return existing;
  const run = runSync(uid)
    .catch((error: unknown) => {
      console.error("Draft sync failed", error);
      scheduleRetry(uid);
      return { ...EMPTY_RESULT, deferred: true };
    })
    .finally(() => {
      runningByUid.delete(uid);
    });
  runningByUid.set(uid, run);
  return run;
}
