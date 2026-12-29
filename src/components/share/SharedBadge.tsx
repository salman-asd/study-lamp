"use client";

import * as React from "react";
import { Share2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { summarizeShareBadge } from "@/lib/shareSummary";
import { cn } from "@/lib/utils";

type BadgeShare = Parameters<typeof summarizeShareBadge>[0];

export interface SharedBadgeProps {
  share?: BadgeShare;
  /** Overrides the summary label, e.g. "In shared playlist". */
  label?: string;
  onClick?: () => void;
  className?: string;
  title?: string;
}

/**
 * Shared status is always shown with both an icon and text, never colour
 * alone. When clickable it stops propagation so it never opens the card.
 */
export function SharedBadge({ share, label, onClick, className, title }: SharedBadgeProps) {
  const summary = summarizeShareBadge(share);
  const text = label ?? (summary.shared ? summary.label : "");
  if (!text) return null;

  const badge = (
    <Badge
      variant="secondary"
      className={cn(
        "gap-1 whitespace-nowrap px-2 py-0.5 text-[11px] font-medium",
        onClick && "cursor-pointer hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      title={title ?? text}
    >
      <Share2 className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </Badge>
  );

  if (!onClick) return badge;

  return (
    <button
      type="button"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }}
      onKeyDown={(event) => event.stopPropagation()}
      aria-label={label ? label : `Manage sharing: ${text}`}
      className="relative z-10 inline-flex rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      {badge}
    </button>
  );
}
