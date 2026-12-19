"use client";

import * as React from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { parseBookmarksHtml, type ParsedBookmark } from "@/lib/bookmarksHtml";
import { planBookmarkImport } from "@/lib/bookmarkImport";
import { MAX_LINKS, normalizeUrl } from "@/lib/links";
import { addLinksInBatches } from "@/lib/firestore/links";
import type { LinkBookmark } from "@/types";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

/**
 * "Import from browser" (v13.2 BK6): accepts the HTML export every browser can
 * produce (Chrome, Edge, Firefox, Safari). Parsing happens in the browser
 * with a pure scanner; nothing is uploaded. The preview shows new /
 * duplicate / invalid counts and lets the student tick folders to include.
 * Writes happen in batches of 400, never past the 500-link cap.
 */
export function ImportBookmarksDialog({
  open,
  onOpenChange,
  uid,
  existing,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uid: string | undefined;
  existing: Array<Pick<LinkBookmark, "id" | "url" | "urlKey" | "title">>;
  onImported: (created: LinkBookmark[]) => void;
}) {
  const [entries, setEntries] = React.useState<ParsedBookmark[] | null>(null);
  const [fileName, setFileName] = React.useState<string>("");
  const [selectedFolders, setSelectedFolders] = React.useState<Set<string>>(new Set());
  const [error, setError] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const existingKeys = React.useMemo(() => new Set(existing.map((link) => link.urlKey || normalizeUrl(link.url))), [existing]);
  const plan = React.useMemo(
    () => (entries ? planBookmarkImport(entries, { folders: Array.from(selectedFolders), existingCount: existing.length, existingKeys }) : null),
    [entries, selectedFolders, existing.length, existingKeys],
  );

  function reset() {
    setEntries(null);
    setFileName("");
    setSelectedFolders(new Set());
    setError(null);
    setImporting(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  function handleOpenChange(next: boolean) {
    if (!next && importing) return;
    onOpenChange(next);
    if (!next) reset();
  }

  function clearFileInput() {
    if (inputRef.current) inputRef.current.value = "";
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    // Picking a new file replaces the old preview, even if the new file is rejected.
    setError(null);
    setEntries(null);
    setFileName("");
    setSelectedFolders(new Set());
    if (file.size > MAX_FILE_BYTES) {
      setError("That file is larger than 10 MB. Export only the folders you need and try again.");
      clearFileInput();
      return;
    }
    try {
      const html = await file.text();
      const parsed = parseBookmarksHtml(html);
      if (parsed.length === 0) {
        setError("No bookmarks were found in that file. Export bookmarks as HTML from your browser and pick the file here.");
        clearFileInput();
        return;
      }
      const folders = new Set(parsed.map((entry) => entry.folder.trim()));
      setEntries(parsed);
      setFileName(file.name);
      setSelectedFolders(folders);
    } catch {
      setError("Couldn't read that file. Pick the bookmark HTML export from your browser.");
      clearFileInput();
    }
  }

  function toggleFolder(name: string, checked: boolean) {
    setSelectedFolders((current) => {
      const next = new Set(current);
      if (checked) next.add(name);
      else next.delete(name);
      return next;
    });
  }

  async function handleImport() {
    if (!uid || !plan || plan.items.length === 0 || importing) return;
    setImporting(true);
    try {
      const created = await addLinksInBatches(
        uid,
        plan.items.map((item) => ({
          url: item.url,
          title: item.title,
          folder: item.folder,
          addDate: item.addDate,
        })),
        existingKeys,
      );
      onImported(created);
      const cappedNote = plan.cappedCount > 0 ? ` ${plan.cappedCount} more were skipped at the ${MAX_LINKS}-link limit.` : "";
      toast.success(`Imported ${created.length} link${created.length === 1 ? "" : "s"}.${cappedNote}`);
      reset();
      onOpenChange(false);
    } catch (caught) {
      // Keep the file and folder selection so the import can be retried.
      const message = caught instanceof Error && caught.message ? caught.message : "Import failed. Nothing was saved — try again.";
      setError(message);
      toast.error(message);
    } finally {
      setImporting(false);
    }
  }

  const allFoldersSelected = !!plan && plan.preview.folders.length > 0 && plan.preview.folders.every((folder) => selectedFolders.has(folder.name));
  const selectedFolderCount = plan ? plan.preview.folders.filter((folder) => selectedFolders.has(folder.name)).length : 0;
  const cappedAtLimit = !!plan && plan.cappedCount > 0;
  const fillsLimit = !!plan && !cappedAtLimit && plan.items.length > 0 && existing.length + plan.items.length >= MAX_LINKS;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-1rem)] max-w-xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Import from browser</DialogTitle>
          <DialogDescription>
            Pick the HTML bookmark export from Chrome, Edge, Firefox or Safari. The file is read in your browser and
            nothing is uploaded. Only http(s) links are imported.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <input
              ref={inputRef}
              type="file"
              accept=".html,.htm,text/html"
              className="sr-only"
              id="bookmark-import-file"
              onChange={(event) => void handleFile(event.target.files?.[0])}
              disabled={importing}
            />
            <label
              htmlFor="bookmark-import-file"
              className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 px-4 py-3 text-sm font-medium transition-colors hover:bg-secondary ${importing ? "pointer-events-none opacity-60" : ""}`}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {fileName ? `Loaded ${fileName} — choose another file` : "Choose bookmark HTML file"}
            </label>
          </div>

          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

          {plan && entries && (
            <>
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">Whole file</p>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-md border border-border p-2">
                    <div className="text-lg font-semibold tabular-nums">{plan.preview.newCount}</div>
                    <div className="text-xs text-muted-foreground">New</div>
                  </div>
                  <div className="rounded-md border border-border p-2">
                    <div className="text-lg font-semibold tabular-nums">{plan.preview.duplicateCount}</div>
                    <div className="text-xs text-muted-foreground">Duplicates</div>
                  </div>
                  <div className="rounded-md border border-border p-2">
                    <div className="text-lg font-semibold tabular-nums">{plan.preview.invalidCount}</div>
                    <div className="text-xs text-muted-foreground">Invalid</div>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Folders to include</h3>
                  {plan.preview.folders.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => setSelectedFolders(allFoldersSelected ? new Set() : new Set(plan.preview.folders.map((folder) => folder.name)))}
                    >
                      {allFoldersSelected ? "Clear all" : "Select all"}
                    </Button>
                  )}
                </div>
                <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border p-1.5">
                  {plan.preview.folders.map((folder) => {
                    const label = folder.name || "Top level (no folder)";
                    const checkboxId = `import-folder-${folder.name || "__root"}`;
                    return (
                      <label key={folder.name} htmlFor={checkboxId} className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-secondary">
                        <Checkbox
                          id={checkboxId}
                          checked={selectedFolders.has(folder.name)}
                          onCheckedChange={(checked) => toggleFolder(folder.name, checked === true)}
                          disabled={importing}
                        />
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {folder.newCount} new · {folder.duplicateCount} dup · {folder.invalidCount} invalid
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {plan && selectedFolderCount > 0 && (
                <p className="text-xs text-muted-foreground" role="status">
                  Selected {selectedFolderCount} folder{selectedFolderCount === 1 ? "" : "s"}: {plan.selected.newCount} new · {plan.selected.duplicateCount} duplicate{plan.selected.duplicateCount === 1 ? "" : "s"} · {plan.selected.invalidCount} invalid.
                </p>
              )}
              {plan && selectedFolderCount === 0 && (
                <p className="text-xs text-muted-foreground" role="status">Tick at least one folder to import.</p>
              )}

              {cappedAtLimit && plan && (
                <p className="rounded-md border border-accent/40 bg-accent/5 p-2.5 text-xs">
                  {plan.items.length > 0
                    ? `Only ${plan.items.length} link${plan.items.length === 1 ? "" : "s"} can be added: the limit is ${MAX_LINKS} saved links (you have ${existing.length}). ${plan.cappedCount} selected new link${plan.cappedCount === 1 ? "" : "s"} will be skipped.`
                    : `You have reached the ${MAX_LINKS}-link limit (you have ${existing.length}). ${plan.cappedCount} selected new link${plan.cappedCount === 1 ? "" : "s"} will be skipped — delete some links first.`}
                </p>
              )}
              {fillsLimit && (
                <p className="rounded-md border border-accent/40 bg-accent/5 p-2.5 text-xs">
                  You have {existing.length} of {MAX_LINKS} links — this import fills the limit.
                </p>
              )}
            </>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={importing}>Cancel</Button>
          <Button
            type="button"
            onClick={() => void handleImport()}
            disabled={!plan || plan.items.length === 0}
            loading={importing}
            loadingText="Importing…"
          >
            {plan && plan.items.length > 0 ? `Import ${plan.items.length} link${plan.items.length === 1 ? "" : "s"}` : "Import"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
