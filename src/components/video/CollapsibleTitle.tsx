"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Below `md`: one line, faded at the right edge when there is more text; tap to show all of it.
 * From `md` up: always the full title. Give it `key={video.id}` so it closes again on the next video.
 */
export function CollapsibleTitle({ title, icon }: { title: string; icon?: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [overflowing, setOverflowing] = React.useState(false);
  const textRef = React.useRef<HTMLSpanElement>(null);

  React.useEffect(() => {
    const el = textRef.current;
    if (!el || open) return;
    const measure = () => setOverflowing(el.scrollWidth > el.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // Web fonts (Fraunces, Noto Sans Bengali) can change the width after first paint.
    void document.fonts?.ready.then(measure);
    return () => observer.disconnect();
  }, [title, open]);

  const expandable = overflowing || open;

  // The text <span> must stay the same DOM node while `overflowing` flips, because the observer
  // watches it. So the tap target is laid over the row instead of wrapping it.
  return (
    <h1 className="relative flex items-start gap-2 font-display text-lg font-semibold leading-7 md:text-xl">
      {icon}
      <span
        ref={textRef}
        className={cn(
          "min-w-0 flex-1 py-0.5 md:whitespace-normal",
          open ? "break-words whitespace-normal" : "overflow-hidden whitespace-nowrap",
          !open && overflowing && "max-md:[mask-image:linear-gradient(to_right,#000_75%,transparent)]",
        )}
      >
        {title}
      </span>
      {expandable && (
        <>
          <ChevronDown
            aria-hidden
            className={cn("mt-1.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform md:hidden", open && "rotate-180")}
          />
          <button
            type="button"
            className="absolute inset-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
            aria-expanded={open}
            aria-label={open ? "Collapse title" : "Show full title"}
            onClick={() => setOpen((value) => !value)}
          />
        </>
      )}
    </h1>
  );
}
