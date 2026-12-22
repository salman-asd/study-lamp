"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/confirm-provider";
import { useConnectivity } from "@/hooks/useConnectivity";
import { usePendingWrites } from "@/hooks/usePendingWrites";
import { useAuth } from "@/components/auth/AuthProvider";
import { derivePendingState, waitForFirestorePendingWrites } from "@/lib/firestore/offlineWrite";
import {
  flushOutbox,
  listFailed,
  listOutbox,
  removeFailed,
  removeOutbox,
  retryFailed,
  type FailedEntry,
  type OutboxEntry,
} from "@/lib/offline/outbox";
import { clearDraftByKey, isNoteOpenInTab, listDrafts } from "@/lib/notes/drafts";
import { decryptMetaFields, getPage } from "@/lib/notes/data";
import { syncPendingDrafts } from "@/lib/notes/draftSync";
import { flushLocalBlobs } from "@/lib/blobClientBrowser";
import { clearAllUnsyncedIds, getUnsyncedIdsSnapshot } from "@/lib/offline/syncIds";

interface DraftInspectorItem {
  draftKey: string;
  pageId: string;
  title: string;
  pageStatus: "active" | "archived" | "trashed" | "gone";
  stashed: boolean;
  openInTab: boolean;
  savedAt: number;
}

function describeDraftReason(item: DraftInspectorItem): string {
  if (item.pageStatus === "trashed") {
    return "Note is in Trash — open Trash to restore or discard these offline edits.";
  }
  if (item.pageStatus === "gone") {
    return "Original note was deleted — kept on this device until restored or discarded.";
  }
  if (item.openInTab) {
    return "Waiting while this note is open in the editor.";
  }
  if (item.stashed) {
    return "Conflicting offline copy queued to save as a separate note.";
  }
  return "Saved on this device, waiting to upload.";
}

