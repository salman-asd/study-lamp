import * as React from "react";
import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder rows shown in the note list while the encrypted page list loads. */
export function PageListSkeleton({ rows = 6 }: { rows?: number }) {
  const widths = ["w-2/3", "w-1/2", "w-3/4", "w-2/5", "w-3/5", "w-1/2", "w-2/3"];
  return (
    <div className="space-y-1 p-2" aria-hidden>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-2 rounded-md px-1.5 py-1.5">
          <Skeleton className="h-3.5 w-3.5 shrink-0 rounded" />
          <Skeleton className={cnWidth(widths[index % widths.length])} />
        </div>
      ))}
    </div>
  );
}

function cnWidth(width: string): string {
  return `h-3.5 ${width}`;
}

/** Placeholder title, toolbar and text lines shown while a note body decrypts. */
export function EditorSkeleton() {
  return (
    <div className="flex h-full min-w-0 flex-col" aria-hidden>
      <div className="flex items-center gap-2 border-b border-border px-4 py-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-2.5 w-24" />
          <Skeleton className="h-5 w-56 max-w-[60%]" />
        </div>
        <Skeleton className="h-8 w-8 rounded-md" />
        <Skeleton className="h-8 w-8 rounded-md" />
        <Skeleton className="h-8 w-8 rounded-md" />
      </div>
      <div className="flex items-center gap-1.5 border-b border-border px-4 py-2">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-7 w-7 rounded-md" />
        ))}
      </div>
      <div className="mx-auto flex w-full max-w-[54rem] flex-1 flex-col gap-3 px-5 pt-8">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="mt-2 h-4 w-2/3" />
        <Skeleton className="h-4 w-9/12" />
      </div>
    </div>
  );
}
