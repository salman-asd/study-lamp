"use client";

import * as React from "react";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Bookmark, Link2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { useAllVideos } from "@/hooks/useAllVideos";
import { usePlan } from "@/components/plan/PlanProvider";
import { listVideoBookmarksLocalFirst } from "@/lib/firestore/videoBookmarks";
import { listLinksLocalFirst } from "@/lib/firestore/links";
import { listCategories } from "@/lib/firestore/categoriesTags";
import { useLocalFirstList } from "@/hooks/useLocalFirstList";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { detectVideoPlatform } from "@/lib/video-platforms";
import { SavedVideoMomentsTab, type MomentVideoInfo } from "@/components/saved/VideoMomentsTab";
import { LinksTab } from "@/components/saved/LinksTab";
import type { Category, LinkBookmark, VideoBookmark } from "@/types";

type SavedTab = "moments" | "links";

function parseTab(value: string | null): SavedTab {
  return value === "links" ? "links" : "moments";
}

/**
 * Saved page (v13.2 BK-D2/BK5): two separate things in two tabs.
 *  - "Video moments": points inside videos (click to jump to that time).
 *  - "Links": web pages (articles, docs, tutorials) saved for later.
 * Only the tab that is shown loads its list, so opening one tab is one query.
 */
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
  const router = useRouter();
  const searchParams = useSearchParams();
  const plan = usePlan();
  const activeTab = parseTab(searchParams.get("tab"));
  const uid = user?.uid;

  const momentsKey = uid && activeTab === "moments" ? `moments:${uid}` : null;
  const linksKey = uid && activeTab === "links" ? `links:${uid}` : null;

  const {
    items: moments,
    setItems: setMoments,
    fromCache: momentsFromCache,
    loading: momentsLoading,
  } = useLocalFirstList<VideoBookmark>(
    momentsKey,
    (onFresh) => listVideoBookmarksLocalFirst(uid!, onFresh),
    { onError: () => toast.error("Couldn't load your video moments.") },
  );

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
  const momentsLoaded = Boolean(uid) && activeTab === "moments" && !momentsLoading;
  const linksLoaded = Boolean(uid) && activeTab === "links" && !linksLoading;
  const activeFromCache = activeTab === "moments" ? momentsFromCache : linksFromCache;

  // Titles/platforms for the moments tab come from the shared AllVideos cache (no extra reads).
  const { videos } = useAllVideos(activeTab === "moments" ? uid : undefined);

  const videoInfo = React.useMemo(() => {
    const map = new Map<string, MomentVideoInfo>();
    for (const video of videos) {
      map.set(video.id, {
        title: video.title,
        platform: video.platform ?? detectVideoPlatform(video.videoUrl) ?? null,
        playlistId: video.playlistId,
        personal: video.source === "personal",
      });
    }
    return map;
  }, [videos]);

  // Category names label roadmap chips/menus on the Links tab. listCategories
  // is cached for 10 minutes, so this is only a read on a cold /saved visit.
  const categoriesUid = categoriesData?.uid;
  React.useEffect(() => {
    if (!uid || activeTab !== "links" || categoriesUid === uid) return;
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
  }, [uid, activeTab, categoriesUid]);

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

  function handleTabChange(next: string) {
    const tab = parseTab(next);
    if (tab === activeTab) return;
    router.push(tab === "links" ? "/saved?tab=links" : "/saved", { scroll: false });
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl font-semibold">Saved</h1>
            <p className="text-sm text-muted-foreground">
              Two separate kinds of saves: video moments (a time inside a video) and links (a web page to read later).
            </p>
          </div>
          <OfflineCopyBadge fromCache={activeFromCache} />
        </div>

        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList aria-label="Saved sections" className="max-w-full justify-start overflow-x-auto">
            <TabsTrigger value="moments" className="shrink-0 gap-1.5">
              <Bookmark className="h-4 w-4" aria-hidden="true" />
              <span>Video moments</span>
              {momentsLoaded && (
                <span className="rounded-full bg-background/70 px-1.5 text-[11px] font-medium tabular-nums text-muted-foreground">{moments.length}</span>
              )}
            </TabsTrigger>
            <TabsTrigger value="links" className="shrink-0 gap-1.5">
              <Link2 className="h-4 w-4" aria-hidden="true" />
              <span>Links</span>
              {linksLoaded && (
                <span className="rounded-full bg-background/70 px-1.5 text-[11px] font-medium tabular-nums text-muted-foreground">{links.length}</span>
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="moments">
            <SavedVideoMomentsTab
              uid={uid}
              moments={moments}
              loading={!momentsLoaded}
              videoInfo={videoInfo}
              onRemoved={(id) =>
                setMoments((prev) => prev.filter((moment) => moment.id !== id))
              }
              onRenamed={(id, label) =>
                setMoments((prev) => prev.map((moment) => (moment.id === id ? { ...moment, label } : moment)))
              }
            />
          </TabsContent>
          <TabsContent value="links">
            <LinksTab
              uid={uid}
              links={links}
              loading={!linksLoaded}
              roadmaps={plan.state.roadmaps}
              categoryNames={categoryNames}
              onLinksChange={(updater) => setLinks((prev) => updater(prev))}
            />
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}
