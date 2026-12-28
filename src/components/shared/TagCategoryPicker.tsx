"use client";

import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { listCategories, listTags, createCategoryIfMissing, createTagIfMissing, deleteCategory, updateCategory } from "@/lib/firestore/categoriesTags";
import type { Category, Tag } from "@/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm, usePromptText } from "@/components/ui/confirm-provider";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Check, ChevronDown, Pencil, Trash2, X } from "lucide-react";
import { splitChipsForDisplay, tagFilterSummary } from "@/lib/tagFilterSummary";
import { SuggestTaxonomy } from "@/components/ai/SuggestTaxonomy";

export function TagCategoryPicker({
  userId, categoryId, tagIds, onCategoryChange, onTagsChange, suggestFrom,
}: {
  userId: string;
  /** When given, offers AI category and tag suggestions for this item. */
  suggestFrom?: { title: string; description?: string };
  categoryId?: string | null;
  tagIds: string[];
  onCategoryChange: (value: string | null) => void;
  onTagsChange: (value: string[]) => void;
}) {
  const confirm = useConfirm();
  const promptText = usePromptText();
  const pickerRef = React.useRef<HTMLDivElement>(null);
  const [categories, setCategories] = React.useState<Category[]>([]);
  const [tags, setTags] = React.useState<Tag[]>([]);
  const [categoryQuery, setCategoryQuery] = React.useState("");
  const [tagQuery, setTagQuery] = React.useState("");
  const [categoryOpen, setCategoryOpen] = React.useState(false);
  const [tagOpen, setTagOpen] = React.useState(false);

  React.useEffect(() => {
    Promise.all([listCategories(userId), listTags()]).then(([nextCategories, nextTags]) => {
      setCategories(nextCategories);
      setTags(nextTags);
    }).catch(() => {});
  }, [userId]);

  React.useEffect(() => {
    function closeOnOutsidePointer(event: PointerEvent) {
      if (!pickerRef.current?.contains(event.target as Node)) {
        setCategoryOpen(false);
        setTagOpen(false);
      }
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, []);

  const selectedTags = tags.filter((tag) => tagIds.includes(tag.id));
  const normalizedCategoryQuery = categoryQuery.trim().toLowerCase();
  const normalizedTagQuery = tagQuery.trim().toLowerCase();
  const categoryMatches = categories.filter((category) => category.name.toLowerCase().includes(normalizedCategoryQuery));
  const tagMatches = tags.filter((tag) => tag.name.toLowerCase().includes(normalizedTagQuery));
  const exactCategoryMatch = categories.some((category) => category.name.trim().toLowerCase() === normalizedCategoryQuery);
  const exactTagMatch = tags.some((tag) => tag.name.trim().toLowerCase() === normalizedTagQuery);

  const selectedCategory = categories.find((category) => category.id === categoryId);

  async function addCategory(name: string) {
    const id = await createCategoryIfMissing(name, userId);
    const nextCategories = await listCategories(userId);
    setCategories(nextCategories);
    onCategoryChange(id);
    setCategoryQuery("");
    setCategoryOpen(false);
  }

  async function editCategory(category: Category) {
    const nextName = (await promptText({
      title: "Rename category",
      defaultValue: category.name,
      confirmLabel: "Rename",
      tone: "neutral",
    }))?.trim();
    if (!nextName || nextName === category.name) return;
    try {
      await updateCategory(userId, category.id, nextName);
      setCategories(await listCategories(userId));
    } catch (error: unknown) {
      toast.error(error instanceof Error && error.message ? error.message : "Unable to rename category.");
    }
  }

  async function removeCategory(category: Category) {
    if (!(await confirm({
      title: "Delete category?",
      description: `Delete category "${category.name}"? Existing videos and playlists will keep their category ID.`,
      confirmLabel: "Delete",
      tone: "danger",
    }))) return;
    await deleteCategory(userId, category.id);
    if (category.id === categoryId) onCategoryChange(null);
    setCategories((current) => current.filter((item) => item.id !== category.id));
  }

  async function addTag(name: string) {
    const id = await createTagIfMissing(name, userId);
    const nextTags = await listTags();
    setTags(nextTags);
    if (!tagIds.includes(id)) onTagsChange([...tagIds, id]);
    setTagQuery("");
    setTagOpen(false);
  }

  return (
    <div ref={pickerRef} className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
      {suggestFrom && (
        <SuggestTaxonomy
          title={suggestFrom.title}
          description={suggestFrom.description}
          categoryNames={categories.map((category) => category.name)}
          tagNames={tags.map((tag) => tag.name)}
          selectedCategory={selectedCategory?.name}
          selectedTags={selectedTags.map((tag) => tag.name)}
          onPickCategory={addCategory}
          onPickTag={addTag}
        />
      )}
      <div className="space-y-1.5">
        <Label>Category (optional)</Label>
        <div className="relative">
          <button type="button" className="flex h-(--control-h) w-full items-center justify-between rounded-md border border-input bg-background px-2.5 text-(length:--control-text)" onClick={() => setCategoryOpen((open) => !open)}>
            <span className={selectedCategory ? "text-foreground" : "text-muted-foreground"}>{selectedCategory?.name || "Choose or create a category"}</span><ChevronDown className="h-4 w-4" />
          </button>
          {categoryOpen && <div className="absolute z-20 mt-1 w-full rounded-md border border-border bg-popover p-2 shadow-md">
            <Input autoFocus value={categoryQuery} onChange={(event) => setCategoryQuery(event.target.value)} placeholder="Search categories" />
            <div className="mt-1 max-h-40 overflow-y-auto">
              <button type="button" className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm hover:bg-secondary" onClick={() => { onCategoryChange(null); setCategoryOpen(false); }}>None{!categoryId && <Check className="h-4 w-4" />}</button>
              {categoryMatches.map((category) => <div key={category.id} className="flex items-center rounded hover:bg-secondary"><button type="button" className="flex min-w-0 flex-1 items-center justify-between px-2 py-1.5 text-left text-sm" onClick={() => { onCategoryChange(category.id); setCategoryOpen(false); }}><span className="truncate">{category.name}</span>{category.id === categoryId && <Check className="h-4 w-4" />}</button><button type="button" className="p-1.5 text-muted-foreground hover:text-foreground" aria-label={`Rename ${category.name}`} onClick={() => editCategory(category)}><Pencil className="h-3 w-3" /></button><button type="button" className="p-1.5 text-muted-foreground hover:text-destructive" aria-label={`Delete ${category.name}`} onClick={() => removeCategory(category)}><Trash2 className="h-3 w-3" /></button></div>)}
              {categoryQuery.trim() && !exactCategoryMatch && <Button type="button" variant="ghost" size="sm" className="mt-1 w-full justify-start text-accent" onClick={() => addCategory(categoryQuery)}>Create &quot;{categoryQuery.trim()}&quot;</Button>}
              {!categoryMatches.length && !categoryQuery.trim() && <p className="px-2 py-2 text-sm text-muted-foreground">No categories yet.</p>}
            </div>
          </div>}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Tags (optional)</Label>
        <div className="flex flex-wrap gap-1.5">{selectedTags.map((tag) => <Badge key={tag.id} variant="secondary">{tag.name}<button type="button" className="ml-1 rounded-sm text-muted-foreground transition-colors hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Remove ${tag.name}`} onClick={() => onTagsChange(tagIds.filter((id) => id !== tag.id))}><X className="h-3 w-3" /></button></Badge>)}</div>
        <div className="relative">
          <Input value={tagQuery} onFocus={() => setTagOpen(true)} onChange={(event) => { setTagQuery(event.target.value); setTagOpen(true); }} placeholder="Search or create tags" />
          {tagOpen && <div className="absolute z-20 mt-1 max-h-40 w-full overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-md">
            {tagMatches.filter((tag) => !tagIds.includes(tag.id)).map((tag) => <button key={tag.id} type="button" className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm hover:bg-secondary" onClick={() => onTagsChange([...tagIds, tag.id])}>{tag.name}<span className="text-xs text-muted-foreground">Add</span></button>)}
            {tagQuery.trim() && !exactTagMatch && <Button type="button" variant="ghost" size="sm" className="w-full justify-start text-accent" onClick={() => addTag(tagQuery)}>Create &quot;{tagQuery.trim()}&quot;</Button>}
            {!tagMatches.length && !tagQuery.trim() && <p className="px-2 py-2 text-sm text-muted-foreground">Search tags to add them.</p>}
          </div>}
        </div>
      </div>
    </div>
  );
}

/**
 * Closed control is ONE row (control height) that never grows: "All tags", one tag name, or "N tags".
 * Selected tags are shown as removable chips by the parent through <SelectedTagChips />,
 * so a long selection can never push neighbouring filters around.
 */
export function SearchableTagMultiSelect({
  tags, selectedTagIds, onChange,
}: {
  tags: Tag[];
  selectedTagIds: string[];
  onChange: (value: string[]) => void;
}) {
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const normalizedQuery = query.trim().toLowerCase();
  const matches = tags.filter((tag) => tag.name.toLowerCase().includes(normalizedQuery));
  const selectedTags = tags.filter((tag) => selectedTagIds.includes(tag.id));
  const summary = tagFilterSummary(selectedTags.map((tag) => tag.name));

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setQuery("");
      setTimeout(() => searchInputRef.current?.focus(), 0);
    }
  }

  function toggleTag(tagId: string) {
    onChange(selectedTagIds.includes(tagId) ? selectedTagIds.filter((id) => id !== tagId) : [...selectedTagIds, tagId]);
  }

  function handleWheel(event: React.WheelEvent<HTMLDivElement>) {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop += event.deltaY;
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          className="flex h-(--control-h) w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-background px-2.5 text-(length:--control-text) shadow-sm transition-colors hover:border-ring focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`Filter by tags: ${summary}`}
        >
          <span className={`truncate ${selectedTags.length ? "text-foreground" : "text-muted-foreground"}`}>{summary}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          data-nested-popover-content=""
          style={{ minWidth: "var(--radix-popover-trigger-width)" }}
          className="z-50 max-w-[calc(100vw-1rem)] overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md"
        >
          <div className="p-1.5">
            <Input
              ref={searchInputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search tags"
              aria-label="Search tags"
            />
          </div>
          <div
            ref={listRef}
            onWheel={handleWheel}
            className="max-h-56 overflow-y-auto overflow-x-hidden border-t border-border p-1 overscroll-contain"
          >
            <button
              type="button"
              className="flex w-full items-center justify-between rounded-sm px-2 py-1 text-left text-(length:--control-text) hover:bg-secondary"
              onClick={() => onChange([])}
            >
              <span>All tags</span>
              {selectedTagIds.length === 0 && <Check className="h-4 w-4 shrink-0" />}
            </button>
            {matches.map((tag) => (
              <button
                key={tag.id}
                type="button"
                className="flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1 text-left text-(length:--control-text) hover:bg-secondary"
                onClick={() => toggleTag(tag.id)}
              >
                <span className="truncate">{tag.name}</span>
                {selectedTagIds.includes(tag.id) && <Check className="h-4 w-4 shrink-0" />}
              </button>
            ))}
            {!matches.length && <p className="px-2 py-3 text-center text-sm text-muted-foreground">No matching tags.</p>}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/** Removable chips for the selected tags, shown on their own line below a filter row. */
export function SelectedTagChips({
  tags, selectedTagIds, onChange, max = 6,
}: {
  tags: Tag[];
  selectedTagIds: string[];
  onChange: (value: string[]) => void;
  /** Chips shown before the rest collapse behind "+N more". */
  max?: number;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const selectedTags = tags.filter((tag) => selectedTagIds.includes(tag.id));
  if (selectedTags.length === 0) return null;
  const { visible, hidden } = splitChipsForDisplay(selectedTags.length, max, expanded);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="Selected tags">
      {selectedTags.slice(0, visible).map((tag) => (
        <Badge key={tag.id} variant="secondary" className="max-w-full">
          <span className="truncate">{tag.name}</span>
          <button type="button" className="ml-1 shrink-0" aria-label={`Remove ${tag.name}`} onClick={() => onChange(selectedTagIds.filter((id) => id !== tag.id))}><X className="h-3 w-3" /></button>
        </Badge>
      ))}
      {hidden > 0 && <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setExpanded(true)}>+{hidden} more</Button>}
      {expanded && selectedTags.length > max && <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setExpanded(false)}>Show less</Button>}
    </div>
  );
}
