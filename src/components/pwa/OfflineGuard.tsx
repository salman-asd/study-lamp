"use client";

import * as React from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useConnectivity } from "@/hooks/useConnectivity";

export function OfflineGuard({
  reason,
  children,
  className,
}: {
  reason: string;
  children: React.ReactElement;
  className?: string;
}) {
  const { isOnline } = useConnectivity();
  if (isOnline) return children;

  const message = `Needs a connection: ${reason}`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={`inline-flex cursor-not-allowed ${className ?? ""}`}
          aria-disabled="true"
          title={message}
        >
          <span className="pointer-events-none inline-flex opacity-50">{children}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{message}</TooltipContent>
    </Tooltip>
  );
}

export function OfflineCopyBadge({ show, label = "Offline copy" }: { show: boolean; label?: string }) {
  if (!show) return null;
  return (
    <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
      {label}
    </span>
  );
}
