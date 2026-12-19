"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { addLink, updateLink, type LinkUpdate } from "@/lib/firestore/links";
import {
  MAX_FOLDER_LENGTH, MAX_LINKS, MAX_NOTE_LENGTH, MAX_TAG_LENGTH, MAX_TAGS, MAX_TITLE_LENGTH,
  parseTagList, safeOpenHref, sanitizeUrl, validateLinkInput,
} from "@/lib/links";
import type { LinkBookmark } from "@/types";

export interface AddLinkPrefill {
  url?: string;
  title?: string;
  note?: string;
  tags?: string[];
  folder?: string;
}

export type AddLinkSavedOutcome =
  | { isNew: true; link: LinkBookmark }
  | {
      isNew: false;
      link: Pick<LinkBookmark, "id" | "title" | "note" | "tags" | "folder">;
    };

/**
 * "Add link" dialog (v13.2 BK4/BK5): URL + optional title, note, folder, tags.
 * Also edits an existing link: the URL field is read-only in edit mode because
 * `url` / `urlKey` are immutable (delete and re-add to change it).
 * A duplicate URL shows "Already saved · Open" instead of writing twice.
 */
export function AddLinkDialog({
  open,
  onOpenChange,
  uid,
  existing,
  editLink,
  prefill,
  lockStep,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uid: string | undefined;
  /** The loaded list, for the duplicate check and the 500 cap. */
  existing: Array<Pick<LinkBookmark, "id" | "url" | "urlKey" | "title">>;
  /** When set, the dialog edits this link instead of adding one. */
  editLink?: Pick<LinkBookmark, "id" | "url" | "title" | "note" | "tags" | "folder"> | null;
  prefill?: AddLinkPrefill;
  /** Step link to attach to the new link (from the step drawer). */
  lockStep?: { roadmapId: string; stepId: string } | null;
  onSaved: (outcome: AddLinkSavedOutcome) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-1rem)] max-w-lg overflow-y-auto p-4 sm:p-6">
        {open && (
          <AddLinkForm
            key={editLink?.id ?? "new"}
            onOpenChange={onOpenChange}
            uid={uid}
            existing={existing}
            editLink={editLink ?? null}
            prefill={prefill}
            lockStep={lockStep ?? null}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function AddLinkForm({
  onOpenChange,
  uid,
  existing,
  editLink,
  prefill,
  lockStep,
  onSaved,
}: {
  onOpenChange: (open: boolean) => void;
  uid: string | undefined;
  existing: Array<Pick<LinkBookmark, "id" | "url" | "urlKey" | "title">>;
  editLink: Pick<LinkBookmark, "id" | "url" | "title" | "note" | "tags" | "folder"> | null;
  prefill?: AddLinkPrefill;
  lockStep: { roadmapId: string; stepId: string } | null;
  onSaved: (outcome: AddLinkSavedOutcome) => void;
}) {
  const [url, setUrl] = React.useState(editLink ? editLink.url : prefill?.url ?? "");
  const [title, setTitle] = React.useState(editLink ? editLink.title : prefill?.title ?? "");
  const [note, setNote] = React.useState(editLink ? editLink.note ?? "" : prefill?.note ?? "");
  const [folder, setFolder] = React.useState(editLink ? editLink.folder ?? "" : prefill?.folder ?? "");
  const [tagsText, setTagsText] = React.useState(
    (editLink ? editLink.tags ?? [] : prefill?.tags ?? []).join(", ")
  );
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [duplicate, setDuplicate] = React.useState<Pick<LinkBookmark, "id" | "url" | "title"> | null>(null);

  const editing = !!editLink;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!uid || saving) return;
    setError(null);
    setDuplicate(null);
    setSaving(true);
    try {
      const folderClean = folder.trim().slice(0, MAX_FOLDER_LENGTH);
      const tags = parseTagList(tagsText);
      if (editing && editLink) {
        const checked = validateLinkInput(
          {
            url: editLink.url,
            title: title.trim(),
            note: note.trim(),
            tags,
            folder: folderClean,
          },
          { requireTitle: true }
        );
        if (!checked.ok) {
          setError(checked.errors[0] ?? "Check the link fields.");
          return;
        }
        const patch: LinkUpdate = {
          title: checked.value.title,
          note: checked.value.note || null,
          tags: checked.value.tags,
          folder: checked.value.folder || null,
        };
        await updateLink(uid, editLink.id, patch);
        onSaved({
          isNew: false,
          link: {
            id: editLink.id,
            title: patch.title ?? editLink.title,
            note: patch.note ?? null,
            tags: patch.tags ?? [],
            folder: patch.folder ?? null,
          },
        });
        toast.success("Link updated");
        onOpenChange(false);
        return;
      }

      if (existing.length >= MAX_LINKS) {
        setError(`You have reached the limit of ${MAX_LINKS} saved links.`);
        return;
      }
      if (!sanitizeUrl(url)) {
        setError("Enter a valid http or https URL (javascript:, data: and file: links are not allowed).");
        return;
      }
      const outcome = await addLink(
        uid,
        {
          url,
          title: title.trim(),
          note: note.trim(),
          tags,
          folder: folderClean,
          ...(lockStep ? { roadmapId: lockStep.roadmapId, stepId: lockStep.stepId } : {}),
        },
        { source: "manual", existing, existingCount: existing.length },
      );
      if (outcome.status === "invalid") {
        setError(outcome.errors[0] ?? "Check the link fields.");
        return;
      }
      if (outcome.status === "duplicate") {
        setDuplicate({ id: outcome.existing.id, url: outcome.existing.url, title: outcome.existing.title });
        return;
      }
      if (outcome.status === "limit") {
        setError(`You have reached the limit of ${MAX_LINKS} saved links.`);
        return;
      }
      onSaved({ link: outcome.link, isNew: true });
      toast.success("Link saved");
      onOpenChange(false);
    } catch (caught) {
      const message = caught instanceof Error && caught.message ? caught.message : "Couldn't save this link. Try again.";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-display text-lg">{editing ? "Edit link" : "Add link"}</DialogTitle>
        <DialogDescription>
          {editing
            ? "The URL cannot be changed. Delete the link and add it again if it points to a different page."
            : "Save a web page to read later. Study Lamp stores only the URL, title and what you type — it does not fetch the page."}
        </DialogDescription>
      </DialogHeader>
      <form className="space-y-3" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">URL</span>
          <Input
            value={url}
            onChange={(event) => { setUrl(event.target.value); setDuplicate(null); setError(null); }}
            placeholder="https://example.com/article"
            inputMode="url"
            autoComplete="off"
            readOnly={editing}
            aria-readonly={editing}
            className={editing ? "bg-muted text-muted-foreground" : ""}
            autoFocus={!editing}
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Title</span>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Optional — uses the URL when empty"
            maxLength={MAX_TITLE_LENGTH}
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Note</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Why is this useful? (optional)"
            maxLength={MAX_NOTE_LENGTH}
            rows={2}
            className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Folder</span>
            <Input
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              placeholder="e.g. Reading"
              maxLength={MAX_FOLDER_LENGTH}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Tags</span>
            <Input
              value={tagsText}
              onChange={(event) => setTagsText(event.target.value)}
              placeholder={`Up to ${MAX_TAGS}, comma separated`}
              maxLength={MAX_TAGS * (MAX_TAG_LENGTH + 2)}
            />
          </label>
        </div>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {duplicate && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent/40 bg-accent/5 p-2.5 text-sm" role="status">
            <span className="min-w-0">
              <span className="font-medium">Already saved</span>
              <span className="block truncate text-muted-foreground">{duplicate.title}</span>
            </span>
            <Button asChild size="sm" variant="outline">
              <Link href={safeOpenHref(duplicate.url) ?? "#"} target="_blank" rel="noopener noreferrer">
                Open <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" loading={saving} loadingText="Saving…">{editing ? "Save changes" : "Save link"}</Button>
        </div>
      </form>
    </>
  );
}
