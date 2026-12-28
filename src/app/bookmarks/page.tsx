"use client";

import { Page, PageHeader } from "@/components/layout/PageHeader";
import * as React from "react";
import { Suspense } from "react";
import { Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePlan } from "@/components/plan/PlanProvider";
import { listLinksLocalFirst, updateLinksInBatches } from "@/lib/firestore/links";
import { createBookmarkFolder, listAllCategories } from "@/lib/firestore/categoriesTags";
import { bookmarkFolderOptions, legacyLinkCategories } from "@/lib/bookmarkFolders";
import { useLocalFirstList } from "@/hooks/useLocalFirstList";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { LinksTab } from "@/components/saved/LinksTab";
import { AddLinkDialog, type AddLinkPrefill } from "@/components/saved/AddLinkDialog";
import { ImportBookmarksDialog } from "@/components/saved/ImportBookmarksDialog";
import type { Category, LinkBookmark } from "@/types";

const EMPTY_CATEGORIES: Category[] = [];

/** Bookmarks page: web pages bookmarked to revisit later. Video moments stay on their watch pages. */
export default function BookmarksPage() {
  return (
    <RequireAuth>
      <Suspense fallback={<div className="p-6"><Skeleton className="h-10 w-full" /></div>}>
        <BookmarksContent />
      </Suspense>
    </RequireAuth>
  );
}

