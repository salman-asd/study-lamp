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
import { listLinksLocalFirst } from "@/lib/firestore/links";
import { listCategories } from "@/lib/firestore/categoriesTags";
import { useLocalFirstList } from "@/hooks/useLocalFirstList";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { LinksTab } from "@/components/saved/LinksTab";
import { AddLinkDialog, type AddLinkPrefill } from "@/components/saved/AddLinkDialog";
import { ImportBookmarksDialog } from "@/components/saved/ImportBookmarksDialog";
import type { Category, LinkBookmark } from "@/types";

const EMPTY_CATEGORIES: Category[] = [];

/** Saved page: web pages saved for later. Video moments stay on their watch pages. */
export default function SavedPage() {
  return (
    <RequireAuth>
      <Suspense fallback={<div className="p-6"><Skeleton className="h-10 w-full" /></div>}>
        <SavedContent />
      </Suspense>
    </RequireAuth>
  );
}

function SavedContent() {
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
    { onError: () => toast.error("Couldn't load your saved links.") },
  );

  const [categoryData, setCategoryData] = React.useState<{ uid: string; items: Category[] } | null>(null);
  const categories = categoryData?.uid === uid ? categoryData?.items ?? EMPTY_CATEGORIES : EMPTY_CATEGORIES;

  const refreshCategories = React.useCallback(async () => {
    if (!uid) return;
    try {
      const items = await listCategories(uid);
      setCategoryData({ uid, items });
    } catch {
      // Keep whatever was already loaded; Saved still works without category names.
    }
  }, [uid]);

  React.useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    listCategories(uid)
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
          title="Saved"
          info={<p>Web pages you saved to read later.</p>}
          badge={<OfflineCopyBadge fromCache={linksFromCache} />}
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="hidden sm:inline-flex"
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
                className="hidden sm:inline-flex"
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
        />

        {!selectionActive && (
          <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-30 sm:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" className="rounded-full px-3.5 shadow-lg" aria-label="Add or import links">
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
