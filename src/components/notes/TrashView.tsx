"use client";

import * as React from "react";
import { useNotesStore } from "./notesStore";
import { useConnectivity } from "@/hooks/useConnectivity";
import { effectiveParents, getSubtreeIds } from "@/lib/notes/tree";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AppTooltip } from "@/components/ui/tooltip";
import { FileText, RotateCcw, Star, Trash, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { NotePageMeta } from "@/types";

export function TrashView({ uid }: { uid: string }) {
  const {
    pages,
    meta,
    restorePage,
    hardDeletePages,
    emptyTrash,
  } = useNotesStore();
  const { isOffline } = useConnectivity();
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<NotePageMeta | null>(null);
  const [confirmEmpty, setConfirmEmpty] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const parents = React.useMemo(() => effectiveParents(pages), [pages]);
  const trashedRoots = React.useMemo(
    () =>
      pages
        .filter((page) => page.status === "trashed" && !(parents.get(page.id) && pages.find((item) => item.id === parents.get(page.id))?.status === "trashed"))
        .sort((a, b) => (b.deletedAt?.toMillis() ?? 0) - (a.deletedAt?.toMillis() ?? 0)),
    [pages, parents]
  );
  const trashedCount = pages.filter((page) => page.status === "trashed").length;
  const titleOf = (page: NotePageMeta) => meta.get(page.id)?.title ?? "Encrypted page";

  const handleRestore = async (pageId: string) => {
    try {
      await restorePage(uid, pageId);
      toast.success("Page restored");
    } catch {
      // the store already showed the error; never claim success
    }
  };

  const handleHardDelete = async () => {
    if (!confirmDelete) return;
    const ids = getSubtreeIds(pages, confirmDelete.id);
    setBusy(true);
    setDeletingId(confirmDelete.id);
    try {
      await hardDeletePages(uid, ids);
      toast.success(`Permanently deleted ${ids.length} page${ids.length === 1 ? "" : "s"}`);
      setConfirmDelete(null);
    } catch {
      // store showed the error
    } finally {
      setBusy(false);
      setDeletingId(null);
    }
  };

  const handleEmpty = async () => {
    setBusy(true);
    try {
      await emptyTrash(uid);
      toast.success("Trash emptied");
      setConfirmEmpty(false);
    } catch {
      // store showed the error
    } finally {
      setBusy(false);
    }
  };

  if (trashedRoots.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-muted-foreground/50">
        <Trash2 className="mb-2 h-12 w-12 opacity-30" />
        <p className="text-sm">Trash is empty</p>
        <p className="mt-1 text-xs">Deleted pages are removed after 30 days</p>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-2">
      <div className="mb-3 flex items-center justify-between px-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {trashedCount} page{trashedCount === 1 ? "" : "s"} in trash
        </span>
        <AppTooltip label={isOffline ? "Permanent delete needs an internet connection" : "Empty trash"} touch={isOffline}>
          <span className="inline-flex">
            <button
              type="button"
              disabled={isOffline}
              onClick={() => setConfirmEmpty(true)}
              className="cursor-pointer rounded px-2 py-1 text-xs text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Empty trash
            </button>
          </span>
        </AppTooltip>
      </div>
      {trashedRoots.map((page) => {
        const descendants = getSubtreeIds(pages, page.id).length - 1;
        return (
          <div
            key={page.id}
            className={cn(
              "flex items-center gap-2 rounded-md px-2 py-2 transition-colors hover:bg-secondary",
              deletingId === page.id && "opacity-50"
            )}
          >
            <FileText className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{titleOf(page)}</p>
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{page.deletedAt ? new Date(page.deletedAt.toMillis()).toLocaleDateString() : "Unknown date"}</span>
                {descendants > 0 && <span>+ {descendants} inside</span>}
                {page.isFavorite && <Star className="h-3 w-3 text-yellow-500" />}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <AppTooltip label="Restore">
                <button
                  type="button"
                  onClick={() => void handleRestore(page.id)}
                  disabled={deletingId === page.id}
                  className="cursor-pointer rounded p-1.5 text-green-500 transition-colors hover:bg-green-500/10 disabled:opacity-50"
                  aria-label={`Restore ${titleOf(page)}`}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </AppTooltip>
              <AppTooltip label={isOffline ? "Permanent delete needs an internet connection" : "Delete permanently"} touch={isOffline}>
                <span className="inline-flex">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(page)}
                    disabled={deletingId === page.id || isOffline}
                    className="cursor-pointer rounded p-1.5 text-red-500 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label={`Delete ${titleOf(page)} permanently`}
                  >
                    <Trash className="h-3.5 w-3.5" />
                  </button>
                </span>
              </AppTooltip>
            </div>
          </div>
        );
      })}

      <Dialog open={Boolean(confirmDelete)} onOpenChange={(open) => { if (!open && !busy) setConfirmDelete(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete permanently?</DialogTitle>
            <DialogDescription>
              {confirmDelete
                ? `“${titleOf(confirmDelete)}” and ${getSubtreeIds(pages, confirmDelete.id).length - 1} subpage(s) will be removed from your account and Google Drive. This cannot be undone.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)} disabled={busy}>Cancel</Button>
            <Button variant="destructive" onClick={() => void handleHardDelete()} disabled={busy}>Delete forever</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmEmpty} onOpenChange={(open) => { if (!open && !busy) setConfirmEmpty(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Empty Trash?</DialogTitle>
            <DialogDescription>
              All {trashedCount} trashed page{trashedCount === 1 ? "" : "s"} and their subpages will be deleted permanently.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmEmpty(false)} disabled={busy}>Cancel</Button>
            <Button variant="destructive" onClick={() => void handleEmpty()} disabled={busy}>Empty Trash</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