function BookmarksContent() {
  const { user } = useAuth();
  const plan = usePlan();
  const uid = user?.uid;

  const linksKey = uid ? `links:${uid}` : null;
  const {
    items: links,
    setItems: setLinks,
    fromCache: linksFromCache,
    loading: linksLoading,
  } = useLocalFirstList<LinkBookmark>(
    linksKey,
    (onFresh) => listLinksLocalFirst(uid!, onFresh),
    { onError: () => toast.error("Couldn't load your bookmarks.") },
  );

  const [categoryData, setCategoryData] = React.useState<{ uid: string; items: Category[] } | null>(null);
  const allCategories = categoryData?.uid === uid ? categoryData?.items ?? EMPTY_CATEGORIES : EMPTY_CATEGORIES;

  const refreshCategories = React.useCallback(async () => {
    if (!uid) return;
    try {
      const items = await listAllCategories(uid);
      setCategoryData({ uid, items });
    } catch {
      // Keep whatever was already loaded; Bookmarks still works without category names.
    }
  }, [uid]);

  React.useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    listAllCategories(uid)
      .then((items) => {
        if (!cancelled) setCategoryData({ uid, items });
      })
      .catch(() => {
        // Mark the load finished with no names so the page still works without category names.
        if (!cancelled) setCategoryData({ uid, items: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const linksLoaded = Boolean(uid) && !linksLoading;

  const categories = React.useMemo(() => bookmarkFolderOptions(allCategories, links), [allCategories, links]);
  const legacy = React.useMemo(() => legacyLinkCategories(allCategories, links), [allCategories, links]);
  const [moving, setMoving] = React.useState(false);

  // Bookmarks filed under a video category move to a folder of the same name. Safe to run again:
  // folders are matched by name, and the video categories themselves are not touched.
  async function moveToFolders() {
    if (!uid) return;
    if (!navigator.onLine) {
      toast.error("Connect to the internet to move bookmarks into folders.");
      return;
    }
    setMoving(true);
    try {
      const updates: Array<{ id: string; patch: { categoryId: string } }> = [];
      for (const category of legacy) {
        const folderId = await createBookmarkFolder(category.name, uid);
        for (const link of links) {
          if (link.categoryId === category.id) updates.push({ id: link.id, patch: { categoryId: folderId } });
        }
      }
      await updateLinksInBatches(uid, updates);
      await refreshCategories();
      const moved = new Map(updates.map((update) => [update.id, update.patch.categoryId]));
      setLinks((prev) => prev.map((link) => (moved.has(link.id) ? { ...link, categoryId: moved.get(link.id)! } : link)));
      toast.success(`Moved ${updates.length} bookmark${updates.length === 1 ? "" : "s"} into folders.`);
    } catch {
      toast.error("Couldn't move the bookmarks. Please try again.");
    } finally {
      setMoving(false);
    }
  }

  const categoryNames = React.useMemo<Record<string, string>>(() => {
    const names: Record<string, string> = {};
    for (const category of categories) {
      const name = (category.name ?? "").trim();
      if (category.id && name) names[category.id] = name;
    }
    return names;
  }, [categories]);

  const [addOpen, setAddOpen] = React.useState(false);
  const [editLink, setEditLink] = React.useState<LinkBookmark | null>(null);
  const [addPrefill, setAddPrefill] = React.useState<AddLinkPrefill | undefined>(undefined);
  const [importOpen, setImportOpen] = React.useState(false);
  const [selectionActive, setSelectionActive] = React.useState(false);

  function openAdd(prefill?: AddLinkPrefill) {
    setEditLink(null);
    setAddPrefill(prefill);
    setAddOpen(true);
  }

  function openEdit(link: LinkBookmark) {
    setEditLink(link);
    setAddPrefill(undefined);
    setAddOpen(true);
  }

  return (
    <AppShell>
      <Page width="content">
        <PageHeader
          title="Bookmarks"
          info={<p>Web pages you bookmarked to revisit later.</p>}
          badge={<OfflineCopyBadge fromCache={linksFromCache} />}
        />

        {linksLoaded && legacy.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border px-3 py-2">
            <p className="min-w-0 text-xs text-muted-foreground">
              Some bookmarks are still filed under video categories ({legacy.map((category) => category.name).join(", ")}).
              Bookmarks now have their own folders.
            </p>
            <Button type="button" size="sm" variant="outline" onClick={moveToFolders} loading={moving} loadingText="Moving…">
              Move to bookmark folders
            </Button>
          </div>
        )}

        <LinksTab
          uid={uid}
          links={links}
          loading={!linksLoaded}
          roadmaps={plan.state.roadmaps}
          categories={categories}
          categoryNames={categoryNames}
          onCategoriesRefresh={refreshCategories}
          onLinksChange={(updater) => setLinks((prev) => updater(prev))}
          onOpenAdd={() => openAdd()}
          onOpenImport={() => setImportOpen(true)}
          onEditLink={openEdit}
          onSelectionActiveChange={setSelectionActive}
          toolbarActions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Import bookmarks"
                title="Import bookmarks"
                onClick={() => setImportOpen(true)}
              >
                <Upload />
                <span>Import bookmarks</span>
              </Button>
              <Button
                type="button"
                size="sm"
                aria-label="Add link"
                title="Add link"
                onClick={() => openAdd()}
              >
                <Plus />
                <span>Add link</span>
              </Button>
            </>
          }
        />

        {!selectionActive && (
          <div className="fab-mobile fixed right-4 z-30 sm:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" className="h-9 gap-2 rounded-full px-4 text-sm shadow-lg [&_svg]:size-4" aria-label="Add or import links">
                  <Plus /> Add
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top" className="w-48">
                <DropdownMenuItem onSelect={() => openAdd()}>
                  <Plus className="h-4 w-4" /> Add link
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                  <Upload className="h-4 w-4" /> Import bookmarks
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}

        <AddLinkDialog
          open={addOpen}
          onOpenChange={(next) => {
            setAddOpen(next);
            if (!next) {
              setEditLink(null);
              setAddPrefill(undefined);
            }
          }}
          uid={uid}
          existing={links}
          editLink={editLink}
          prefill={addPrefill}
          categories={categories}
          onCategoriesRefresh={refreshCategories}
          onSaved={(outcome) => {
            if (outcome.isNew) {
              setLinks((prev) => [outcome.link, ...prev]);
            } else {
              setLinks((prev) => prev.map((item) => (
                item.id === outcome.link.id ? { ...item, ...outcome.link } : item
              )));
            }
          }}
        />

        <ImportBookmarksDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          uid={uid}
          existing={links}
          categories={categories}
          onCategoriesRefresh={refreshCategories}
          onImported={(created) => setLinks((prev) => [...created, ...prev])}
        />
      </Page>
    </AppShell>
  );
}
