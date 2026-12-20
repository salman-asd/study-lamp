"use client";

import * as React from "react";
import { WifiOff } from "lucide-react";
import { formatTimestamp } from "@/lib/bookmarkTime";

export function OfflineVideoPlaceholder({
  title,
  positionSeconds,
}: {
  title: string;
  positionSeconds?: number;
}) {
  return (
    <div className="flex aspect-video w-full flex-col items-center justify-center rounded-lg border border-border bg-muted/60 p-6 text-center max-md:rounded-none">
      <WifiOff className="mb-3 h-9 w-9 text-muted-foreground" aria-hidden="true" />
      <p className="font-display text-base font-semibold text-foreground">{title}</p>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">
        Video playback needs an internet connection. Your progress
        {typeof positionSeconds === "number" && positionSeconds > 0
          ? ` (at ${formatTimestamp(positionSeconds)})`
          : ""}
        , bookmarks, notes, transcript, and summary stay available offline.
      </p>
    </div>
  );
}
