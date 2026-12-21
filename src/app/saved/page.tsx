"use client";

import * as React from "react";
import { Suspense } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Skeleton } from "@/components/ui/skeleton";
import { usePlan } from "@/components/plan/PlanProvider";
import { listLinksLocalFirst } from "@/lib/firestore/links";
import { listCategories } from "@/lib/firestore/categoriesTags";
import { useLocalFirstList } from "@/hooks/useLocalFirstList";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { LinksTab } from "@/components/saved/LinksTab";
import type { Category, LinkBookmark } from "@/types";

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

  const [categoriesData, setCategoriesData] = React.useState<{ uid: string; items: Category[] } | null>(null);
  const linksLoaded = Boolean(uid) && !linksLoading;

  // Category names label roadmap chips/menus on the Links list. listCategories
  // is cached for 10 minutes, so this is only a read on a cold /saved visit.
  const categoriesUid = categoriesData?.uid;
  React.useEffect(() => {
    if (!uid || categoriesUid === uid) return;
    let cancelled = false;
    listCategories(uid)
      .then((items) => {
        if (!cancelled) setCategoriesData({ uid, items });
      })
      .catch(() => {
        if (!cancelled) setCategoriesData({ uid, items: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [uid, categoriesUid]);

  const categoryNames = React.useMemo<Record<string, string>>(() => {
    const names: Record<string, string> = {};
    if (uid && categoriesData?.uid === uid) {
      for (const category of categoriesData.items) {
        const name = (category.name ?? "").trim();
        if (category.id && name) names[category.id] = name;
      }
    }
    return names;
  }, [uid, categoriesData]);

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl font-semibold">Saved</h1>
            <p className="text-sm text-muted-foreground">
              Web pages you saved to read later.
            </p>
          </div>
          <OfflineCopyBadge fromCache={linksFromCache} />
        </div>

        <LinksTab
          uid={uid}
          links={links}
          loading={!linksLoaded}
          roadmaps={plan.state.roadmaps}
          categoryNames={categoryNames}
          onLinksChange={(updater) => setLinks((prev) => updater(prev))}
        />
      </div>
    </AppShell>
  );
}
