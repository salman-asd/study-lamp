"use client";

import { Page, PageHeader } from "@/components/layout/PageHeader";
import * as React from "react";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Clock, Flag, PlayCircle, Star, type LucideIcon } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { useAllVideos } from "@/hooks/useAllVideos";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ContinueTab } from "@/components/learning/ContinueTab";
import { WatchLaterTab } from "@/components/learning/WatchLaterTab";
import { PriorityTab } from "@/components/learning/PriorityTab";
import { FavoritesTab } from "@/components/learning/FavoritesTab";
import { LEARNING_TAB_COPY, LEARNING_TAB_ORDER, learningTabHref, parseLearningTab, type LearningTab } from "@/lib/learningTabs";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { isResumeEligible } from "@/lib/watchProgress";
import { PlanSuggestions } from "@/components/plan/PlanSuggestions";

const TAB_ICONS: Record<LearningTab, LucideIcon> = {
  continue: PlayCircle,
  "watch-later": Clock,
  priority: Flag,
  favorites: Star,
};

const TAB_LABELS: Record<LearningTab, string> = {
  continue: "Continue",
  "watch-later": "Watch Later",
  priority: "Priority",
  favorites: "Favorites",
};

export default function LearningPage() {
  return (
    <RequireAuth>
      <Suspense fallback={<div className="p-6"><Skeleton className="h-10 w-full" /></div>}>
        <LearningContent />
      </Suspense>
    </RequireAuth>
  );
}

function LearningContent() {
  const { user } = useAuth();
  const { videos, fromCache } = useAllVideos(user?.uid);
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = parseLearningTab(searchParams.get("tab"));

  const counts = React.useMemo<Record<LearningTab, number>>(() => ({
    continue: videos.filter((video) => !!video.state && isResumeEligible(video.state)).length,
    "watch-later": videos.filter((video) => video.state?.isWatchLater).length,
    priority: videos.filter((video) => !!video.state?.priority).length,
    favorites: videos.filter((video) => video.state?.isFavorite).length,
  }), [videos]);

  const copy = LEARNING_TAB_COPY[activeTab];

  function handleTabChange(next: string) {
    const tab = parseLearningTab(next);
    if (tab === activeTab) return;
    router.push(learningTabHref(tab), { scroll: false });
  }

  return (
    <AppShell>
      <Page width="full">
        <PageHeader title={copy.title} info={<p>{copy.description}</p>} badge={<OfflineCopyBadge fromCache={fromCache} />} />
        <PlanSuggestions max={1} />
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList aria-label="My Learning sections" className="grid h-auto w-full grid-cols-2 gap-0.5 sm:inline-flex sm:h-(--control-h) sm:w-auto sm:justify-start">
            {LEARNING_TAB_ORDER.map((tab) => {
              const Icon = TAB_ICONS[tab];
              return (
                <TabsTrigger key={tab} value={tab} className="h-(--control-h) justify-center gap-1.5 sm:h-full">
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{TAB_LABELS[tab]}</span>
                  <span className="inline-flex items-center rounded-full bg-background/70 px-1.5 py-0.5 text-xs font-medium leading-none tabular-nums text-muted-foreground">
                    {counts[tab]}
                  </span>
                </TabsTrigger>
              );
            })}
          </TabsList>
          <TabsContent value="continue"><ContinueTab /></TabsContent>
          <TabsContent value="watch-later"><WatchLaterTab /></TabsContent>
          <TabsContent value="priority"><PriorityTab /></TabsContent>
          <TabsContent value="favorites"><FavoritesTab /></TabsContent>
        </Tabs>
      </Page>
    </AppShell>
  );
}
