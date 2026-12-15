"use client";

import * as React from "react";
import { AlertTriangle, HelpCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverArrow,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
} from "@/components/ui/popover";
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
  const anchorRef = React.useRef<{ getBoundingClientRect: () => DOMRect } | null>(null);
  const confirmTitleId = React.useId();
  const confirmDescriptionId = React.useId();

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
      const activeElement = document.activeElement;
      if (activeElement instanceof HTMLElement && activeElement !== document.body) {
        const rect = activeElement.getBoundingClientRect();
        anchorRef.current = { getBoundingClientRect: () => rect };
      } else {
        const rect = new DOMRect(window.innerWidth / 2, window.innerHeight / 2, 0, 0);
        anchorRef.current = { getBoundingClientRect: () => rect };
      }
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

  const confirmBody = pending?.kind === "confirm" && (
    <>
      <div className="flex items-start gap-3">
        <div className={cn("mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full", tone.iconWrapClass)}>
          <ToneIcon className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 space-y-1">
          <PopoverTitle id={confirmTitleId} className="font-display text-sm font-semibold">{pending.options.title}</PopoverTitle>
          <PopoverDescription id={confirmDescriptionId} className="text-sm text-muted-foreground">
            {pending.options.description ?? <span className="sr-only">{pending.options.title}</span>}
          </PopoverDescription>
        </div>
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" ref={cancelRef} variant="outline" size="sm" onClick={cancelActive}>
          {labels.cancelLabel}
        </Button>
        <Button type="button" variant={tone.buttonVariant} size="sm" onClick={settlePending}>
          {labels.confirmLabel}
        </Button>
      </div>
    </>
  );

  const promptBody = pending?.kind === "prompt" && (
    <>
      <div className={cn("mx-auto flex h-10 w-10 items-center justify-center rounded-full", tone.iconWrapClass)}>
        <ToneIcon className="h-5 w-5" aria-hidden="true" />
      </div>
      <DialogTitle className="text-center font-display text-base font-semibold">{pending.options.title}</DialogTitle>
      <DialogDescription className="line-clamp-3 text-center text-sm text-muted-foreground">
        {pending.options.description ?? <span className="sr-only">{pending.options.title}</span>}
      </DialogDescription>
      <Input
        ref={inputRef}
        value={inputValue}
        onChange={(event) => setInputValue(event.target.value)}
        placeholder={pending.options.placeholder}
        aria-label={pending.options.title}
        className="text-left"
      />
      <div className="mt-1 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
        <Button type="button" ref={cancelRef} variant="outline" className="h-11 w-full" onClick={cancelActive}>
          {labels.cancelLabel}
        </Button>
        <Button
          type="submit"
          variant={tone.buttonVariant}
          className="h-11 w-full"
        >
          {labels.confirmLabel}
        </Button>
      </div>
    </>
  );

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <Popover open={pending?.kind === "confirm"} onOpenChange={(next) => {
        if (!next && pendingRef.current?.kind === "confirm") cancelActive();
      }}>
        <PopoverAnchor virtualRef={anchorRef} />
        <PopoverContent
          align="center"
          className="w-80 space-y-4 rounded-xl border-border/80 bg-popover p-4 pb-2 shadow-xl animate-in fade-in-0 zoom-in-95"
          aria-labelledby={confirmTitleId}
          aria-describedby={confirmDescriptionId}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelRef.current?.focus();
          }}
        >
          {confirmBody}
          <PopoverArrow asChild width={12} height={6} className="fill-popover stroke-border overflow-visible">
            <svg viewBox="0 0 30 10" preserveAspectRatio="none">
              <path d="M0 0L15 10L30 0L30 -2L0 -2Z" stroke="none" />
              <path d="M0 0L15 10L30 0" fill="none" />
            </svg>
          </PopoverArrow>
        </PopoverContent>
      </Popover>
      <Dialog open={pending?.kind === "prompt"} onOpenChange={(next) => {
        if (!next && pendingRef.current?.kind === "prompt") cancelActive();
      }}>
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
              {promptBody}
            </form>
          ) : null}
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
