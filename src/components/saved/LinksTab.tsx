"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Bookmark, Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import { useIncrementalList } from "@/hooks/useIncrementalList";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import {
  groupLinks, linkMatchesCategoryFilter, searchLinks, sortLinks, uniqueTags,
} from "@/lib/links";
import { resolveLinkStep } from "@/lib/linkStepRef";
import type { Category, LearningRoadmap, LinkBookmark } from "@/types";
import { BulkBar } from "./BulkBar";
import { LinkCard } from "./LinkCard";
import { LinkRow } from "./LinkRow";
import { SavedToolbar } from "./SavedToolbar";
import { StepLinkDialog } from "./StepLinkDialog";
import {
  SAVED_GROUP_MODES, SAVED_SORT_MODES, type SavedGroupMode, type SavedSort, type SavedViewMode,
} from "./types";
import { useLinkActions } from "./useLinkActions";

const PHONE_VIEW_KEY = "sl.savedView.phone";

function readPhoneView(): SavedViewMode {
  if (typeof window === "undefined") return "list";
  try {
    return window.localStorage.getItem(PHONE_VIEW_KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

interface PageEntry {
  key: string;
  link: LinkBookmark;
  /** Group key for grouped rendering; null in the ungrouped list. */
  groupKey: string | null;
}

/**
 * The Saved links area: toolbar (search, category/tag filter, sort, group,
 * counter, grid/list toggle), grouped or flat incremental list/grid, bulk bar
 * and the searchable roadmap-step dialog. Dialogs for Add/Edit/Import are owned
 * by the Saved page so their header actions stay in PageHeader.
 */
export function LinksTab({
  uid,
  links,
  loading,
  roadmaps,
  categories,
  categoryNames,
  onCategoriesRefresh,
  onLinksChange,
  onOpenAdd,
  onOpenImport,
  onEditLink,
  onSelectionActiveChange,
  toolbarActions,
}: {
  uid: string | undefined;
  links: LinkBookmark[];
  loading: boolean;
  /** Roadmaps for the "Link to roadmap step" dialog and step chips. */
  roadmaps: LearningRoadmap[];
  categories: Category[];
  /** categoryId → display name, for chips, search and grouping. */
  categoryNames?: Readonly<Record<string, string>>;
  onCategoriesRefresh: () => Promise<void> | void;
  onLinksChange: (updater: (prev: LinkBookmark[]) => LinkBookmark[]) => void;
  onOpenAdd: () => void;
  onOpenImport: () => void;
  onEditLink: (link: LinkBookmark) => void;
  onSelectionActiveChange?: (active: boolean) => void;
  toolbarActions?: React.ReactNode;
}) {
  const searchParams = useSearchParams();
  const [query, setQuery] = React.useState(() => searchParams.get("q") ?? "");
  const [categoryFilter, setCategoryFilter] = React.useState(() => searchParams.get("category") ?? "all");
  const [tagFilter, setTagFilter] = React.useState(() => searchParams.get("tag") ?? "all");
  const [pinnedOnly, setPinnedOnly] = React.useState(() => searchParams.get("pinned") === "1");
  const [sort, setSort] = React.useState<SavedSort>(() => {
    const value = searchParams.get("sort");
    return SAVED_SORT_MODES.includes(value as SavedSort) ? value as SavedSort : "newest";
  });
  const [group, setGroup] = React.useState<SavedGroupMode>(() => {
    const value = searchParams.get("group");
    return SAVED_GROUP_MODES.includes(value as SavedGroupMode) ? value as SavedGroupMode : "none";
  });

  // Desktop follows the synced savedViewMode preference (default grid); phones
  // keep their own compact default (list) in localStorage.
  const { prefs, setPref } = useGeneralPrefs();
  const isPhone = useMediaQuery("(max-width: 639px)");
  const [phoneView, setPhoneView] = React.useState<SavedViewMode>(readPhoneView);
  const viewMode: SavedViewMode = isPhone ? phoneView : prefs.savedViewMode;
  function setViewMode(mode: SavedViewMode) {
    if (!isPhone) {
      void setPref("savedViewMode", mode);
      return;
    }
    setPhoneView(mode);
    try {
      window.localStorage.setItem(PHONE_VIEW_KEY, mode);
    } catch {
      // Storage can be blocked: the choice just is not remembered.
    }
  }

  const tags = React.useMemo(() => uniqueTags(links), [links]);

  // Fall back to "all" when a URL-restored filter no longer exists.
  const effectiveCategoryFilter = categoryFilter === "all"
    || categoryFilter === "__none"
    || categories.some((category) => category.id === categoryFilter)
    ? categoryFilter
    : "all";
  const matchedTag = tagFilter === "all"
    ? "all"
    : tags.find((tag) => tag.toLowerCase() === tagFilter.toLowerCase()) ?? "all";
  const effectiveTagFilter = matchedTag;

  const filtered = React.useMemo(() => {
    const searched = searchLinks(links, query, categoryNames);
    const byFacets = searched.filter((link) => {
      if (pinnedOnly && !link.pinned) return false;
      if (!linkMatchesCategoryFilter(link, effectiveCategoryFilter, categoryNames)) return false;
      if (
        effectiveTagFilter !== "all"
        && !(link.tags ?? []).some((tag) => tag.toLowerCase() === effectiveTagFilter.toLowerCase())
      ) return false;
      return true;
    });
    return sortLinks(byFacets, sort);
  }, [links, query, categoryNames, pinnedOnly, effectiveCategoryFilter, effectiveTagFilter, sort]);

  // Keep search, category, tag, pinned, sort and group in the URL so refresh/Back keep them.
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const setOrDelete = (key: string, value: string) => {
      if (value) params.set(key, value);
      else params.delete(key);
    };
    setOrDelete("q", query.trim());
    setOrDelete("category", effectiveCategoryFilter !== "all" ? effectiveCategoryFilter : "");
    setOrDelete("tag", effectiveTagFilter !== "all" ? effectiveTagFilter : "");
    setOrDelete("pinned", pinnedOnly ? "1" : "");
    setOrDelete("sort", sort !== "newest" ? sort : "");
    setOrDelete("group", group !== "none" ? group : "");
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [query, effectiveCategoryFilter, effectiveTagFilter, pinnedOnly, sort, group]);

  // Group the full filtered result so section counts stay exact while the
  // page only renders the next slice incrementally.
  const allGroups = React.useMemo(
    () => (group === "none" ? null : groupLinks(filtered, group, { categoryNames })),
    [filtered, group, categoryNames],
  );
  const pageEntries = React.useMemo<PageEntry[]>(() => {
    if (!allGroups) return filtered.map((link) => ({ key: link.id, link, groupKey: null }));
    const entries: PageEntry[] = [];
    for (const section of allGroups) {
      for (const link of section.items) {
        entries.push({ key: `${section.key}\u0000${link.id}`, link, groupKey: section.key });
      }
    }
    return entries;
  }, [allGroups, filtered]);

  const resetKey = `${query}|${effectiveCategoryFilter}|${effectiveTagFilter}|${pinnedOnly ? "1" : "0"}|${sort}|${group}`;
  const { visible: visibleEntries, hasMore, loadMore, sentinelRef } = useIncrementalList(pageEntries, {
    pageSize: 24,
    resetKey,
  });
  const visibleLinks = React.useMemo(() => visibleEntries.map((entry) => entry.link), [visibleEntries]);
  const visibleIds = React.useMemo(
    () => Array.from(new Set(visibleLinks.map((link) => link.id))),
    [visibleLinks],
  );
  const visibleIdSet = React.useMemo(() => new Set(visibleIds), [visibleIds]);

  // B3: selections are always limited to links that are currently rendered and
  // pass the current search/filter, and every filter change clears the
  // selection outright, so a hidden link can never be bulk-deleted by accident.
  const [rawSelected, setRawSelected] = React.useState<Set<string>>(new Set());
  const selected = React.useMemo(() => {
    if (rawSelected.size === 0) return rawSelected;
    let changed = false;
    const next = new Set<string>();
    for (const id of rawSelected) {
      if (visibleIdSet.has(id)) next.add(id);
      else changed = true;
    }
    return changed ? next : rawSelected;
  }, [rawSelected, visibleIdSet]);

  function clearSelection() {
    setRawSelected(new Set());
  }

  function changeQuery(value: string) {
    setQuery(value);
    clearSelection();
  }

  function changeCategoryFilter(value: string) {
    setCategoryFilter(value);
    clearSelection();
  }

  function changeTagFilter(value: string) {
    setTagFilter(value);
    clearSelection();
  }

  function changePinnedOnly(value: boolean) {
    setPinnedOnly(value);
    clearSelection();
  }

  const selectedIds = React.useMemo(() => Array.from(selected), [selected]);
  const allSelectedPinned = React.useMemo(() => {
    if (selectedIds.length === 0) return false;
    const byId = new Map(links.map((link) => [link.id, link]));
    return selectedIds.every((id) => Boolean(byId.get(id)?.pinned));
  }, [links, selectedIds]);
  const selectionActive = selected.size > 0;
  React.useEffect(() => {
    onSelectionActiveChange?.(selectionActive);
  }, [selectionActive, onSelectionActiveChange]);
  const allRenderedSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  function toggleSelected(id: string) {
    setRawSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllRendered() {
    setRawSelected((current) => {
      const next = new Set(current);
      for (const id of visibleIds) next.add(id);
      return next;
    });
  }

  const actions = useLinkActions({
    uid,
    links,
    categories,
    selected,
    setSelected: setRawSelected,
    onLinksChange,
  });
  const [stepLink, setStepLink] = React.useState<LinkBookmark | null>(null);

  const hasActiveFilters = query.trim() !== ""
    || effectiveCategoryFilter !== "all"
    || effectiveTagFilter !== "all"
    || pinnedOnly;

  function clearFilters() {
    setQuery("");
    setCategoryFilter("all");
    setTagFilter("all");
    setPinnedOnly(false);
    clearSelection();
  }

  function selectTag(tag: string) {
    setTagFilter(tags.find((item) => item.toLowerCase() === tag.toLowerCase()) ?? tag);
    clearSelection();
  }

  function renderItem(link: LinkBookmark) {
    const shared = {
      link,
      selected: selected.has(link.id),
      anySelected: selected.size > 0,
      categories,
      categoryNames,
      stepRef: resolveLinkStep(link, roadmaps, categoryNames),
      onToggle: () => toggleSelected(link.id),
      onTogglePin: () => {
        void actions.togglePin(link);
      },
      onEdit: () => onEditLink(link),
      onMoveToCategory: (categoryId: string | null) => {
        void actions.moveToCategory([link.id], categoryId);
      },
      onOpenStepDialog: () => setStepLink(link),
      onUnlinkStep: () => {
        void actions.linkToStep(link, null, null);
      },
      onCopy: () => {
        void actions.copyLink(link);
      },
      onDelete: () => {
        void actions.deleteLink(link);
      },
      onTagClick: selectTag,
    };
    if (viewMode === "grid") {
      return (
        <li key={link.id} className="h-full min-w-0">
          <LinkCard {...shared} />
        </li>
      );
    }
    return <LinkRow key={link.id} {...shared} />;
  }

  const gridClass = "grid grid-cols-1 gap-2.5 min-[480px]:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]";
  const listClass = "space-y-2";

  return (
    <div className="min-w-0 space-y-3">
      <SavedToolbar
        query={query}
        onQueryChange={changeQuery}
        categoryFilter={effectiveCategoryFilter}
        onCategoryFilterChange={changeCategoryFilter}
        tagFilter={effectiveTagFilter}
        onTagFilterChange={changeTagFilter}
        pinnedOnly={pinnedOnly}
        onPinnedOnlyChange={changePinnedOnly}
        sort={sort}
        onSortChange={setSort}
        group={group}
        onGroupChange={setGroup}
        categories={categories}
        tags={tags}
        totalLinks={links.length}
        filteredCount={filtered.length}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={clearFilters}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        actions={toolbarActions}
      />

      {selected.size > 0 && (
        <BulkBar
          selectedIds={selectedIds}
          selectedCount={selectedIds.length}
          renderedCount={visibleIds.length}
          allRenderedSelected={allRenderedSelected}
          allSelectedPinned={allSelectedPinned}
          categories={categories}
          busy={actions.busy}
          onSelectAllRendered={selectAllRendered}
          onClearSelection={clearSelection}
          onPinSelected={(ids, pinned) => {
            void actions.bulkPin(ids, pinned);
          }}
          onMoveToCategory={(ids, categoryId) => {
            void actions.moveToCategory(ids, categoryId);
          }}
          onAddTag={(tag) => {
            void actions.bulkAddTag(tag);
          }}
          onDelete={(ids) => {
            void actions.bulkDelete(ids);
          }}
        />
      )}

      {loading ? (
        <div className={viewMode === "grid" ? gridClass : listClass} aria-hidden="true">
          {Array.from({ length: viewMode === "grid" ? 8 : 4 }).map((_, index) => (
            <Skeleton key={index} className={viewMode === "grid" ? "h-28 w-full" : "h-16 w-full"} />
          ))}
        </div>
      ) : links.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-6 text-center">
          <Bookmark className="mx-auto mb-2 h-7 w-7 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium">No bookmarks yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            A bookmark is a web page you want to keep: an article, a docs page, a tutorial, a tool. Add one with
            &ldquo;Add link&rdquo; or import your browser bookmarks.
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <Button type="button" onClick={onOpenAdd}><Plus /> Add link</Button>
            <Button type="button" variant="outline" onClick={onOpenImport}><Upload /> Import bookmarks</Button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground" role="status" aria-live="polite">
          <p>No links match these filters.</p>
          {hasActiveFilters && (
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <div className={selected.size > 0 ? "pb-24 sm:pb-0" : "pb-16 sm:pb-0"}>
          {allGroups ? (
            <div className="space-y-4">
              {allGroups.map((section) => {
                const items = visibleEntries
                  .filter((entry) => entry.groupKey === section.key)
                  .map((entry) => entry.link);
                if (items.length === 0) return null;
                return (
                  <section key={section.key} className="min-w-0 space-y-2">
                    <h3 className="text-sm font-semibold">
                      {section.label}{" "}
                      <span className="font-normal text-muted-foreground">({section.items.length})</span>
                    </h3>
                    <ul className={viewMode === "grid" ? gridClass : listClass}>
                      {items.map(renderItem)}
                    </ul>
                  </section>
                );
              })}
            </div>
          ) : (
            <ul className={viewMode === "grid" ? gridClass : listClass}>
              {visibleLinks.map(renderItem)}
            </ul>
          )}

          {hasMore && (
            <div ref={sentinelRef} className="flex justify-center py-3">
              <Button type="button" variant="outline" size="sm" onClick={loadMore}>
                Show more links
              </Button>
            </div>
          )}
        </div>
      )}

      <StepLinkDialog
        open={stepLink !== null}
        onOpenChange={(open) => {
          if (!open) setStepLink(null);
        }}
        link={stepLink}
        roadmaps={roadmaps}
        categoryNames={categoryNames}
        busy={actions.busy}
        onSelect={(roadmapId, stepId) => {
          if (!stepLink) return;
          void actions.linkToStep(stepLink, roadmapId, stepId);
          setStepLink(null);
        }}
        onUnlink={() => {
          if (!stepLink) return;
          void actions.linkToStep(stepLink, null, null);
          setStepLink(null);
        }}
      />
    </div>
  );
}
