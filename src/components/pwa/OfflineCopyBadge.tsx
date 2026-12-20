"use client";

import * as React from "react";
import { WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useConnectivity } from "@/hooks/useConnectivity";
import { shouldShowOfflineCopyBadge } from "@/lib/offline/connectivity";
import { cn } from "@/lib/utils";

export { shouldShowOfflineCopyBadge };

export function OfflineCopyBadge({
  fromCache,
  className,
}: {
  fromCache: boolean;
  className?: string;
}) {
  const { state } = useConnectivity();
  if (!shouldShowOfflineCopyBadge(fromCache, state)) return null;

  return (
    <Badge
      variant="outline"
      className={cn("gap-1 border-amber-500/40 bg-amber-500/10 text-[11px] font-normal text-amber-800 dark:text-amber-200", className)}
    >
      <WifiOff className="h-3 w-3" aria-hidden="true" />
      Offline copy
    </Badge>
  );
}
