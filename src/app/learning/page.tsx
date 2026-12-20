"use client";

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
      <div className="mx-auto max-w-7xl space-y-4">
        <div className="mx-auto w-full">
          <h1 className="flex flex-wrap items-center gap-2 font-display text-2xl font-semibold">
            {copy.title} <OfflineCopyBadge fromCache={fromCache} />
          </h1>
          <p className="text-sm text-muted-foreground">{copy.description}</p>
        </div>
        <PlanSuggestions max={1} />
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList aria-label="My Learning sections" className="max-w-full justify-start overflow-x-auto">
            {LEARNING_TAB_ORDER.map((tab) => {
              const Icon = TAB_ICONS[tab];
              return (
                <TabsTrigger key={tab} value={tab} className="shrink-0 gap-1.5">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{TAB_LABELS[tab]}</span>
                  <span className="rounded-full bg-background/70 px-1.5 text-[11px] font-medium tabular-nums text-muted-foreground">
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
      </div>
    </AppShell>
  );
}
