"use client";

import * as React from "react";
import { AlertTriangle, HelpCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getConfirmTone, resolveConfirmLabels, type ConfirmTone } from "@/lib/confirmOptions";
import { cn } from "@/lib/utils";

export interface ConfirmOptions {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
}

export interface PromptTextOptions {
  title: string;
  description?: React.ReactNode;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;
type PromptTextFn = (options: PromptTextOptions) => Promise<string | null>;

type Pending =
  | { kind: "confirm"; options: ConfirmOptions; resolve: (value: boolean) => void }
  | { kind: "prompt"; options: PromptTextOptions; resolve: (value: string | null) => void };

interface ConfirmContextValue {
  confirm: ConfirmFn;
  promptText: PromptTextFn;
}

const ConfirmContext = React.createContext<ConfirmContextValue | null>(null);

const TONE_ICONS = {
  trash: Trash2,
  warning: AlertTriangle,
  help: HelpCircle,
} as const;

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [inputValue, setInputValue] = React.useState("");
  const pendingRef = React.useRef<Pending | null>(null);
  const timerRef = React.useRef<number | null>(null);
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const clearTimer = React.useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const cancelActive = React.useCallback(() => {
    clearTimer();
    const current = pendingRef.current;
    pendingRef.current = null;
    if (!current) return;
    if (current.kind === "confirm") current.resolve(false);
    else current.resolve(null);
    setPending(null);
  }, [clearTimer]);

  const open = React.useCallback((item: Pending) => {
    pendingRef.current = item;
    clearTimer();
    // Open on the next tick: when a confirm is triggered from a DropdownMenuItem,
    // Radix can otherwise leave pointer-events locked on <body>.
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (pendingRef.current !== item) return;
      if (item.kind === "prompt") setInputValue(item.options.defaultValue ?? "");
      setPending(item);
    }, 0);
  }, [clearTimer]);

  React.useEffect(() => () => {
    clearTimer();
    const current = pendingRef.current;
    pendingRef.current = null;
    if (current) {
      if (current.kind === "confirm") current.resolve(false);
      else current.resolve(null);
    }
  }, [clearTimer]);

  const confirm = React.useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>((resolve) => {
      cancelActive();
      open({ kind: "confirm", options, resolve });
    });
  }, [cancelActive, open]);

  const promptText = React.useCallback<PromptTextFn>((options) => {
    return new Promise<string | null>((resolve) => {
      cancelActive();
      open({ kind: "prompt", options, resolve });
    });
  }, [cancelActive, open]);

  const value = React.useMemo(() => ({ confirm, promptText }), [confirm, promptText]);

  function settlePending() {
    clearTimer();
    const current = pendingRef.current;
    pendingRef.current = null;
    if (!current) return;
    setPending(null);
    if (current.kind === "confirm") current.resolve(true);
    else current.resolve(inputValue);
  }

  const tone = getConfirmTone(pending?.options.tone);
  const labels = resolveConfirmLabels(pending?.options ?? {});
  const ToneIcon = TONE_ICONS[tone.icon];

  const body = pending && (
    <>
      <div className={cn("mx-auto flex h-10 w-10 items-center justify-center rounded-full", tone.iconWrapClass)}>
        <ToneIcon className="h-5 w-5" aria-hidden="true" />
      </div>
      <DialogTitle className="text-center font-display text-base font-semibold">{pending.options.title}</DialogTitle>
      <DialogDescription className="line-clamp-3 text-center text-sm text-muted-foreground">
        {pending.options.description ?? <span className="sr-only">{pending.options.title}</span>}
      </DialogDescription>
      {pending.kind === "prompt" && (
        <Input
          ref={inputRef}
          value={inputValue}
          onChange={(event) => setInputValue(event.target.value)}
          placeholder={pending.options.placeholder}
          aria-label={pending.options.title}
          className="text-left"
        />
      )}
      <div className="mt-1 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
        <Button type="button" ref={cancelRef} variant="outline" className="h-11 w-full" onClick={cancelActive}>
          {labels.cancelLabel}
        </Button>
        <Button
          type="submit"
          variant={tone.buttonVariant}
          className="h-11 w-full"
          onClick={pending.kind === "confirm" ? (event) => { event.preventDefault(); settlePending(); } : undefined}
        >
          {labels.confirmLabel}
        </Button>
      </div>
    </>
  );

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <Dialog open={pending !== null} onOpenChange={(next) => { if (!next) cancelActive(); }}>
        <DialogContent
          hideClose
          className="max-w-sm p-6"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            if (pending?.kind === "prompt") inputRef.current?.focus();
            else cancelRef.current?.focus();
          }}
        >
          {pending?.kind === "prompt" ? (
            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => { event.preventDefault(); settlePending(); }}
            >
              {body}
            </form>
          ) : (
            <div className="flex flex-col gap-4">{body}</div>
          )}
        </DialogContent>
      </Dialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const context = React.useContext(ConfirmContext);
  if (!context) throw new Error("useConfirm must be used inside ConfirmProvider");
  return context.confirm;
}

export function usePromptText(): PromptTextFn {
  const context = React.useContext(ConfirmContext);
  if (!context) throw new Error("usePromptText must be used inside ConfirmProvider");
  return context.promptText;
}
