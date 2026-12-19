"use client";

import * as React from "react";
import Link from "next/link";
import { Bookmark as BookmarkIcon, Check, Clock, ExternalLink, PencilLine, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getActivePlayer } from "@/lib/playerControl";
import { seekPlayerTo } from "@/lib/bookmarkSeek";
import { formatTimestamp, parseTimestamp } from "@/lib/bookmarkTime";
import type { MomentRow } from "@/hooks/useVideoMoments";

/**
 * The "Bookmarks" tab of a video page (v13.2 BK1 + BK2).
 * A whole row is a button: it seeks the player to that moment. Players that
 * cannot seek from outside (Facebook / Vimeo embeds) get an "Open at this time"
 * link instead. A fresh moment has its inline label field focused.
 */
export function VideoMomentsTab({
  moments,
  saving,
  justAddedId,
  readOnly = false,
  /** Where "Open at this time" points for embed players that cannot seek. */
  fallbackHrefFor,
  onBookmarkNow,
  onAddManual,
  onRename,
  onRemove,
}: {
  moments: MomentRow[];
  saving: boolean;
  justAddedId: string | null;
  readOnly?: boolean;
  fallbackHrefFor: (seconds: number) => string;
  onBookmarkNow: () => void;
  onAddManual: (seconds: number, label: string) => Promise<void>;
  onRename: (id: string, label: string) => Promise<boolean>;
  onRemove: (id: string) => void;
}) {
  const [manualTime, setManualTime] = React.useState("");
  const [manualLabel, setManualLabel] = React.useState("");
  const [manualSaving, setManualSaving] = React.useState(false);
  const [editing, setEditing] = React.useState<{ id: string; draft: string } | null>(null);
  const [dismissedJustAdded, setDismissedJustAdded] = React.useState<string | null>(null);
  const [canSeek, setCanSeek] = React.useState<boolean | null>(null);
  const [failedSeekId, setFailedSeekId] = React.useState<string | null>(null);
  const editInputRef = React.useRef<HTMLInputElement>(null);

  // A freshly bookmarked moment opens its label editor unless the user has
  // already dismissed that moment's auto-edit.
  const autoEditingId = justAddedId && justAddedId !== dismissedJustAdded ? justAddedId : null;
  const editingId = editing?.id ?? autoEditingId;
  const draft = editing?.draft ?? "";

  const refreshSeek = React.useCallback(() => {
    const player = getActivePlayer();
    setCanSeek(!!player && typeof player.seekTo === "function" && typeof player.getCurrentTime === "function");
  }, []);

  React.useEffect(() => {
    const first = window.setTimeout(refreshSeek, 0);
    const timer = window.setInterval(refreshSeek, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [refreshSeek]);

  React.useEffect(() => {
    if (!editingId) return;
    const frame = window.requestAnimationFrame(() => editInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [editingId]);

  function startEdit(row: MomentRow) {
    setEditing({ id: row.id, draft: row.label });
  }

  function cancelEdit() {
    if (justAddedId && editingId === justAddedId) setDismissedJustAdded(justAddedId);
    setEditing(null);
  }

  function changeDraft(value: string) {
    if (!editingId) return;
    setEditing({ id: editingId, draft: value });
  }

  function handleSeek(row: MomentRow) {
    const outcome = seekPlayerTo(getActivePlayer(), row.seconds);
    if (outcome.fallback) setFailedSeekId(row.id);
    else setFailedSeekId(null);
    // On phones the player may be scrolled away (sticky / above the tabs): bring it into view.
    if (outcome.ok) {
      document.querySelector("[data-tour='w-player']")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  async function commitEdit(row: MomentRow) {
    const ok = await onRename(row.id, draft);
    if (ok) {
      if (justAddedId && row.id === justAddedId) setDismissedJustAdded(justAddedId);
      if (editing?.id === row.id) setEditing(null);
    }
  }

  async function handleManualAdd() {
    const label = manualLabel.trim();
    if (!label) return;
    const seconds = parseTimestamp(manualTime);
    if (manualTime.trim() && seconds === null) return;
    setManualSaving(true);
    try {
      await onAddManual(seconds ?? 0, label);
      setManualTime("");
      setManualLabel("");
    } finally {
      setManualSaving(false);
    }
  }

  const manualTimeInvalid = manualTime.trim().length > 0 && parseTimestamp(manualTime) === null;

  return (
    <div className="space-y-3">
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={onBookmarkNow} loading={saving} loadingText="Saving…" className="h-10 sm:h-9">
            <BookmarkIcon className="h-4 w-4" /> Bookmark this moment
          </Button>
          <span className="text-xs text-muted-foreground">
            or press <kbd className="rounded border border-border bg-muted px-1 font-mono text-[11px]">b</kbd> while you watch
          </span>
        </div>
      )}

      <div className="space-y-1.5" role="list" aria-label="Video moments">
        {moments.length === 0 && (
          <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            No moments yet. Bookmark a moment while watching to jump straight back to it later.
          </p>
        )}
        {moments.map((row) => {
          const editing = editingId === row.id && !row.legacy && !readOnly;
          const showFallback = failedSeekId === row.id || canSeek === false;
          const labelText = row.label || "Add a label";
          return (
            <div key={row.id} role="listitem" className="flex items-center gap-2 rounded-md border border-border p-1.5">
              {editing ? (
                <>
                  <Badge variant="secondary" className="shrink-0 font-mono">{formatTimestamp(row.seconds)}</Badge>
                  <Input
                    ref={editInputRef}
                    value={draft}
                    onChange={(event) => changeDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") { event.preventDefault(); void commitEdit(row); }
                      if (event.key === "Escape") { event.stopPropagation(); cancelEdit(); }
                    }}
                    placeholder="What's here? (e.g. explains closures)"
                    aria-label="Moment label"
                    maxLength={200}
                    className="h-9 min-w-0 flex-1"
                  />
                  <Button size="icon" variant="ghost" aria-label="Save label" onClick={() => void commitEdit(row)}>
                    <Check className="h-4 w-4" />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Cancel" onClick={cancelEdit}>
                    <X className="h-4 w-4" />
                  </Button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => handleSeek(row)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-secondary min-h-11 sm:min-h-9"
                    aria-label={row.label ? `Jump to ${formatTimestamp(row.seconds)}: ${row.label}` : `Jump to ${formatTimestamp(row.seconds)}`}
                    title="Jump to this moment"
                  >
                    <Badge variant="secondary" className="shrink-0 font-mono">
                      <Clock className="mr-1 h-3 w-3" aria-hidden="true" />{formatTimestamp(row.seconds)}
                    </Badge>
                    <span className={row.label ? "min-w-0 flex-1 truncate text-sm" : "min-w-0 flex-1 truncate text-sm italic text-muted-foreground"}>
                      {labelText}
                    </span>
                  </button>
                  {showFallback && (
                    <Link
                      href={fallbackHrefFor(row.seconds)}
                      className="inline-flex h-9 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-accent hover:bg-secondary"
                    >
                      Open at this time <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  )}
                  {!readOnly && !row.legacy && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit label: ${row.label || formatTimestamp(row.seconds)}`}
                      onClick={() => startEdit(row)}
                    >
                      <PencilLine className="h-4 w-4" />
                    </Button>
                  )}
                  {!readOnly && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove moment at ${formatTimestamp(row.seconds)}`}
                      onClick={() => onRemove(row.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      {!readOnly && (
        <form
          className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row"
          onSubmit={(event) => { event.preventDefault(); void handleManualAdd(); }}
        >
          <Input
            value={manualTime}
            onChange={(event) => setManualTime(event.target.value)}
            placeholder="mm:ss"
            aria-label="Time (mm:ss or h:mm:ss)"
            aria-invalid={manualTimeInvalid}
            className="h-9 w-full font-mono sm:w-28"
          />
          <Input
            value={manualLabel}
            onChange={(event) => setManualLabel(event.target.value)}
            placeholder="What's here?"
            aria-label="Label"
            maxLength={200}
            className="h-9 flex-1"
          />
          <Button
            type="submit"
            disabled={!manualLabel.trim() || manualTimeInvalid}
            loading={manualSaving}
            loadingText="Adding…"
            className="h-9"
          >
            Add
          </Button>
        </form>
      )}
      {manualTimeInvalid && <p className="text-xs text-destructive">Use mm:ss or h:mm:ss (for example 12:34 or 1:02:03).</p>}
    </div>
  );
}
