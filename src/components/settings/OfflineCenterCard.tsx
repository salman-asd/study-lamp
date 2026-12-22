"use client";

import * as React from "react";
import { AlertTriangle, Check, HardDrive, Loader2, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/components/auth/AuthProvider";
import { useConnectivity } from "@/hooks/useConnectivity";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { usePendingWrites } from "@/hooks/usePendingWrites";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import { useConfirm } from "@/components/ui/confirm-provider";
import { MAX_OFFLINE_CAP_MB, MIN_OFFLINE_CAP_MB } from "@/lib/generalPrefs";
import {
  buildModuleReadinessRows,
  getInitialWarmChecklist,
  getLastWarmAt,
  getWarmChecklist,
  runWarmUp,
  type WarmChecklistItem,
} from "@/lib/offline/warmRoutes";
import {
  getStorageEstimate,
  listPins,
  requestPersistentStorage,
  totalPinnedBytes,
  unpinDocument,
  type PinRecord,
} from "@/lib/offline/pins";
import {
  countOfflineBodies,
  getOfflineNoteStorageBytes,
  isMakeAllNotesOfflineEnabled,
  OFFLINE_NOTES_CHANGED_EVENT,
  removeAllOfflineNoteCopies,
  setMakeAllNotesOfflineEnabled,
} from "@/lib/notes/drafts";
import { listPagesLocalFirst } from "@/lib/notes/data";
import { runMakeAllNotesOffline, type MakeAllNotesProgress } from "@/lib/notes/offlineNotesSync";
import {
  buildClearDataConfirmText,
  collectPendingBreakdown,
  evaluateWipeGuard,
  setKeepOfflineAfterSignout,
  setSharedDeviceMode,
  shouldKeepOfflineAfterSignout,
  waitForPendingBeforeWipe,
  wipeDeviceData,
} from "@/lib/offline/wipe";
import {
  isSharedDeviceMode,
  listFailed,
  removeFailed,
  retryFailed,
  type FailedEntry,
} from "@/lib/offline/outbox";

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function OfflineCenterCard() {
  const { user } = useAuth();
  const { state: connectivityState, isOnline } = useConnectivity();
  const pwa = usePwaInstall();
  const { totalPending, hasPending, failedCount } = usePendingWrites();
  const { prefs, setPref } = useGeneralPrefs();
  const confirm = useConfirm();

  const [swActive, setSwActive] = React.useState(false);
  const [estimate, setEstimate] = React.useState({ usage: 0, quota: 0, persisted: false });
  const [pins, setPins] = React.useState<PinRecord[]>([]);
  const [noteCount, setNoteCount] = React.useState(0);
  const [noteBytes, setNoteBytes] = React.useState(0);
  const [makeAllOn, setMakeAllOn] = React.useState(false);
  const [totalNotes, setTotalNotes] = React.useState<number | null>(null);
  const [failedOpen, setFailedOpen] = React.useState(false);
  const [failedItems, setFailedItems] = React.useState<FailedEntry[]>([]);
  const [failedBusyId, setFailedBusyId] = React.useState<string | null>(null);
  const [checklist, setChecklist] = React.useState<WarmChecklistItem[]>(() => getInitialWarmChecklist());
  const [lastWarmAt, setLastWarmAt] = React.useState<number | null>(null);
  const [warming, setWarming] = React.useState(false);
  const [keepAfterSignout, setKeepAfterSignoutState] = React.useState(false);
  const [sharedMode, setSharedModeState] = React.useState(false);
  const [notesJob, setNotesJob] = React.useState<MakeAllNotesProgress>({
    running: false,
    total: 0,
    ready: 0,
    cancelled: false,
    error: null,
  });
  const notesAbortRef = React.useRef<AbortController | null>(null);

  const uid = user?.uid;
  const refresh = React.useCallback(async () => {
    const [est, pinList, notes, noteBytesUsed, pageRes, nextChecklist] = await Promise.all([
      getStorageEstimate(),
      listPins(uid),
      uid ? countOfflineBodies(uid) : Promise.resolve(0),
      uid ? getOfflineNoteStorageBytes(uid) : Promise.resolve(0),
      uid ? listPagesLocalFirst(uid).catch(() => null) : Promise.resolve(null),
      getWarmChecklist(),
    ]);
    setMakeAllOn(uid ? isMakeAllNotesOfflineEnabled(uid) : false);
    setLastWarmAt(getLastWarmAt());
    setChecklist(nextChecklist);
    setKeepAfterSignoutState(shouldKeepOfflineAfterSignout());
    setSharedModeState(isSharedDeviceMode());
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      setSwActive(Boolean(navigator.serviceWorker.controller));
    }
    setEstimate(est);
    setPins(pinList);
    setNoteCount(notes);
    setNoteBytes(noteBytesUsed);
    setTotalNotes(pageRes ? pageRes.items.filter((p) => p.status !== "trashed").length : null);
  }, [uid]);

  React.useEffect(() => {
    if (!failedOpen) return;
    let active = true;
    void listFailed().then((items) => {
      if (active) setFailedItems(items);
    });
    return () => {
      active = false;
    };
  }, [failedOpen, failedCount]);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh();
    }, 0);
    const onOfflineNotesChanged = () => void refresh();
    window.addEventListener(OFFLINE_NOTES_CHANGED_EVENT, onOfflineNotesChanged);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(OFFLINE_NOTES_CHANGED_EVENT, onOfflineNotesChanged);
    };
  }, [refresh]);

  async function handleWarmUp() {
    if (!isOnline) {
      toast.error("Connect to the internet to prepare pages for offline use.");
      return;
    }
    setWarming(true);
    try {
      const nextChecklist = await runWarmUp({ force: true });
      setChecklist(nextChecklist);
      setLastWarmAt(getLastWarmAt());
      toast.success("Offline pages updated");
      await refresh();
    } catch {
      toast.error("Could not finish preparing offline pages.");
    } finally {
      setWarming(false);
    }
  }

  async function handleMakeAllNotes() {
    if (!uid) return;
    if (!isOnline) {
      toast.error("Connect to the internet to download all notes.");
      return;
    }
    notesAbortRef.current?.abort();
    const abort = new AbortController();
    notesAbortRef.current = abort;
    try {
      const result = await runMakeAllNotesOffline(uid, setNotesJob, abort.signal);
      if (result.error) {
        toast.error(result.error);
      } else if (result.cancelled) {
        toast.info("Note download paused. Changes will continue in the background.");
      } else {
        toast.success(`${result.ready} of ${result.total} notes ready offline`);
      }
      setMakeAllOn(isMakeAllNotesOfflineEnabled(uid));
      await refresh();
    } catch {
      toast.error("Could not finish downloading notes.");
    }
  }

  async function handleToggleMakeAll(checked: boolean) {
    if (!uid) return;
    if (!checked) {
      setMakeAllNotesOfflineEnabled(uid, false);
      setMakeAllOn(false);
      toast.info("Automatic note refresh turned off. Copies already on this device stay.");
      return;
    }
    await handleMakeAllNotes();
  }

  async function handleRemoveOfflineCopies() {
    if (!uid) return;
    const ok = await confirm({
      title: "Remove offline note copies?",
      description:
        "Removes cached note copies and offline pins from this device. Your notes stay in your account, and unsent drafts are kept.",
      confirmLabel: "Remove copies",
      tone: "danger",
    });
    if (!ok) return;
    await removeAllOfflineNoteCopies(uid);
    toast.success("Offline note copies removed");
    await refresh();
  }

  async function handleRequestPersist() {
    const granted = await requestPersistentStorage();
    setEstimate((prev) => ({ ...prev, persisted: granted }));
    if (granted) toast.success("Persistent storage granted.");
    else toast.info("Browser did not grant persistent storage yet.");
  }

  async function handleClearAll() {
    let breakdown = await collectPendingBreakdown(uid);
    let decision = evaluateWipeGuard(breakdown, {
      isOnline,
      waitedAlready: false,
      actionLabel: "clear_data",
    });

    if (decision.action === "wait_then_recheck") {
      await waitForPendingBeforeWipe(uid, 10_000);
      breakdown = await collectPendingBreakdown(uid);
      decision = evaluateWipeGuard(breakdown, {
        isOnline: navigator.onLine,
        waitedAlready: true,
        actionLabel: "clear_data",
      });
    }

    const description =
      decision.action === "confirm"
        ? decision.message
        : buildClearDataConfirmText(totalPending);

    const ok = await confirm({
      title: "Clear offline data on this device?",
      description,
      confirmLabel: "Clear data",
      tone: "danger",
    });
    if (!ok) return;
    await wipeDeviceData({ keepPins: false, keepDrafts: false, clearFirestore: true, reloadAfter: true });
  }

  const pinnedBytes = totalPinnedBytes(pins);
  const moduleRows = React.useMemo(
    () =>
      buildModuleReadinessRows({
        swActive,
        checklist,
        cachedNoteCount: noteCount,
        totalNoteCount: totalNotes,
        pinnedCount: pins.length,
      }),
    [swActive, checklist, noteCount, totalNotes, pins.length],
  );

  return (
    <>
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-semibold">
              <HardDrive className="h-4 w-4" aria-hidden /> Offline
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Manage offline pages, saved files, storage limits, and shared-device privacy on this browser.
            </p>
          </div>
          <Badge variant={isOnline ? "secondary" : "outline"}>
            {connectivityState === "online" ? "Online" : connectivityState === "unreachable" ? "Unreachable" : "Offline"}
          </Badge>
        </div>

        <div className="grid gap-2 rounded-md border border-border p-3 text-xs sm:grid-cols-2">
          <div>
            <span className="text-muted-foreground">Mode: </span>
            <span className="font-medium">{pwa.isStandalone ? "Installed app" : "Browser tab"}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Service worker: </span>
            <span className="font-medium">{swActive ? "Active" : "Not active (dev or first load)"}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Storage used: </span>
            <span className="font-medium">
              {formatMb(estimate.usage)}
              {estimate.quota > 0 ? ` / ${formatMb(estimate.quota)}` : ""}
            </span>
          </div>
          <div>
            <span className="text-muted-foreground">Last prepared: </span>
            <span className="font-medium">
              {lastWarmAt ? new Date(lastWarmAt).toLocaleString() : "Not yet"}
            </span>
          </div>
          <div>
            <span className="text-muted-foreground">Saved notes on device: </span>
            <span className="font-medium">{noteCount}{noteBytes > 0 ? ` (${formatMb(noteBytes)})` : ""}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Pinned files: </span>
            <span className="font-medium">{pins.length} ({formatMb(pinnedBytes)})</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs">
            <span className="font-medium">Persistent storage: </span>
            <span className="text-muted-foreground">{estimate.persisted ? "Granted" : "Not granted"}</span>
          </div>
          {!estimate.persisted && (
            <Button type="button" variant="outline" size="sm" onClick={() => void handleRequestPersist()}>
              Request persistence
            </Button>
          )}
        </div>

        <div className="space-y-2 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium">Get ready for offline</p>
              <p className="text-xs text-muted-foreground">Caches the main app routes and PDF engine on this device.</p>
            </div>
            <Button type="button" size="sm" onClick={() => void handleWarmUp()} disabled={warming || !isOnline}>
              {warming ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
              {warming ? "Preparing…" : "Prepare now"}
            </Button>
          </div>
          {!swActive ? (
            <p className="rounded bg-muted/40 px-2.5 py-2 text-xs text-muted-foreground">
              Not ready: the app is not installed as an offline app in this browser
            </p>
          ) : (
            <div className="grid gap-1.5 pt-1 text-xs sm:grid-cols-2">
              {moduleRows.map((row) => (
                <div
                  key={row.route}
                  className="flex items-center justify-between gap-2 rounded bg-muted/40 px-2.5 py-1.5"
                  title={row.detail}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Check
                        className={`h-3 w-3 shrink-0 ${
                          row.status === "ready"
                            ? "text-emerald-600"
                            : row.status === "partly"
                              ? "text-amber-600"
                              : "text-muted-foreground/40"
                        }`}
                      />
                      <span className="truncate font-medium">{row.label}</span>
                    </div>
                    <p className="truncate pl-4 text-[11px] text-muted-foreground">{row.detail}</p>
                  </div>
                  <Badge
                    variant={row.status === "ready" ? "secondary" : "outline"}
                    className="shrink-0 text-[10px]"
                  >
                    {row.statusLabel}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-xs">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">Sync &amp; queued writes</p>
            <p className="text-muted-foreground">
              {failedCount > 0
                ? `${failedCount} failed · ${totalPending} pending`
                : hasPending
                  ? `${totalPending > 0 ? totalPending : "Some"} change(s) waiting to sync`
                  : "All changes synced"}
            </p>
          </div>
          {failedCount > 0 && (
            <Button type="button" size="sm" variant="outline" onClick={() => setFailedOpen(true)}>
              <AlertTriangle className="mr-1.5 h-3.5 w-3.5 text-destructive" />
              Inspect failed ({failedCount})
            </Button>
          )}
        </div>

        <div className="space-y-2 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium">Make all notes available offline</p>
              <p className="text-xs text-muted-foreground">
                Downloads encrypted note bodies for offline access and refreshes notes changed on other devices while on
                ({notesJob.total > 0 ? `${notesJob.ready} of ${notesJob.total} ready` : `${noteCount} on device`}).
              </p>
              {notesJob.error && <p className="text-xs text-destructive">{notesJob.error}</p>}
            </div>
            <div className="flex items-center gap-2">
              {notesJob.running ? (
                <Button type="button" variant="outline" size="sm" onClick={() => notesAbortRef.current?.abort()}>
                  Pause
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleMakeAllNotes()}
                  disabled={!uid || !isOnline}
                >
                  Make all notes available
                </Button>
              )}
              <Switch
                checked={makeAllOn}
                onCheckedChange={(checked) => void handleToggleMakeAll(checked)}
                aria-label="Keep all notes available offline"
                disabled={!uid}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
            <p className="text-xs text-muted-foreground">
              {noteCount} note cop{noteCount === 1 ? "y" : "ies"} on this device · {formatMb(noteBytes)} used by offline notes.
              Unsent drafts are never removed.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleRemoveOfflineCopies()}
              disabled={!uid || (noteCount === 0 && noteBytes === 0)}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Remove offline copies
            </Button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-sm">
            <label htmlFor="offline-cap-slider" className="font-medium">Offline file storage cap</label>
            <span className="text-xs text-muted-foreground">{prefs.offlineCapMb} MB</span>
          </div>
          <input
            id="offline-cap-slider"
            type="range"
            min={MIN_OFFLINE_CAP_MB}
            max={MAX_OFFLINE_CAP_MB}
            step={50}
            value={prefs.offlineCapMb}
            onChange={(e) => void setPref("offlineCapMb", Number(e.target.value))}
            className="w-full accent-primary"
          />
          <p className="text-xs text-muted-foreground">Between 100 MB and 2 GB (default 500 MB).</p>
        </div>

        {pins.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Saved files on this device</p>
            <ul className="max-h-52 space-y-1.5 overflow-y-auto">
              {pins.map((pin) => (
                <li key={pin.docId} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{pin.title}</p>
                    <p className="text-muted-foreground">
                      {pin.fileType.toUpperCase()} · {formatMb(pin.size)} · {pin.source === "manual" ? "Pinned" : "Recent"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      await unpinDocument(pin.docId);
                      await refresh();
                      toast.success("Removed offline copy");
                    }}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="space-y-3 border-t border-border pt-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Keep offline data after sign-out</p>
              <p className="text-xs text-muted-foreground">Off by default. Always cleared if a different account signs in.</p>
            </div>
            <Switch
              checked={keepAfterSignout}
              onCheckedChange={(checked) => {
                setKeepOfflineAfterSignout(checked);
                setKeepAfterSignoutState(checked);
              }}
              aria-label="Keep offline data after sign-out"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Shared-device mode</p>
              <p className="text-xs text-muted-foreground">
                Uses memory-only Firestore cache and disables offline pins and persistent outbox on this browser (takes effect after reload).
              </p>
            </div>
            <Switch
              checked={sharedMode}
              onCheckedChange={(checked) => {
                setSharedDeviceMode(checked);
                setSharedModeState(checked);
                toast.info("Reload the page to apply shared-device mode.");
              }}
              aria-label="Shared-device mode"
            />
          </div>
        </div>

        <div className="space-y-2 rounded-md border border-border p-3 text-xs">
          <p className="text-sm font-medium">What works offline</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <p className="font-medium text-emerald-700 dark:text-emerald-400">Works offline</p>
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-muted-foreground">
                <li>Edit &amp; create notes, search cached copies</li>
                <li>Read &amp; annotate pinned PDFs, Word, and Excel files</li>
                <li>Take already-generated quizzes (results queue to sync)</li>
                <li>Save links, edit video moments, update goals &amp; roadmap steps</li>
                <li>Browse cached playlists, library, dashboard &amp; notifications</li>
              </ul>
            </div>
            <div>
              <p className="font-medium text-amber-700 dark:text-amber-400">Needs a connection</p>
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-muted-foreground">
                <li>Stream Drive, YouTube, or Facebook video</li>
                <li>Import or download unpinned Drive files &amp; backups</li>
                <li>AI summaries, quizzes, page explain, &amp; roadmap generation</li>
                <li>Google Calendar &amp; Tasks sync, link/playlist sharing</li>
              </ul>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3">
          <div className="flex items-start gap-2 text-xs">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
            <div>
              <p className="font-medium text-destructive">Clear offline data on this device</p>
              <p className="text-muted-foreground">Removes cached pages, pins, drafts, and unsent queue entries.</p>
            </div>
          </div>
          <Button type="button" variant="destructive" size="sm" onClick={() => void handleClearAll()}>
            <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Clear data
          </Button>
        </div>
      </CardContent>
    </Card>
    <Dialog open={failedOpen} onOpenChange={setFailedOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Failed offline changes</DialogTitle>
          <DialogDescription>
            These changes could not be synced after several attempts. Retry when online or discard them.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-72 space-y-2 overflow-y-auto">
          {failedItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">No failed changes.</p>
          ) : (
            failedItems.map((item) => (
              <div key={item.id} className="space-y-1.5 rounded-md border border-border p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{item.label}</span>
                  <span className="text-muted-foreground">
                    {new Date(item.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <p className="text-destructive">{item.message || (item.status ? `HTTP ${item.status}` : "Sync failed")}</p>
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={failedBusyId === item.id}
                    onClick={async () => {
                      setFailedBusyId(item.id);
                      try {
                        await retryFailed(item.id, async () => (user ? user.getIdToken() : null));
                        setFailedItems(await listFailed());
                      } finally {
                        setFailedBusyId(null);
                      }
                    }}
                  >
                    <RefreshCw className="mr-1 h-3 w-3" /> Retry
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={failedBusyId === item.id}
                    onClick={async () => {
                      const ok = await confirm({
                        title: "Discard failed change?",
                        description: `Discard "${item.label}"? This change will be permanently lost.`,
                        confirmLabel: "Discard",
                        tone: "danger",
                      });
                      if (!ok) return;
                      setFailedBusyId(item.id);
                      try {
                        await removeFailed(item.id);
                        setFailedItems(await listFailed());
                      } finally {
                        setFailedBusyId(null);
                      }
                    }}
                  >
                    <Trash2 className="mr-1 h-3 w-3" /> Discard
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  </>
  );
}
