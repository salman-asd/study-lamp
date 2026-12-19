"use client";

import * as React from "react";
import { Check, HardDrive, Loader2, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/components/auth/AuthProvider";
import { useConnectivity } from "@/hooks/useConnectivity";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { usePendingWrites } from "@/hooks/usePendingWrites";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import { useConfirm } from "@/components/ui/confirm-provider";
import { MAX_OFFLINE_CAP_MB, MIN_OFFLINE_CAP_MB } from "@/lib/generalPrefs";
import {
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
import { countOfflineBodies } from "@/lib/notes/drafts";
import {
  buildClearDataConfirmText,
  setKeepOfflineAfterSignout,
  setSharedDeviceMode,
  shouldKeepOfflineAfterSignout,
  wipeDeviceData,
} from "@/lib/offline/wipe";
import { isSharedDeviceMode } from "@/lib/offline/outbox";

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function OfflineCenterCard() {
  const { user } = useAuth();
  const { state: connectivityState, isOnline } = useConnectivity();
  const pwa = usePwaInstall();
  const { totalPending } = usePendingWrites();
  const { prefs, setPref } = useGeneralPrefs();
  const confirm = useConfirm();

  const [swActive, setSwActive] = React.useState(false);
  const [estimate, setEstimate] = React.useState({ usage: 0, quota: 0, persisted: false });
  const [pins, setPins] = React.useState<PinRecord[]>([]);
  const [noteCount, setNoteCount] = React.useState(0);
  const [checklist, setChecklist] = React.useState<WarmChecklistItem[]>(() => getWarmChecklist());
  const [lastWarmAt, setLastWarmAt] = React.useState<number | null>(null);
  const [warming, setWarming] = React.useState(false);
  const [keepAfterSignout, setKeepAfterSignoutState] = React.useState(false);
  const [sharedMode, setSharedModeState] = React.useState(false);

  const uid = user?.uid;
  const refresh = React.useCallback(async () => {
    const [est, pinList, notes] = await Promise.all([
      getStorageEstimate(),
      listPins(uid),
      uid ? countOfflineBodies(uid) : Promise.resolve(0),
    ]);
    setLastWarmAt(getLastWarmAt());
    setChecklist(getWarmChecklist());
    setKeepAfterSignoutState(shouldKeepOfflineAfterSignout());
    setSharedModeState(isSharedDeviceMode());
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      setSwActive(Boolean(navigator.serviceWorker.controller));
    }
    setEstimate(est);
    setPins(pinList);
    setNoteCount(notes);
  }, [uid]);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh();
    }, 0);
    return () => window.clearTimeout(timer);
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

  async function handleRequestPersist() {
    const granted = await requestPersistentStorage();
    setEstimate((prev) => ({ ...prev, persisted: granted }));
    if (granted) toast.success("Persistent storage granted.");
    else toast.info("Browser did not grant persistent storage yet.");
  }

  async function handleClearAll() {
    const ok = await confirm({
      title: "Clear offline data on this device?",
      description: buildClearDataConfirmText(totalPending),
      confirmLabel: "Clear data",
      tone: "danger",
    });
    if (!ok) return;
    await wipeDeviceData({ keepPins: false, keepDrafts: false, clearFirestore: true, reloadAfter: true });
  }

  const pinnedBytes = totalPinnedBytes(pins);

  return (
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
            <span className="font-medium">{noteCount}</span>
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
          <div className="grid grid-cols-2 gap-1.5 pt-1 text-xs sm:grid-cols-4">
            {checklist.map((item) => (
              <div key={item.route} className="flex items-center gap-1.5 rounded bg-muted/40 px-2 py-1">
                <Check className={`h-3 w-3 shrink-0 ${item.ok ? "text-emerald-600" : "text-muted-foreground/40"}`} />
                <span className="truncate">{item.label}</span>
              </div>
            ))}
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
  );
}
