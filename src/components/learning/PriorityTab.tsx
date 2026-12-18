"use client";

import * as React from "react";
import { Flag } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useAllVideos } from "@/hooks/useAllVideos";
import { SortableList } from "@/components/dnd/SortableList";
import { VideoListRow } from "@/components/video/VideoListRow";
import { Skeleton } from "@/components/ui/skeleton";
import { setPriorityAny, setWatchedAny, reorderMixedList, updateVideoStateOptimistically } from "@/lib/videoActions";
import { groupVideosByPlaylist, type PlaylistGroup } from "@/lib/groupByPlaylist";
import { videoKey } from "@/lib/allVideosUtils";
import type { PriorityLevel, VideoWithState } from "@/types";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { usePlan } from "@/components/plan/PlanProvider";

type PriorityKey = "high" | "medium" | "low";

const LEVELS: { key: PriorityKey; label: string; color: string }[] = [
  { key: "high", label: "High Priority", color: "text-priorityHigh" },
  { key: "medium", label: "Medium Priority", color: "text-priorityMedium" },
  { key: "low", label: "Low Priority", color: "text-priorityLow" },
];

type LevelGroups = Record<PriorityKey, PlaylistGroup<VideoWithState>[]>;

function nowMs(): number {
  return Date.now();
}

export function PriorityTab() {
  const { user } = useAuth();
  const plan = usePlan();
  const { loading, videos, patchVideo } = useAllVideos(user?.uid);
  const groups = React.useMemo<LevelGroups>(() => {
    const byLevel: Record<PriorityKey, VideoWithState[]> = { high: [], medium: [], low: [] };
    videos.forEach((v) => {
      if (v.state?.priority) byLevel[v.state.priority].push(v);
    });
    const next = {} as LevelGroups;
    (Object.keys(byLevel) as PriorityKey[]).forEach((level) => {
      const sorted = [...byLevel[level]].sort(
        (a, b) => (a.state?.priorityOrder || 0) - (b.state?.priorityOrder || 0)
      );
      next[level] = groupVideosByPlaylist(sorted);
    });
    return next;
  }, [videos]);

  if (!user) return null;

  // Each SortableList instance lives inside one (level, playlist) group.
  // A reorder here only ever reshuffles that group's own videos array and
  // writes priorityOrder for exactly those videos — it can't move a video
  // to a different priority level or a different playlist.
  async function handleReorder(level: PriorityKey, playlistId: string | null, newOrder: VideoWithState[]) {
    const rollbacks = newOrder.map((v, index) => patchVideo(videoKey(v), { priorityOrder: index }));
    try {
      await reorderMixedList(user!.uid, newOrder, "priorityOrder");
    } catch {
      rollbacks.forEach((rollback) => rollback());
      toast.error("Couldn't save the new order.");
    }
  }

  async function handleChangeLevel(v: VideoWithState, p: PriorityLevel) {
    try {
      await updateVideoStateOptimistically(v, { priority: p, priorityOrder: p ? nowMs() : undefined }, patchVideo, () => setPriorityAny(user!.uid, v, p));
      toast.success(p ? `Moved to ${p} priority` : "Priority removed");
    } catch {
      toast.error("Couldn't update priority.");
    }
  }

  async function handleMarkWatched(v: VideoWithState) {
    const watched = v.state?.status !== "completed";
    try {
      await updateVideoStateOptimistically(v, {
        status: watched ? "completed" : "not_started",
        watchedPercentage: watched ? 100 : 0,
        completedAt: watched ? v.state?.completedAt || null : null,
      }, patchVideo, () => setWatchedAny(user!.uid, v, watched));
      if (watched) plan.emit({ type: "video-completed", categoryId: v.categoryId ?? undefined, videoId: v.id, videoTitle: v.title });
    } catch {
      toast.error("Couldn't update watched status.");
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      {loading ? (
        <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[68px] w-full rounded-lg" />)}</div>
      ) : (
        LEVELS.map(({ key, label, color }) => {
          const playlistGroups = groups[key] || [];
          const count = playlistGroups.reduce((sum, g) => sum + g.videos.length, 0);
          return (
            <section key={key} className="space-y-3">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Flag className={cn("h-4 w-4 fill-current", color)} aria-hidden="true" />
                {label} <span className="text-sm font-normal text-muted-foreground">({count})</span>
              </h2>
              {count === 0 ? (
                <p className="rounded-lg border border-dashed border-border py-6 text-center text-sm text-muted-foreground">No videos here.</p>
              ) : (
                <div className="space-y-4">
                  {playlistGroups.map((pg) => (
                    <div key={pg.playlistId ?? "other"} className="space-y-2">
                      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        {pg.playlistTitle} ({pg.videos.length})
                      </h3>
                      <SortableList
                        items={pg.videos}
                        getId={(v) => v.id}
                        onReorder={(newOrder) => handleReorder(key, pg.playlistId, newOrder)}
                        className="space-y-2"
                        renderItem={(v, dragHandleProps) => (
                          <VideoListRow
                            video={v}
                            dragHandleProps={dragHandleProps}
                            onMarkWatched={() => handleMarkWatched(v)}
                            onSetPriority={(p) => handleChangeLevel(v, p)}
                          />
                        )}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
