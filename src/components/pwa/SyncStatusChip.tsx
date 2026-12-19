"use client";

import * as React from "react";
import { AlertTriangle, CloudOff, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useConnectivity } from "@/hooks/useConnectivity";
import { usePendingWrites } from "@/hooks/usePendingWrites";
import { useAuth } from "@/components/auth/AuthProvider";
import { listFailed, removeFailed, retryFailed, type FailedEntry } from "@/lib/offline/outbox";

export function SyncStatusChip() {
  const { state, isOffline, probe } = useConnectivity();
  const { totalPending, failedCount } = usePendingWrites();
  const { user } = useAuth();
  const [open, setOpen] = React.useState(false);
  const [failedItems, setFailedItems] = React.useState<FailedEntry[]>([]);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const loadFailed = React.useCallback(async () => {
    setFailedItems(await listFailed());
  }, []);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    void listFailed().then((items) => {
      if (active) setFailedItems(items);
    });
    return () => {
      active = false;
    };
  }, [open, failedCount]);

  // Hide cleanly when completely online, synced, and no errors (OD9).
  if (!isOffline && totalPending === 0 && failedCount === 0) {
    return null;
  }

  const getToken = async () => (user ? user.getIdToken() : null);

  let label = "Offline";
  let tone = "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
  let icon: React.ReactNode = <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden />;

  if (failedCount > 0) {
    label = `Sync failed (${failedCount})`;
    tone = "border-destructive/40 bg-destructive/10 text-destructive";
    icon = <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />;
  } else if (isOffline) {
    label = state === "unreachable"
      ? (totalPending > 0 ? `Unreachable · ${totalPending}` : "Unreachable")
      : (totalPending > 0 ? `Offline · ${totalPending}` : "Offline");
  } else if (totalPending > 0) {
    label = `Syncing ${totalPending}`;
    tone = "border-border bg-secondary text-foreground";
    icon = <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (failedCount > 0) {
            setOpen(true);
          } else if (isOffline) {
            void probe(true);
          }
        }}
        title={label}
        aria-label={label}
        className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs font-medium transition-colors sm:px-2.5 ${tone}`}
      >
        {icon}
        <span className="hidden sm:inline">{label}</span>
        {totalPending > 0 && failedCount === 0 && (
          <span className="inline sm:hidden">{totalPending}</span>
        )}
        {failedCount > 0 && (
          <span className="inline sm:hidden">{failedCount}</span>
        )}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Sync issues</DialogTitle>
            <DialogDescription>
              These changes could not be saved. You can retry them or discard them.
            </DialogDescription>
          </DialogHeader>

          {failedItems.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">No failed changes.</p>
          ) : (
            <ul className="max-h-72 space-y-2 overflow-y-auto">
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
                              await loadFailed();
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
                          setBusyId(item.id);
                          try {
                            await removeFailed(item.id);
                            await loadFailed();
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
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
