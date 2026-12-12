"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CloudOff, Flame, HardDrive } from "lucide-react";

export type DriveReadiness = "unknown" | "connected" | "needs_reconnect" | "not_connected";

interface LargePageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Keep the text in Google Drive. */
  onDrive: () => void;
  /** Keep the text in Firebase while it fits (hidden when it does not). */
  onKeep: () => void;
  /** Keep only on this device for now. */
  onLocalOnly: () => void;
  /** Open Settings → Google to connect or reconnect Drive. */
  onConnect: () => void;
  /** Real stored size (gzip + encrypted envelope), not raw JSON (D55). */
  storedBytes: number;
  chars: number;
  fitsInline: boolean;
  driveReady: DriveReadiness;
  remember: boolean;
  onRememberChange: (remember: boolean) => void;
}

const kb = (bytes: number) => `${Math.max(1, Math.ceil(bytes / 1024))} KB`;

export function LargePageDialog({
  open,
  onOpenChange,
  onDrive,
  onKeep,
  onLocalOnly,
  onConnect,
  storedBytes,
  chars,
  fitsInline,
  driveReady,
  remember,
  onRememberChange,
}: LargePageDialogProps) {
  const canUseDrive = driveReady === "connected";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>This page is getting large</DialogTitle>
          <DialogDescription>
            Stored size: {kb(storedBytes)} ({chars.toLocaleString()} characters). Keep it in your Google Drive
            (recommended) so it doesn&apos;t fill your Firebase storage.
            {!fitsInline && " It is now too large for Firebase, so that option is unavailable."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {canUseDrive ? (
            <button
              type="button"
              onClick={onDrive}
              className="flex items-center gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-secondary cursor-pointer"
            >
              <HardDrive className="h-5 w-5 text-primary" />
              <span>
                <span className="block text-sm font-medium">Save in Google Drive (recommended)</span>
                <span className="block text-xs text-muted-foreground">
                  Encrypted in your browser before it leaves the device (D51).
                </span>
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnect}
              disabled={driveReady === "unknown"}
              className="flex items-center gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-secondary cursor-pointer disabled:cursor-wait disabled:opacity-60"
            >
              <HardDrive className="h-5 w-5 text-primary" />
              <span>
                <span className="block text-sm font-medium">
                  {driveReady === "needs_reconnect" ? "Reconnect Google Drive" : "Connect Google Drive"}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {driveReady === "unknown"
                    ? "Checking your Google connection…"
                    : "Your unsaved text stays on this device until you come back and save."}
                </span>
              </span>
            </button>
          )}

          {fitsInline && (
            <button
              type="button"
              onClick={onKeep}
              className="flex items-center gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-secondary cursor-pointer"
            >
              <Flame className="h-5 w-5 text-amber-500" />
              <span>
                <span className="block text-sm font-medium">Keep in Firebase</span>
                <span className="block text-xs text-muted-foreground">
                  Allowed while it stays under 60,000 characters and 50 KB stored.
                </span>
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onLocalOnly}
            className="flex items-center gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-secondary cursor-pointer"
          >
            <CloudOff className="h-5 w-5 text-muted-foreground" />
            <span>
              <span className="block text-sm font-medium">Keep on this device for now</span>
              <span className="block text-xs text-muted-foreground">
                Not synced; the page stays a draft until it is saved.
              </span>
            </span>
          </button>
        </div>

        <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => onRememberChange(event.target.checked)}
            className="h-4 w-4 cursor-pointer rounded border-input"
          />
          Remember my choice for large pages
        </label>
      </DialogContent>
    </Dialog>
  );
}
