"use client";

import * as React from "react";
import { Check, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { useConfirm, usePromptText } from "@/components/ui/confirm-provider";
import {
  createCategoryIfMissing, deleteCategory, updateCategory,
} from "@/lib/firestore/categoriesTags";
import { cn } from "@/lib/utils";
import type { Category } from "@/types";

/**
 * Searchable category dropdown used on Saved, the capture page and roadmap
 * step resources. It follows TagCategoryPicker's pattern (search, create,
 * rename, delete) but works with the page's loaded category list so every
 * picker stays in sync after a change.
 */
export function CategoryPicker({
  userId,
  categories,
  categoryId,
  onChange,
  onCategoriesRefresh,
  label,
  placeholder = "Choose a category",
  noneLabel = "Uncategorized",
  allowNone = true,
  disabled = false,
  className,
  triggerClassName,
}: {
  userId: string | undefined;
  categories: Category[];
  categoryId: string | null;
  onChange: (categoryId: string | null) => void;
  onCategoriesRefresh: () => Promise<void> | void;
  /** Accessible name for the trigger; pass when no visible label is attached. */
  label?: string;
  placeholder?: string;
  noneLabel?: string;
  allowNone?: boolean;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
}) {
  const confirm = useConfirm();
  const promptText = usePromptText();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const sorted = React.useMemo(
    () => [...categories].sort((a, b) => a.name.localeCompare(b.name)),
    [categories],
  );
  const selected = categories.find((category) => category.id === categoryId) ?? null;
  const normalizedQuery = query.trim().toLowerCase();
  const matches = sorted.filter((category) => category.name.toLowerCase().includes(normalizedQuery));
  const exactMatch = sorted.some((category) => category.name.trim().toLowerCase() === normalizedQuery);

  React.useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    // Radix dialogs listen for Escape on document capture; listening on window
    // capture lets this picker consume Escape first so only the picker closes.
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (!rootRef.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setQuery("");
    }
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape, true);
    };
  }, [open]);

  async function reload() {
    await onCategoriesRefresh();
  }

  async function select(next: string | null) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  async function addCategory(name: string) {
    if (!userId || busy) return;
    const clean = name.trim();
    if (!clean) return;
    setBusy(true);
    try {
      const id = await createCategoryIfMissing(clean, userId);
      await reload();
      onChange(id);
      setOpen(false);
      setQuery("");
    } catch (error: unknown) {
      toast.error(error instanceof Error && error.message ? error.message : "Couldn't create that category.");
    } finally {
      setBusy(false);
    }
  }

  async function renameCategory(category: Category) {
    if (!userId || busy) return;
    const nextName = (await promptText({
      title: "Rename category",
      defaultValue: category.name,
      confirmLabel: "Rename",
      tone: "neutral",
    }))?.trim();
    if (!nextName || nextName === category.name) return;
    setBusy(true);
    try {
      await updateCategory(userId, category.id, nextName);
      await reload();
    } catch (error: unknown) {
      toast.error(error instanceof Error && error.message ? error.message : "Couldn't rename that category.");
    } finally {
      setBusy(false);
    }
  }

  async function removeCategory(category: Category) {
    if (!userId || busy) return;
    const ok = await confirm({
      title: "Delete category?",
      description: `Delete category "${category.name}"? Links that use it will show as Uncategorized.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteCategory(userId, category.id);
      if (category.id === categoryId) onChange(null);
      await reload();
    } catch (error: unknown) {
      toast.error(error instanceof Error && error.message ? error.message : "Couldn't delete that category.");
    } finally {
      setBusy(false);
    }
  }

  const triggerLabel = selected?.name
    ?? (categoryId ? "Uncategorized" : placeholder);

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") return;
    if (event.key !== "Enter") return;
    // Enter in the picker search must not submit the surrounding form.
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    const clean = query.trim();
    if (!clean) return;
    const match = sorted.find((category) => category.name.trim().toLowerCase() === clean.toLowerCase());
    if (match) {
      void select(match.id);
    } else {
      void addCategory(clean);
    }
  }

  return (
    <div ref={rootRef} className={cn("relative min-w-0", className)}>
      <button
        type="button"
        disabled={disabled}
        aria-label={label ?? "Category"}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "flex h-(--control-h) w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-2.5 text-left text-(length:--control-text) shadow-sm transition-colors enabled:hover:border-ring focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          triggerClassName,
        )}
      >
        <span className={cn("truncate", selected ? "text-foreground" : "text-muted-foreground")}>
          {triggerLabel}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
      </button>

      {open && !disabled && (
        <div className="absolute z-50 mt-1 w-full min-w-[13rem] max-w-[min(22rem,calc(100vw-2rem))] rounded-md border border-border bg-popover p-1.5 shadow-md">
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search categories"
            aria-label="Search categories"
            className="mb-1"
          />
          <div className="max-h-56 overflow-y-auto" role="listbox" aria-label="Categories">
            {allowNone && (
              <button
                type="button"
                role="option"
                aria-selected={!categoryId}
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => void select(null)}
              >
                <span className="truncate">{noneLabel}</span>
                {!categoryId && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </button>
            )}
            {matches.map((category) => (
              <div key={category.id} className="flex items-center rounded hover:bg-secondary">
                <button
                  type="button"
                  role="option"
                  aria-selected={category.id === categoryId}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 px-2 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => void select(category.id)}
                >
                  <span className="truncate">{category.name}</span>
                  {category.id === categoryId && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="p-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  aria-label={`Rename ${category.name}`}
                  onClick={() => void renameCategory(category)}
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="p-1.5 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  aria-label={`Delete ${category.name}`}
                  onClick={() => void removeCategory(category)}
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            ))}
            {normalizedQuery && !exactMatch && (
              <button
                type="button"
                disabled={busy}
                className="mt-1 flex min-h-(--control-h) w-full items-center gap-1.5 rounded px-2 text-left text-sm font-medium text-accent hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                onClick={() => void addCategory(query)}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Create &ldquo;{query.trim()}&rdquo;</span>
              </button>
            )}
            {matches.length === 0 && !normalizedQuery && !allowNone && (
              <p className="px-2 py-2 text-sm text-muted-foreground">No categories yet.</p>
            )}
            {matches.length === 0 && normalizedQuery && exactMatch === false && (
              <p className="px-2 py-1 text-xs text-muted-foreground">No matching categories.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
