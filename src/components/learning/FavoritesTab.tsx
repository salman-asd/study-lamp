"use client";

import { useAuth } from "@/components/auth/AuthProvider";
import { useAllVideos } from "@/hooks/useAllVideos";
import { VideoGrid } from "@/components/video/VideoGrid";
import { toggleFavoriteAny, toggleWatchLaterAny, setPriorityAny, setWatchedAny, updateVideoStateOptimistically } from "@/lib/videoActions";
import type { PriorityLevel, VideoWithState } from "@/types";
import { toast } from "sonner";
import { usePlan } from "@/components/plan/PlanProvider";

function nowMs(): number {
  return Date.now();
}

export function FavoritesTab() {
  const { user } = useAuth();
  const plan = usePlan();
  const { loading, videos, patchVideo } = useAllVideos(user?.uid);
  const favorites = videos.filter((v) => v.state?.isFavorite);

  async function handleUnfavorite(video: VideoWithState) {
    if (!user) return;
    try {
      await updateVideoStateOptimistically(video, { isFavorite: false }, patchVideo, () => toggleFavoriteAny(user.uid, video, false));
      toast.success("Removed from favorites");
    } catch {
      toast.error("Couldn't update favorite status.");
    }
  }
  async function handleToggleWatchLater(video: VideoWithState) {
    if (!user) return;
    const next = !video.state?.isWatchLater;
    try {
      await updateVideoStateOptimistically(video, { isWatchLater: next, watchLaterOrder: next ? nowMs() : undefined }, patchVideo, () => toggleWatchLaterAny(user.uid, video, next));
    } catch {
      toast.error("Couldn't update Watch Later.");
    }
  }
  async function handleSetPriority(video: VideoWithState, p: PriorityLevel) {
    if (!user) return;
    try {
      await updateVideoStateOptimistically(video, { priority: p, priorityOrder: p ? nowMs() : undefined }, patchVideo, () => setPriorityAny(user.uid, video, p));
    } catch {
      toast.error("Couldn't update priority.");
    }
  }
  async function handleToggleWatched(video: VideoWithState) {
    if (!user) return;
    const watched = video.state?.status !== "completed";
    try {
      await updateVideoStateOptimistically(video, {
        status: watched ? "completed" : "not_started",
        watchedPercentage: watched ? 100 : 0,
        completedAt: watched ? video.state?.completedAt || null : null,
      }, patchVideo, () => setWatchedAny(user.uid, video, watched));
      if (watched) plan.emit({ type: "video-completed", categoryId: video.categoryId ?? undefined, videoId: video.id, videoTitle: video.title });
    } catch {
      toast.error("Couldn't update watched status.");
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <VideoGrid
        videos={favorites}
        loading={loading}
        emptyTitle="No favorites yet"
        emptyHint='Tap the star on any video to add it here.'
        showActions
        onToggleFavorite={handleUnfavorite}
        onToggleWatchLater={handleToggleWatchLater}
        onSetPriority={handleSetPriority}
        onToggleWatched={handleToggleWatched}
      />
    </div>
  );
}
