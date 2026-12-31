"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { filterShortcutRows, groupShortcuts, helpRows, keyCaps, type ShortcutDef } from "@/lib/shortcuts";

function Cap({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[1.5rem] items-center justify-center rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs font-medium text-foreground shadow-sm">
      {children}
    </kbd>
  );
}

function Binding({ binding, digits }: { binding: string[]; digits: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      {binding.map((token, index) => (
        <React.Fragment key={`${token}-${index}`}>
          {index > 0 && <span className="text-xs text-muted-foreground">{digits ? "to" : "then"}</span>}
          <span className="inline-flex items-center gap-0.5">
            {keyCaps(token).map((cap, capIndex) => (
              <React.Fragment key={capIndex}>
                {capIndex > 0 && <span className="text-xs text-muted-foreground">+</span>}
                <Cap>{cap}</Cap>
              </React.Fragment>
            ))}
          </span>
        </React.Fragment>
      ))}
    </span>
  );
}

function Row({ def }: { def: ShortcutDef }) {
  const digits = def.id === "player.percent";
  return (
    <li className="flex items-center justify-between gap-3 py-1.5">
      <span className="min-w-0 text-sm">{digits ? "Jump to 0% – 90% of the video" : def.label}</span>
      <span className="flex shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
        {def.bindings.map((binding, index) => (
          <span key={binding.join(" ")} className="inline-flex items-center gap-2">
            {index > 0 && !digits && <span className="text-xs text-muted-foreground">or</span>}
            <Binding binding={binding} digits={digits} />
          </span>
        ))}
      </span>
    </li>
  );
}

function shouldFocusSearch(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(min-width: 768px) and (hover: hover) and (pointer: fine)").matches
  );
}

export function ShortcutsHelpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [query, setQuery] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the search each time the dialog closes
      setQuery("");
    }
  }, [open]);

  const groups = React.useMemo(
    () => groupShortcuts(filterShortcutRows(helpRows(), query)),
    [query],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-w-xl flex-col overflow-hidden"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (shouldFocusSearch()) inputRef.current?.focus();
          else (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Press <Cap>?</Cap> anywhere to open this list. Shortcuts pause while you type. Video keys work when the page (not the video frame) has focus.
          </DialogDescription>
        </DialogHeader>
        <div className="relative shrink-0">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search shortcuts…"
            aria-label="Search shortcuts"
            className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-2 text-sm outline-none placeholder:text-muted-foreground/60 focus:ring-1 focus:ring-ring"
          />
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {groups.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No shortcuts match.</p>
          ) : (
            groups.map(({ group, items }) => (
              <section key={group}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</h3>
                <ul className="mt-1 divide-y divide-border">
                  {items.map((def) => <Row key={def.id} def={def} />)}
                </ul>
              </section>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