export function SyncStatusChip() {
  const { state, isOffline, probe } = useConnectivity();
  const { firestorePending, firestoreBooleanPending, outboxPending, draftPending, failedCount } = usePendingWrites();
  const { user } = useAuth();
  const confirm = useConfirm();
  const [open, setOpen] = React.useState(false);
  const [failedItems, setFailedItems] = React.useState<FailedEntry[]>([]);
  const [outboxItems, setOutboxItems] = React.useState<OutboxEntry[]>([]);
  const [draftItems, setDraftItems] = React.useState<DraftInspectorItem[]>([]);
  const [unsyncedIds, setUnsyncedIds] = React.useState<string[]>([]);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [syncingAll, setSyncingAll] = React.useState(false);

  const uid = user?.uid ?? null;

  const fetchDetails = React.useCallback(async () => {
    const [failed, outbox, drafts] = await Promise.all([
      listFailed(),
      listOutbox(),
      uid ? listDrafts(uid) : Promise.resolve([]),
    ]);

    const enrichedDrafts = await Promise.all(
      drafts.map(async (draft): Promise<DraftInspectorItem> => {
        let title = "Untitled";
        let pageStatus: DraftInspectorItem["pageStatus"] = "gone";
        if (uid) {
          const page = await getPage(uid, draft.pageId).catch(() => null);
          if (page) {
            pageStatus =
              page.status === "trashed"
                ? "trashed"
                : page.status === "archived"
                  ? "archived"
                  : "active";
            try {
              title = (await decryptMetaFields(uid, draft.pageId, page)).title.trim() || "Untitled";
            } catch {
              title = "Untitled";
            }
          }
        }
        return {
          draftKey: draft.draftKey,
          pageId: draft.pageId,
          title,
          pageStatus,
          stashed: draft.stashed,
          openInTab: uid ? isNoteOpenInTab(uid, draft.pageId) : false,
          savedAt: draft.savedAt,
        };
      }),
    );

    return {
      failed,
      outbox,
      drafts: enrichedDrafts,
      unsyncedIds: getUnsyncedIdsSnapshot(),
    };
  }, [uid]);

  const loadDetails = React.useCallback(async () => {
    const details = await fetchDetails();
    setFailedItems(details.failed);
    setOutboxItems(details.outbox);
    setDraftItems(details.drafts);
    setUnsyncedIds(details.unsyncedIds);
  }, [fetchDetails]);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchDetails().then((details) => {
      if (!active) return;
      setFailedItems(details.failed);
      setOutboxItems(details.outbox);
      setDraftItems(details.drafts);
      setUnsyncedIds(details.unsyncedIds);
    });
    return () => {
      active = false;
    };
  }, [open, failedCount, outboxPending, draftPending, firestorePending, firestoreBooleanPending, fetchDetails]);

  const display = derivePendingState(
    {
      firestoreCount: firestorePending,
      firestoreBooleanPending,
      outboxCount: outboxPending,
      draftCount: draftPending,
      failedCount,
    },
    state,
  );

  // Hide cleanly when completely online, synced, and no errors (OD9), unless dialog is open.
  if (display.mode === "idle" && !open) {
    return null;
  }

  const getToken = async () => (user ? user.getIdToken() : null);

  const syncAllNow = async () => {
    setSyncingAll(true);
    try {
      await probe(true);
      await Promise.allSettled([
        flushLocalBlobs(),
        flushOutbox({ getToken, currentUid: uid ?? undefined, force: true }),
        uid ? syncPendingDrafts(uid) : Promise.resolve(),
        waitForFirestorePendingWrites(3_000),
      ]);
      await loadDetails();
    } finally {
      setSyncingAll(false);
    }
  };

  let tone = "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
  let icon: React.ReactNode = <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden />;

  if (display.mode === "failed") {
    tone = "border-destructive/40 bg-destructive/10 text-destructive";
    icon = <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />;
  } else if (display.mode === "syncing") {
    tone = "border-border bg-secondary text-foreground";
    icon = <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />;
  } else if (display.mode === "idle") {
    tone = "border-border bg-secondary text-foreground";
    icon = <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />;
  }

  const pillLabel = display.mode === "idle" ? "Synced" : display.label;
  const hasAnythingPending =
    failedItems.length > 0 ||
    outboxItems.length > 0 ||
    draftItems.length > 0 ||
    firestorePending > 0 ||
    firestoreBooleanPending;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isOffline) void probe(true);
          setOpen(true);
        }}
        title={pillLabel}
        aria-label={pillLabel}
        className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs font-medium transition-colors sm:px-2.5 ${tone}`}
      >
        {icon}
        <span className="hidden sm:inline">{pillLabel}</span>
        {display.mode !== "idle" && display.mode !== "failed" && display.count !== null && display.count > 0 && (
          <span className="inline sm:hidden">{display.count}</span>
        )}
        {display.mode === "failed" && <span className="inline sm:hidden">{display.count}</span>}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {display.mode === "failed"
                ? "Sync issues"
                : display.mode === "offline"
                  ? "Offline changes"
                  : display.mode === "idle"
                    ? "All changes synced"
                    : "Syncing changes"}
            </DialogTitle>
            <DialogDescription>
              {display.mode === "failed"
                ? "These changes could not be saved. You can retry them or discard them."
                : display.mode === "idle"
                  ? "All local changes have reached your account."
                  : "Items saved on this device waiting to sync to your account."}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-80 space-y-4 overflow-y-auto pr-1">
            {hasAnythingPending && (
              <div className="flex items-center justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={syncingAll}
                  onClick={() => void syncAllNow()}
                >
                  {syncingAll ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  {isOffline ? "Check connection & sync" : "Sync now"}
                </Button>
              </div>
            )}

            {failedItems.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-destructive">Failed ({failedItems.length})</p>
                <ul className="space-y-2">
                  {failedItems.map((item) => (
                    <li key={item.id} className="rounded-md border border-border p-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{item.label}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{item.message}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {item.entry && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busyId === item.id}
                              onClick={async () => {
                                setBusyId(item.id);
                                try {
                                  await retryFailed(item.id, getToken);
                                  await loadDetails();
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                            >
                              <RefreshCw className="mr-1 h-3 w-3" /> Retry
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Discard failed change"
                            disabled={busyId === item.id}
                            onClick={async () => {
                              const ok = await confirm({
                                title: "Discard this unsynced change?",
                                description: `This will permanently remove "${item.label}" from your device queue.`,
                                confirmLabel: "Discard",
                                tone: "danger",
                              });
                              if (!ok) return;
                              setBusyId(item.id);
                              try {
                                await removeFailed(item.id);
                                await loadDetails();
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {draftItems.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Note drafts ({draftItems.length})</p>
                <ul className="space-y-2">
                  {draftItems.map((item) => (
                    <li key={item.draftKey} className="rounded-md border border-border p-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate font-medium">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate">{item.title}</span>
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{describeDraftReason(item)}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {(item.pageStatus === "active" || item.pageStatus === "archived") && (
                            <Button type="button" variant="outline" size="sm" asChild>
                              <Link href={`/notes/${encodeURIComponent(item.pageId)}`} onClick={() => setOpen(false)}>
                                <ExternalLink className="mr-1 h-3 w-3" /> Open
                              </Link>
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Discard note draft"
                            disabled={busyId === item.draftKey}
                            onClick={async () => {
                              const ok = await confirm({
                                title: "Discard local note draft?",
                                description: `This permanently deletes the unsent local edits for "${item.title}" on this device.`,
                                confirmLabel: "Discard",
                                tone: "danger",
                              });
                              if (!ok || !uid) return;
                              setBusyId(item.draftKey);
                              try {
                                await clearDraftByKey(uid, item.pageId, item.draftKey);
                                await loadDetails();
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {outboxItems.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Queued updates ({outboxItems.length})</p>
                <ul className="space-y-2">
                  {outboxItems.map((entry) => {
                    const wrongAccount = Boolean(uid && entry.uid !== uid);
                    return (
                      <li key={entry.id} className="rounded-md border border-border p-3 text-sm">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-medium">
                              {entry.label ?? `${entry.method} ${entry.path}`}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {wrongAccount
                                ? "Queued under a different signed-in account."
                                : entry.attempts > 0
                                  ? `Attempt ${entry.attempts} failed — waiting to retry.`
                                  : "Waiting to send."}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {!wrongAccount && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busyId === entry.id}
                                onClick={async () => {
                                  setBusyId(entry.id);
                                  try {
                                    await flushOutbox({ getToken, currentUid: uid ?? undefined, force: true });
                                    await loadDetails();
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                              >
                                <RefreshCw className="mr-1 h-3 w-3" /> Retry
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label="Discard queued update"
                              disabled={busyId === entry.id}
                              onClick={async () => {
                                const label = entry.label ?? `${entry.method} ${entry.path}`;
                                const ok = await confirm({
                                  title: "Discard this queued update?",
                                  description: `This permanently removes "${label}" from the device queue.`,
                                  confirmLabel: "Discard",
                                  tone: "danger",
                                });
                                if (!ok) return;
                                setBusyId(entry.id);
                                try {
                                  await removeOutbox(entry.id);
                                  await loadDetails();
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {(firestorePending > 0 || firestoreBooleanPending) && (
              <div className="rounded-md border border-border p-3 text-sm">
                <p className="font-medium">Cloud database sync</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {firestorePending > 0
                    ? `${firestorePending} write${firestorePending === 1 ? "" : "s"} waiting for Firestore server confirmation.`
                    : "Firestore has local writes waiting for server confirmation."}
                </p>
                {unsyncedIds.length > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Items marked on device: {unsyncedIds.length}
                  </p>
                )}
              </div>
            )}

            {!hasAnythingPending && (
              <div className="space-y-3 py-4 text-center text-sm text-muted-foreground">
                <p>No pending or failed changes.</p>
                {unsyncedIds.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      clearAllUnsyncedIds(true);
                      void loadDetails();
                    }}
                  >
                    Clear stale device badges ({unsyncedIds.length})
                  </Button>
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
