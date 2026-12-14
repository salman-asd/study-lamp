"use client";

import * as React from "react";
import { Eye, PencilLine } from "lucide-react";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import { RichTextContent } from "@/components/ui/RichTextContent";
import { cn } from "@/lib/utils";

/**
 * The summary surface used by every video page.
 *
 * ─────────────────────────────
 * WHY A PREVIEW TOGGLE
 * ─────────────────────────────
 * The editor alone answers "can I write formatted text?", but not "does this
 * look right when it's displayed?" — and those are different code paths. A
 * preview mode that renders through the SAME <RichTextContent> the read-only
 * surfaces use makes any divergence visible immediately instead of being
 * discovered later on a share page.
 *
 * It also removes any reason for another "read-only summary" view to hand-roll
 * its own rendering, which is how the original bug spread in the first place.
 */
export function SummaryPane({
  value,
  onChange,
  onBlur,
  placeholder,
  className,
  emptyHint = "No summary yet. Write one, or generate a starter draft.",
  noun = "summary",
  defaultMode = "write",
  readOnly = false,
  showModeLabel = true,
  toolbarActions,
}: {
  value: string;
  onChange: (html: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  className?: string;
  emptyHint?: string;
  /** What this pane edits ("summary", "note"); used in labels only. */
  noun?: string;
  /** Which view opens first. */
  defaultMode?: "write" | "preview";
  /** Preview only, with no Write button (someone else's content). */
  readOnly?: boolean;
  showModeLabel?: boolean;
  toolbarActions?: React.ReactNode;
}) {
  const [mode, setMode] = React.useState<"write" | "preview">(defaultMode);

  return (
    <div className={cn("space-y-2", className)}>
      {(showModeLabel || !readOnly || toolbarActions) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showModeLabel && (
            <p className="text-xs font-medium text-muted-foreground">
              {mode === "write" && !readOnly ? `Editing ${noun}` : "Preview"}
            </p>
          )}
          {!readOnly && <div className="flex shrink-0 gap-1" role="group" aria-label={`${noun} mode`}>
            <ModeButton
              active={mode === "write"}
              onClick={() => setMode("write")}
              icon={PencilLine}
              label="Write"
            />
            <ModeButton
              active={mode === "preview"}
              onClick={() => setMode("preview")}
              icon={Eye}
              label="Preview"
            />
          </div>}
          {toolbarActions}
        </div>
      )}

      {mode === "write" && !readOnly ? (
        <RichTextEditor
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
        />
      ) : (
        <div className="min-h-[160px] py-2">
          <RichTextContent
            value={value}
            emptyFallback={
              <div className="space-y-2 rounded-lg border border-dashed border-border p-6 text-center">
                <p className="text-sm text-muted-foreground">{emptyHint}</p>
                {!readOnly && (
                  <ModeButton active onClick={() => setMode("write")} icon={PencilLine} label={`Write ${noun}`} />
                )}
              </div>
            }
          />
        </div>
      )}
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  icon: Icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground"
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}
