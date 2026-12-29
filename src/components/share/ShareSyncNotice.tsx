"use client";

import * as React from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Shown after a personal-content mutation committed but its shared copy could
 * not be refreshed. The page keeps the local success state and lets the owner
 * retry the sync; a failure is never silent.
 */
export function ShareSyncNotice({
  onRetry,
  retrying,
  className,
}: {
  onRetry: () => void | Promise<void>;
  retrying?: boolean;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive",
        className,
      )}
    >
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 font-medium">Shared copy not updated</span>
      <Button type="button" size="sm" variant="outline" onClick={() => void onRetry()} loading={retrying} loadingText="Retrying…">
        Retry
      </Button>
    </div>
  );
}
