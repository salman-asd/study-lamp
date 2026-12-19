"use client";

import * as React from "react";
import { Link2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { domainOf, letterAvatar, MAX_TITLE_LENGTH, safeOpenHref, sanitizeUrl, searchLinks } from "@/lib/links";
import { addLink, listLinks, updateLink } from "@/lib/firestore/links";
import { linkStepPatch, linksForStep, stepRefFor } from "@/lib/linkStepRef";
import type { LearningRoadmap, LinkBookmark, RoadmapStep } from "@/types";

/**
 * Resources section of the step drawer (v13.2 BK7): saved links attached to
 * this step, "Add link" (a new URL, or pick one from Saved). Deleting a step
 * or roadmap never deletes links; a link whose step is gone keeps working and
 * its chip simply disappears.
 */
export function StepResources({
  uid,
  roadmap,
  step,
}: {
  uid: string | undefined;
  roadmap: LearningRoadmap;
  step: RoadmapStep;
}) {
  const [linksState, setLinksState] = React.useState<{ key: string; items: LinkBookmark[] } | null>(null);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [mode, setMode] = React.useState<"new" | "pick">("pick");
  const [url, setUrl] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const stepIdentity = `${stepRefFor(step)}:${step.id ?? ""}`;
  const loadKey = `${uid ?? ""}:${stepIdentity}`;
  const links = React.useMemo<LinkBookmark[] | null>(
    () => (uid ? (linksState?.key === loadKey ? linksState.items : null) : []),
    [uid, linksState, loadKey]
  );

  const updateLinks = React.useCallback(
    (updater: (items: LinkBookmark[]) => LinkBookmark[]) => {
      setLinksState((prev) =>
        prev && prev.key === loadKey ? { key: prev.key, items: updater(prev.items) } : prev
      );
    },
    [loadKey]
  );

  React.useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    // One list query when the step drawer opens (≤ 500 small docs); nothing per render.
    listLinks(uid)
      .then((items) => { if (!cancelled) setLinksState({ key: loadKey, items }); })
      .catch(() => { if (!cancelled) setLinksState({ key: loadKey, items: [] }); });
    return () => { cancelled = true; };
  }, [uid, loadKey]);

  const attached = React.useMemo(() => (links ? linksForStep(links, roadmap.id, step) : []), [links, roadmap.id, step]);
  const patch = React.useMemo(() => linkStepPatch(roadmap.id, step), [roadmap.id, step]);
  const pickable = React.useMemo(() => {
    if (!links) return [];
    const otherLinks = links.filter((link) => !attached.some((item) => item.id === link.id));
    return searchLinks(otherLinks, query).slice(0, 30);
  }, [links, attached, query]);

  function openDialog(nextMode: "new" | "pick") {
    setMode(nextMode);
    setError(null);
    setQuery("");
    setDialogOpen(true);
  }

  function handleDialogOpenChange(next: boolean) {
    if (!next) {
      // Dropping a cancelled draft avoids a stale URL on the next open.
      setError(null);
      setQuery("");
      setUrl("");
      setTitle("");
    }
    setDialogOpen(next);
  }

  async function handleAttach(link: LinkBookmark) {
    if (!uid) return;
    setError(null);
    setSaving(true);
    updateLinks((items) => items.map((item) => (item.id === link.id ? { ...item, ...patch } : item)));
    try {
      await updateLink(uid, link.id, patch);
      toast.success("Added to this step's resources");
      setDialogOpen(false);
    } catch {
      updateLinks((items) => items.map((item) => (item.id === link.id ? { ...item, roadmapId: link.roadmapId ?? null, stepId: link.stepId ?? null } : item)));
      setError("Couldn't attach that link.");
      toast.error("Couldn't attach that link.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (!uid || saving) return;
    setError(null);
    if (!sanitizeUrl(url)) {
      setError("Enter a valid http or https URL (javascript:, data: and file: links are not allowed).");
      return;
    }
    setSaving(true);
    try {
      const outcome = await addLink(uid, { url, title: title.trim(), ...patch }, { source: "manual", existing: links ?? [], existingCount: links?.length });
      if (outcome.status === "duplicate") {
        // Already saved: attach that existing link to this step instead of saving twice.
        await updateLink(uid, outcome.existing.id, patch);
        updateLinks((items) => items.map((item) => (item.id === outcome.existing.id ? { ...item, ...patch } : item)));
        toast.success("Already saved — linked it to this step");
        setDialogOpen(false);
        setUrl("");
        setTitle("");
        return;
      }
      if (outcome.status === "invalid") {
        setError(outcome.errors[0] ?? "Check the link fields.");
        return;
      }
      if (outcome.status === "limit") {
        setError("You have reached the limit of 500 saved links.");
        return;
      }
      updateLinks((items) => [outcome.link, ...items]);
      toast.success("Link saved to this step");
      setDialogOpen(false);
      setUrl("");
      setTitle("");
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : "Couldn't save this link.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDetach(link: LinkBookmark) {
    if (!uid) return;
    updateLinks((items) => items.map((item) => (item.id === link.id ? { ...item, roadmapId: null, stepId: null } : item)));
    try {
      await updateLink(uid, link.id, { roadmapId: null, stepId: null });
    } catch {
      updateLinks((items) => items.map((item) => (item.id === link.id ? { ...item, roadmapId: link.roadmapId ?? null, stepId: link.stepId ?? null } : item)));
      toast.error("Couldn't remove the link from this step.");
    }
  }

  return (
    <div className="space-y-2">
      {links === null ? (
        <p className="text-xs text-muted-foreground">Loading saved links…</p>
      ) : attached.length === 0 ? (
        <p className="text-xs text-muted-foreground">No saved links on this step yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {attached.map((link) => {
            const href = safeOpenHref(link.url);
            return (
              <li key={link.id} className="flex items-center gap-2 rounded-md border border-border bg-muted/30 px-2 py-1.5 text-xs">
                <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-secondary text-[11px] font-semibold">
                  {letterAvatar(link.url)}
                </span>
                <span className="min-w-0 flex-1">
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="block truncate font-medium hover:underline">{link.title}</a>
                  ) : (
                    <span className="block truncate font-medium">{link.title}</span>
                  )}
                  <span className="block truncate text-muted-foreground">{domainOf(link.url)}</span>
                </span>
                <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0 sm:h-8 sm:w-8" aria-label={`Remove ${link.title} from this step`} onClick={() => void handleDetach(link)}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" className="h-10 text-xs sm:h-8" onClick={() => openDialog("new")} disabled={links === null}>
          <Link2 className="mr-1 h-3.5 w-3.5" /> Add link
        </Button>
        <Button size="sm" variant="ghost" className="h-10 text-xs sm:h-8" onClick={() => openDialog("pick")} disabled={!links || links.length === 0}>
          Pick from Saved
        </Button>
      </div>

      <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
        <DialogContent className="max-h-[92vh] w-[calc(100vw-1rem)] max-w-lg overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-lg">Add a link to &ldquo;{step.title}&rdquo;</DialogTitle>
            <DialogDescription>Pick a link you already saved, or save a new web page for this step.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1 text-sm">
            <button type="button" aria-pressed={mode === "pick"} onClick={() => { setMode("pick"); setError(null); }} className={`h-10 rounded-md font-medium sm:h-8 ${mode === "pick" ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
              Pick from Saved
            </button>
            <button type="button" aria-pressed={mode === "new"} onClick={() => { setMode("new"); setError(null); }} className={`h-10 rounded-md font-medium sm:h-8 ${mode === "new" ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
              New link
            </button>
          </div>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

          {mode === "pick" ? (
            <div className="space-y-2">
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search saved links" aria-label="Search saved links" />
              {pickable.length === 0 ? (
                <p className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">
                  {attached.length > 0 && links && links.length === attached.length
                    ? "Every saved link is already on this step. Use “New link” to save another page."
                    : "No saved links match. Use “New link” to save a new web page."}
                </p>
              ) : (
                <ul className="max-h-64 space-y-1 overflow-y-auto">
                  {pickable.map((link) => (
                    <li key={link.id}>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleAttach(link)}
                        className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary disabled:opacity-50"
                      >
                        <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-secondary text-[11px] font-semibold">{letterAvatar(link.url)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{link.title}</span>
                          <span className="block truncate text-xs text-muted-foreground">{domainOf(link.url)}</span>
                        </span>
                        <Plus className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <form className="space-y-3" onSubmit={(event) => void handleCreate(event)} noValidate>
              <label className="block space-y-1 text-sm">
                <span className="font-medium">URL</span>
                <Input value={url} onChange={(event) => { setUrl(event.target.value); setError(null); }} placeholder="https://example.com/docs" inputMode="url" autoComplete="off" autoFocus />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Title</span>
                <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Optional — uses the URL when empty" maxLength={MAX_TITLE_LENGTH} />
              </label>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={() => handleDialogOpenChange(false)}>Cancel</Button>
                <Button type="submit" loading={saving} loadingText="Saving…">Save and attach</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
