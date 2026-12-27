"use client";

import * as React from "react";
import { LayoutGrid, List, Search, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FilterChip } from "@/components/shared/FilterChip";
import { MAX_LINKS } from "@/lib/links";
import type { Category } from "@/types";
import {
  SAVED_GROUP_LABELS, SAVED_GROUP_MODES, SAVED_SORT_LABELS, SAVED_SORT_MODES,
  type SavedGroupMode, type SavedSort, type SavedViewMode,
} from "./types";

function ViewToggle({
  viewMode,
  onViewModeChange,
}: {
  viewMode: SavedViewMode;
  onViewModeChange: (mode: SavedViewMode) => void;
}) {
  return (
    <div
      className="inline-flex h-(--control-h) shrink-0 items-center gap-0.5 rounded-md border border-border p-0.5"
      role="group"
      aria-label="Saved layout"
    >
      <Button
        type="button"
        variant={viewMode === "grid" ? "secondary" : "ghost"}
        size="icon"
        className="h-full w-6"
        title="Grid view"
        aria-label="Grid view"
        aria-pressed={viewMode === "grid"}
        onClick={() => onViewModeChange("grid")}
      >
        <LayoutGrid />
      </Button>
      <Button
        type="button"
        variant={viewMode === "list" ? "secondary" : "ghost"}
        size="icon"
        className="h-full w-6"
        title="List view"
        aria-label="List view"
        aria-pressed={viewMode === "list"}
        onClick={() => onViewModeChange("list")}
      >
        <List />
      </Button>
    </div>
  );
}

/**
 * Saved page toolbar matching Playlists / Library / Study Materials:
 * search + Filters popover (Category, Tag, Group) + Sort + Grid/List toggle,
 * active filter chips underneath, and counter + desktop actions row.
 */
