"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import { HardDrive, Lock } from "lucide-react";
import { AppTooltip } from "@/components/ui/tooltip";
import type { SaveStatus } from "@/lib/notes/saveController";

const STATUS_TEXT: Record<SaveStatus, string> = {
  saved: "Saved",
  dirty: "Saved on this device",
  saving: "Saved on this device",
  offline: "Saved on this device",
  conflict: "Needs attention",
  error: "Needs attention",
  "local-only": "Needs attention",
  device: "Saved on this device",
};

const STATUS_DETAIL: Record<SaveStatus, string> = {
  saved: "All changes saved to your account",
  dirty: "Changes saved on this device, syncing shortly",
  saving: "Saving changes to your account",
  offline: "Offline — saved on this device, will sync when connected",
  conflict: "Changed elsewhere — review conflict options above",
  error: "Could not reach your account yet — retry or check Sync status",
  "local-only": "Needs your choice before saving to the cloud",
  device: "Saved on this device, waiting to confirm",
};

/** Live word count for the page header. */
export function WordCount({ editor }: { editor: Editor }) {
  const [, force] = React.useReducer((value: number) => value + 1, 0);
  React.useEffect(() => {
    const update = () => force();
    editor.on("transaction", update);
    return () => {
      editor.off("transaction", update);
    };
  }, [editor]);
  const trimmed = editor.getText().trim();
  const words = trimmed === "" ? 0 : trimmed.split(/\s+/).length;
  return (
    <span className="inline-flex items-center gap-1">
      {words} {words === 1 ? "word" : "words"}
    </span>
  );
}

function formatEditedRelative(timestamp: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 60) return "Edited just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Edited ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Edited ${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `Edited ${days} d ago`;
  return `Edited ${new Date(timestamp).toLocaleDateString(undefined, { dateStyle: "medium" })}`;
}

/** Minute-resolution clock that stays stable during SSR/hydration. */
function useMinuteNow(): number | null {
  return React.useSyncExternalStore(
    (onChange) => {
      const timer = window.setInterval(onChange, 30_000);
      return () => window.clearInterval(timer);
    },
    () => Math.floor(Date.now() / 60_000) * 60_000,
    () => null
  );
}

/** Quiet footer with live counts (v11.3 N8). */
export function NoteStatusBar({
  editor,
  status,
  hasAttention = false,
  storageInDrive = false,
  lastEditedAt = null,
}: {
  editor: Editor;
  status: SaveStatus;
  hasAttention?: boolean;
  storageInDrive?: boolean;
  lastEditedAt?: number | null;
}) {
  const [, force] = React.useReducer((value: number) => value + 1, 0);
  const now = useMinuteNow();
  React.useEffect(() => {
    const update = () => force();
    editor.on("transaction", update);
    return () => {
      editor.off("transaction", update);
    };
  }, [editor]);

  const text = editor.getText();
  const trimmed = text.trim();
  const words = trimmed === "" ? 0 : trimmed.split(/\s+/).length;
  const characters = text.length;

  const storageLabel = storageInDrive
    ? "Encrypted before it is saved. Stored in your Google Drive."
    : "Encrypted before it is saved. Stored in Study Lamp storage.";
  const editedTitle = lastEditedAt
    ? new Date(lastEditedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : undefined;

  const effectiveLabel = hasAttention && status === "saved" ? "Needs attention" : STATUS_TEXT[status];
  const effectiveDetail =
    hasAttention && status === "saved"
      ? "An earlier draft on this device could not be read"
      : STATUS_DETAIL[status];
  const isAttention = effectiveLabel === "Needs attention";

  return (
    <div
      data-note-status-bar
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-1 text-xs text-muted-foreground"
    >
      <AppTooltip label={storageLabel}>
        <span className="inline-flex items-center" aria-label={storageLabel}>
          {storageInDrive ? (
            <HardDrive className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <Lock className="h-3.5 w-3.5" aria-hidden />
          )}
        </span>
      </AppTooltip>
      <span>
        {words} {words === 1 ? "word" : "words"}
      </span>
      <span>
        {characters} {characters === 1 ? "character" : "characters"}
      </span>
      <AppTooltip label={effectiveDetail}>
        <span
          className={isAttention ? "ml-auto font-medium text-destructive" : "ml-auto"}
          role="status"
        >
          {effectiveLabel}
        </span>
      </AppTooltip>
      {lastEditedAt !== null && (
        <AppTooltip label={editedTitle}>
          <span>
            {now === null ? "Edited" : formatEditedRelative(lastEditedAt, now)}
          </span>
        </AppTooltip>
      )}
    </div>
  );
}
