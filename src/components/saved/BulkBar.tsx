"use client";

import * as React from "react";
import { FolderInput, Pin, PinOff, Tag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Category } from "@/types";

type SheetKind = "category" | "tag" | null;
const NONE_VALUE = "__none__";

/**
 * Bulk action bar. On desktop it sticks to the top of the list; on phones it
 * sticks to the bottom and Category / Tag / Delete open bottom sheets.
 * Selection is kept to visible filtered links by LinksTab (B3), and the
 * destructive action goes through useLinkActions' confirmation (B4).
 */
export function BulkBar({
  selectedIds,
  selectedCount,
  renderedCount,
  allRenderedSelected,
  allSelectedPinned,
  categories,
  busy,
  onSelectAllRendered,
  onClearSelection,
  onPinSelected,
  onMoveToCategory,
  onAddTag,
  onDelete,
}: {
  selectedIds: string[];
  selectedCount: number;
  renderedCount: number;
  allRenderedSelected: boolean;
  allSelectedPinned: boolean;
  categories: Category[];
  busy: boolean;
  onSelectAllRendered: () => void;
  onClearSelection: () => void;
  onPinSelected: (ids: string[], pinned: boolean) => void;
  onMoveToCategory: (ids: string[], categoryId: string | null) => void;
  onAddTag: (tag: string) => void;
  onDelete: (ids: string[]) => void;
}) {
  const [sheet, setSheet] = React.useState<SheetKind>(null);
  const [bulkTag, setBulkTag] = React.useState("");
  const [sheetTag, setSheetTag] = React.useState("");
  // Uncontrolled Select is remounted after each pick so it returns to its placeholder.
  const [categoryPickKey, setCategoryPickKey] = React.useState(0);

  const sortedCategories = React.useMemo(
    () => [...categories].sort((a, b) => a.name.localeCompare(b.name)),
    [categories],
  );

  function move(ids: string[], categoryId: string | null) {
    onMoveToCategory(ids, categoryId);
    setSheet(null);
  }

  function addTag(raw: string) {
    const clean = raw.trim();
    if (!clean) return;
    onAddTag(clean);
    setBulkTag("");
    setSheetTag("");
    setSheet(null);
  }

  if (selectedCount === 0) return null;

  return (
    <>
      {/* Desktop / tablet bar */}
      <div className="sticky top-[calc(var(--page-header-h,0.75rem)-0.75rem)] z-20 hidden flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-card p-2 shadow-sm sm:flex">
        <span className="text-sm font-medium" role="status" aria-live="polite">
          {selectedCount} selected
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={allRenderedSelected ? onClearSelection : onSelectAllRendered}>
          {allRenderedSelected ? "Clear selection" : `Select all shown (${renderedCount})`}
        </Button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select
            key={categoryPickKey}
            disabled={busy}
            onValueChange={(value) => {
              setCategoryPickKey((current) => current + 1);
              move(selectedIds, value === NONE_VALUE ? null : value);
            }}
          >
            <SelectTrigger className="w-44" aria-label="Move selected links to category">
              <SelectValue placeholder="Move to category…" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE_VALUE}>Remove category (Uncategorized)</SelectItem>
              {sortedCategories.map((category) => (
                <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={bulkTag}
            onChange={(event) => setBulkTag(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addTag(bulkTag);
              }
            }}
            placeholder="Add tag"
            className="w-32"
            aria-label="Tag to add to selected links"
            maxLength={30}
          />
          <Button type="button" variant="outline" size="sm" disabled={!bulkTag.trim() || busy} onClick={() => addTag(bulkTag)}>
            <Tag /> Tag
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => onPinSelected(selectedIds, !allSelectedPinned)}
          >
            {allSelectedPinned ? <PinOff /> : <Pin />} {allSelectedPinned ? "Unpin" : "Pin"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-destructive"
            disabled={busy}
            onClick={() => onDelete(selectedIds)}
          >
            <Trash2 /> Delete
          </Button>
        </div>
      </div>

      {/* Phone bar: fixed to the bottom with sheets */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-primary/30 bg-card p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(0,0,0,0.12)] sm:hidden">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-medium" role="status" aria-live="polite">
            {selectedCount} selected
          </span>
          <div className="flex items-center gap-1">
            {!allRenderedSelected && (
              <Button type="button" variant="ghost" size="sm" onClick={onSelectAllRendered}>
                Select all shown ({renderedCount})
              </Button>
            )}
            <Button type="button" variant="ghost" size="sm" onClick={onClearSelection}>Clear</Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5 min-[400px]:grid-cols-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onPinSelected(selectedIds, !allSelectedPinned)}
            disabled={busy}
          >
            {allSelectedPinned ? <PinOff /> : <Pin />} {allSelectedPinned ? "Unpin" : "Pin"}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setSheet("category")} disabled={busy}>
            <FolderInput /> Category
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setSheet("tag")} disabled={busy}>
            <Tag /> Tag
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-destructive"
            onClick={() => onDelete(selectedIds)}
            disabled={busy}
          >
            <Trash2 /> Delete
          </Button>
        </div>
      </div>

      <Dialog open={sheet !== null} onOpenChange={(next) => { if (!next) setSheet(null); }}>
        <DialogContent className="fixed inset-x-0 bottom-0 left-0 top-auto z-50 max-h-[85dvh] w-full max-w-none translate-x-0 translate-y-0 gap-3 rounded-b-none rounded-t-xl border-x-0 border-b-0 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {sheet === "category" && (
            <>
              <DialogHeader>
                <DialogTitle className="font-display text-base">Move {selectedCount} link{selectedCount === 1 ? "" : "s"} to category</DialogTitle>
                <DialogDescription>Pick a category, or remove the category.</DialogDescription>
              </DialogHeader>
              <div className="-mx-1 max-h-[55dvh] space-y-0.5 overflow-y-auto px-1">
                <button
                  type="button"
                  onClick={() => move(selectedIds, null)}
                  className="flex min-h-(--control-h) w-full items-center rounded-md px-2 text-left text-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Remove category (Uncategorized)
                </button>
                {sortedCategories.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => move(selectedIds, category.id)}
                    className="flex min-h-(--control-h) w-full items-center rounded-md px-2 text-left text-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate">{category.name}</span>
                  </button>
                ))}
                {sortedCategories.length === 0 && (
                  <p className="px-2 py-2 text-xs text-muted-foreground">
                    No categories yet. Create one from Edit link or a single link&apos;s menu.
                  </p>
                )}
              </div>
              <Button type="button" variant="outline" onClick={() => setSheet(null)}>Cancel</Button>
            </>
          )}

          {sheet === "tag" && (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                addTag(sheetTag);
              }}
            >
              <DialogHeader>
                <DialogTitle className="font-display text-base">Add a tag to {selectedCount} link{selectedCount === 1 ? "" : "s"}</DialogTitle>
                <DialogDescription>
                  Links that already have 5 tags are skipped and counted in the result.
                </DialogDescription>
              </DialogHeader>
              <Input
                value={sheetTag}
                onChange={(event) => setSheetTag(event.target.value)}
                placeholder="Tag name"
                aria-label="Tag to add to selected links"
                autoFocus
                maxLength={30}
              />
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="flex-1" onClick={() => setSheet(null)}>Cancel</Button>
                <Button type="submit" className="flex-1" disabled={!sheetTag.trim() || busy}>Add tag</Button>
              </div>
            </form>
          )}

        </DialogContent>
      </Dialog>
    </>
  );
}
