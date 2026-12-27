"use client";

import * as React from "react";
import { LayoutGrid, List, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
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
        className="h-full w-7"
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
        className="h-full w-7"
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
 * Saved page toolbar: full-width search on phones, a 2-column filter grid on
 * phones and one wrapping row on wider screens, a conditional Clear filters
 * chip, the saved-link counter (warning from 450 links) and the grid/list
 * toggle (beside the counter on phones, in the toolbar row above).
 */
export function SavedToolbar({
  query,
  onQueryChange,
  categoryFilter,
  onCategoryFilterChange,
  tagFilter,
  onTagFilterChange,
  sort,
  onSortChange,
  group,
  onGroupChange,
  categories,
  tags,
  totalLinks,
  filteredCount,
  hasActiveFilters,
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
  sort: SavedSort;
  onSortChange: (value: SavedSort) => void;
  group: SavedGroupMode;
  onGroupChange: (value: SavedGroupMode) => void;
  categories: Category[];
  tags: string[];
  totalLinks: number;
  filteredCount: number;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  viewMode: SavedViewMode;
  onViewModeChange: (mode: SavedViewMode) => void;
  actions?: React.ReactNode;
}) {
  const sortedCategories = React.useMemo(
    () => [...categories].sort((a, b) => a.name.localeCompare(b.name)),
    [categories],
  );
  const nearLimit = totalLinks >= 450;
  const atLimit = totalLinks >= MAX_LINKS;
  const counterText = filteredCount !== totalLinks
    ? `${filteredCount} of ${totalLinks} saved links shown${atLimit ? " — limit reached; delete a link to add more." : nearLimit ? ` — ${MAX_LINKS - totalLinks} left.` : ""}`
    : `${totalLinks} of ${MAX_LINKS} links saved${atLimit ? " — limit reached; delete a link to add more." : nearLimit ? ` — ${MAX_LINKS - totalLinks} left.` : ""}`;

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="relative w-full min-w-0 sm:w-auto sm:flex-1 sm:basis-44 sm:max-w-xs lg:max-w-sm">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search title, note, tag, category or domain"
            className="pl-8"
            aria-label="Search saved links"
            type="search"
          />
        </div>

        <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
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
            className="w-full min-w-0 sm:w-40"
          />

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
            className="w-full min-w-0 sm:w-36"
          />

          <Select value={sort} onValueChange={(value) => onSortChange(value as SavedSort)}>
            <SelectTrigger className="w-full min-w-0 sm:w-32" aria-label="Sort links">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SAVED_SORT_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>{SAVED_SORT_LABELS[mode]}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={group} onValueChange={(value) => onGroupChange(value as SavedGroupMode)}>
            <SelectTrigger className="w-full min-w-0 sm:w-40" aria-label="Group links">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SAVED_GROUP_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>{SAVED_GROUP_LABELS[mode]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {hasActiveFilters && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="shrink-0 rounded-full border border-border"
            onClick={onClearFilters}
          >
            <X /> Clear filters
          </Button>
        )}

        <div className="ml-auto hidden sm:inline-flex">
          <ViewToggle viewMode={viewMode} onViewModeChange={onViewModeChange} />
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p
          className={`min-w-0 text-xs ${nearLimit ? "font-medium text-destructive" : "text-muted-foreground"}`}
          role="status"
          aria-live="polite"
        >
          {counterText}
        </p>
        <div className="flex items-center gap-2">
          {actions && <div className="hidden items-center gap-1.5 sm:flex">{actions}</div>}
          <div className="inline-flex sm:hidden">
            <ViewToggle viewMode={viewMode} onViewModeChange={onViewModeChange} />
          </div>
        </div>
      </div>
    </div>
  );
}
