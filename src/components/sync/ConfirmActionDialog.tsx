"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, HelpCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { getConfirmTone } from "@/lib/confirmOptions";
import { cn } from "@/lib/utils";

export interface ConfirmActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  /** Styles the confirm button as destructive. */
  destructive?: boolean;
  /** Runs when the user confirms. A thrown error is shown in the dialog, which then stays open. */
  onConfirm: () => Promise<void> | void;
  children?: ReactNode;
}

const TONE_ICONS = {
  trash: Trash2,
  warning: AlertTriangle,
  help: HelpCircle,
} as const;

/**
 * Small accessible replacement for window.confirm: focus starts on Cancel, Esc closes with nothing done,
 * and a failure stays visible instead of closing as if it had worked.
 */
export function ConfirmActionDialog({ open, onOpenChange, title, description, confirmLabel, destructive = false, onConfirm, children }: ConfirmActionDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const tone = getConfirmTone(destructive ? "danger" : "neutral");
  const ToneIcon = TONE_ICONS[tone.icon];

  useEffect(() => {
    if (open) {
      setBusy(false);
      setError(null);
    }
  }, [open]);

  async function handleConfirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent
        hideClose
        className="max-w-sm p-6"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelRef.current?.focus();
        }}
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <div className={cn("flex h-10 w-10 items-center justify-center rounded-full", tone.iconWrapClass)}>
            <ToneIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <DialogTitle className="text-center font-display text-base font-semibold">{title}</DialogTitle>
          <DialogDescription className="line-clamp-3 text-center text-sm text-muted-foreground">{description}</DialogDescription>
        </div>
        {children}
        {error && (
          <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-left text-sm text-destructive">
            {error}
          </div>
        )}
        <div className="mt-1 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
          <Button ref={cancelRef} type="button" variant="outline" className="h-11 w-full" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={tone.buttonVariant}
            className="h-11 w-full"
            onClick={handleConfirm}
            loading={busy}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
