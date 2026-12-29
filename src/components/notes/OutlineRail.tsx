"use client";

import * as React from "react";
import type { OutlineHeading } from "@/lib/notes/outline";
import { AppTooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** Wide-screen outline rail for reading mode (v11.3 N5). */
export function OutlineRail({
  headings,
  onSelect,
}: {
  headings: OutlineHeading[];
  onSelect: (index: number) => void;
}) {
  if (headings.length === 0) return null;
  return (
    <aside className="sticky top-[calc(var(--app-header-offset)+0.75rem)] hidden max-h-[calc(100dvh-2rem)] w-56 shrink-0 overflow-y-auto border-l border-border pl-4 xl:block" aria-label="Outline">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">On this page</p>
      <nav className="space-y-0.5">
        {headings.map((heading, index) => (
          <AppTooltip key={`${heading.level}-${index}-${heading.text}`} label={heading.text} side="left">
            <button
              type="button"
              onClick={() => onSelect(index)}
              className={cn(
                "block w-full cursor-pointer truncate rounded px-2 py-1 text-left text-xs text-muted-foreground hover:bg-secondary hover:text-foreground",
                heading.level === 1 && "font-medium text-foreground",
                heading.level === 2 && "pl-4",
                heading.level === 3 && "pl-7"
              )}
            >
              {heading.text}
            </button>
          </AppTooltip>
        ))}
      </nav>
    </aside>
  );
}
