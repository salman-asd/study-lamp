"use client";

import * as React from "react";
import { CloudOff } from "lucide-react";
import { isItemUnsynced, subscribeUnsyncedIds, type UnsyncedItemKind } from "@/lib/offline/syncIds";
import { cn } from "@/lib/utils";

export function useIsItemUnsynced(kind: UnsyncedItemKind, id: string | undefined): boolean {
  return React.useSyncExternalStore(
    subscribeUnsyncedIds,
    () => (id ? isItemUnsynced(kind, id) : false),
    () => false,
  );
}

export function SyncDot({
  kind,
  id,
  unsynced,
  className,
}: {
  kind?: UnsyncedItemKind;
  id?: string;
  unsynced?: boolean;
  className?: string;
}) {
  const tracked = useIsItemUnsynced(kind ?? "note", kind ? id : undefined);
  const show = unsynced ?? tracked;
  if (!show) return null;

  return (
    <span
      className={cn("inline-flex shrink-0 items-center text-amber-600 dark:text-amber-400", className)}
      title="Saved on this device, waiting to sync"
      aria-label="Saved on this device, waiting to sync"
    >
      <CloudOff className="h-3 w-3" aria-hidden="true" />
    </span>
  );
}
