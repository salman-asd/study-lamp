"use client";

import * as React from "react";
import { AppTooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * Renders a clamped/truncated title and shows the full title in a theme-aware
 * tooltip on hover only when the text actually overflows its line limit.
 */
export function ClampedTitleTooltip({
  title,
  lines = 2,
  onClick,
  className,
}: {
  title: string;
  lines?: 1 | 2;
  onClick?: () => void;
  className?: string;
}) {
  const textRef = React.useRef<HTMLSpanElement>(null);
  const [clamped, setClamped] = React.useState(false);

  const checkClamped = React.useCallback(() => {
    const el = textRef.current;
    if (!el) return;
    const next = el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
    setClamped((prev) => (prev === next ? prev : next));
  }, []);

  React.useEffect(() => {
    checkClamped();
  }, [title, lines, checkClamped]);

  return (
    <AppTooltip label={title} disabled={!clamped} side="top">
      <span
        ref={textRef}
        onPointerEnter={checkClamped}
        onClick={onClick}
        className={cn(
          "relative z-10 min-w-0",
          lines === 1 ? "block truncate" : "block break-words line-clamp-2",
          className,
        )}
      >
        {title}
      </span>
    </AppTooltip>
  );
}