export function SavedToolbar({
  query,
  onQueryChange,
  categoryFilter,
  onCategoryFilterChange,
  tagFilter,
  onTagFilterChange,
  pinnedOnly,
  onPinnedOnlyChange,
  sort,
  onSortChange,
  group,
  onGroupChange,
  categories,
  tags,
  totalLinks,
  filteredCount,
  onClearFilters,
  viewMode,
  onViewModeChange,
  actions,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  categoryFilter: string;
  onCategoryFilterChange: (value: string) => void;
  tagFilter: string;
  onTagFilterChange: (value: string) => void;
  pinnedOnly: boolean;
  onPinnedOnlyChange: (value: boolean) => void;
  sort: SavedSort;
  onSortChange: (value: SavedSort) => void;
  group: SavedGroupMode;
  onGroupChange: (value: SavedGroupMode) => void;
  categories: Category[];
  tags: string[];
  totalLinks: number;
  filteredCount: number;
  hasActiveFilters?: boolean;
  onClearFilters: () => void;
  viewMode: SavedViewMode;
  onViewModeChange: (mode: SavedViewMode) => void;
  actions?: React.ReactNode;
}) {
  const sortedCategories = React.useMemo(
    () => [...categories].sort((a, b) => a.name.localeCompare(b.name)),
    [categories],
  );
  const categoryName = (id: string) => (
    id === "__none"
      ? "Uncategorized"
      : sortedCategories.find((category) => category.id === id)?.name || "Category"
  );
  const nearLimit = totalLinks >= 450;
  const atLimit = totalLinks >= MAX_LINKS;
  const counterText = filteredCount !== totalLinks
    ? `${filteredCount} of ${totalLinks} bookmarks shown${atLimit ? " — limit reached; delete a bookmark to add more." : nearLimit ? ` — ${MAX_LINKS - totalLinks} left.` : ""}`
    : `${totalLinks} of ${MAX_LINKS} bookmarks${atLimit ? " — limit reached; delete a bookmark to add more." : nearLimit ? ` — ${MAX_LINKS - totalLinks} left.` : ""}`;

  const activeFilterCount =
    (categoryFilter !== "all" ? 1 : 0)
    + (tagFilter !== "all" ? 1 : 0)
    + (pinnedOnly ? 1 : 0)
    + (group !== "none" ? 1 : 0);

  function clearAll() {
    onClearFilters();
    onGroupChange("none");
  }

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 w-full sm:w-auto sm:min-w-44 sm:flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search title, note, tag, category or domain"
            className="w-full pl-9"
            aria-label="Search saved links"
            type="search"
          />
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline" className="shrink-0 gap-2">
                <SlidersHorizontal aria-hidden="true" /> Filters
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 space-y-4">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Combobox
                  value={categoryFilter}
                  onChange={onCategoryFilterChange}
                  options={[
                    { value: "all", label: "All categories" },
                    { value: "__none", label: "Uncategorized" },
                    ...sortedCategories.map((category) => ({
                      value: category.id,
                      label: category.name,
                    })),
                  ]}
                  placeholder="All categories"
                  searchPlaceholder="Search categories"
                  emptyMessage="No matching categories."
                  ariaLabel="Filter by category"
                  className="w-full"
                />
              </div>

              <div className="space-y-1.5">
                <Label>Tag</Label>
                <Combobox
                  value={tagFilter}
                  onChange={onTagFilterChange}
                  options={[
                    { value: "all", label: "All tags" },
                    ...tags.map((tag) => ({
                      value: tag,
                      label: tag,
                    })),
                  ]}
                  placeholder="All tags"
                  searchPlaceholder="Search tags"
                  emptyMessage="No matching tags."
                  ariaLabel="Filter by tag"
                  className="w-full"
                />
              </div>

              <div className="space-y-1.5">
                <Label>Group by</Label>
                <Select value={group} onValueChange={(value) => onGroupChange(value as SavedGroupMode)}>
                  <SelectTrigger aria-label="Group links">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SAVED_GROUP_MODES.map((mode) => (
                      <SelectItem key={mode} value={mode}>{SAVED_GROUP_LABELS[mode]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={pinnedOnly}
                  onCheckedChange={(checked) => onPinnedOnlyChange(checked === true)}
                  aria-label="Pinned bookmarks only"
                />
                <span>Pinned only</span>
              </label>

              {activeFilterCount > 0 && (
                <Button type="button" variant="ghost" size="sm" onClick={clearAll}>
                  Clear filters
                </Button>
              )}
            </PopoverContent>
          </Popover>

          <Select value={sort} onValueChange={(value) => onSortChange(value as SavedSort)}>
            <SelectTrigger className="min-w-0 flex-1 sm:w-auto sm:flex-none" aria-label="Sort links">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SAVED_SORT_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>{SAVED_SORT_LABELS[mode]}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <ViewToggle viewMode={viewMode} onViewModeChange={onViewModeChange} />
        </div>
      </div>

      {(activeFilterCount > 0 || query.trim()) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{filteredCount} of {totalLinks} shown</span>
          {categoryFilter !== "all" && (
            <FilterChip label={categoryName(categoryFilter)} onRemove={() => onCategoryFilterChange("all")} />
          )}
          {tagFilter !== "all" && (
            <FilterChip label={`#${tagFilter}`} onRemove={() => onTagFilterChange("all")} />
          )}
          {pinnedOnly && (
            <FilterChip label="Pinned" onRemove={() => onPinnedOnlyChange(false)} />
          )}
          {group !== "none" && (
            <FilterChip label={SAVED_GROUP_LABELS[group]} onRemove={() => onGroupChange("none")} />
          )}
          <Button type="button" variant="ghost" size="sm" onClick={clearAll}>
            Clear all
          </Button>
        </div>
      )}

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p
          className={`min-w-0 text-xs ${nearLimit ? "font-medium text-destructive" : "text-muted-foreground"}`}
          role="status"
          aria-live="polite"
        >
          {counterText}
        </p>
        {actions && <div className="hidden items-center gap-1.5 sm:flex">{actions}</div>}
      </div>
    </div>
  );
}
