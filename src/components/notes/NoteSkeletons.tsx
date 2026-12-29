import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder rows shown in the note list while the encrypted page list loads. */
export function PageListSkeleton({ rows = 6 }: { rows?: number }) {
  const widths = ["w-2/3", "w-1/2", "w-3/4", "w-2/5", "w-3/5", "w-1/2", "w-2/3"];
  return (
    <div className="space-y-1 p-2" aria-hidden>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-2 rounded-md px-1.5 py-1.5">
          <Skeleton className="h-3.5 w-3.5 shrink-0 rounded" />
          <Skeleton className={`h-3.5 ${widths[index % widths.length]}`} />
        </div>
      ))}
    </div>
  );
}

/** Placeholder title, toolbar and text lines shown while a note body decrypts. */
export function EditorSkeleton() {
  return (
    <div
      className="note-surface flex h-full min-w-0 flex-col"
      role="status"
      aria-label="Loading note"
      aria-busy="true"
    >
      <div className="border-b border-border">
        <div className="note-column-header w-full py-2">
          <Skeleton className="mb-2 h-3 w-24" />
          <Skeleton className="h-7 w-2/3" />
        </div>
      </div>
      <div className="sticky top-[var(--app-header-offset)] flex gap-2 border-b border-border p-2">
        <Skeleton className="h-8 w-8" />
        <Skeleton className="h-8 w-8" />
        <Skeleton className="h-8 w-8" />
        <Skeleton className="h-8 w-20" />
      </div>
      <div className="note-column w-full space-y-4">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}
