"use client";

import * as React from "react";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { useAllVideos } from "@/hooks/useAllVideos";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { listPersonalPlaylists } from "@/lib/firestore/personalPlaylists";
import { listQuizAttempts } from "@/lib/firestore/quizAttempts";
import { listCategories } from "@/lib/firestore/categoriesTags";
import { usePlan } from "@/components/plan/PlanProvider";
import { PlanHealthList } from "@/components/plan/PlanHealth";
import { getTopCategoryMastery } from "@/lib/masteryUtils";
import {
  buildCategoryNameMap, buildRoadmapFocusRows, buildGoalPaceRows, buildWeeklyActivity,
  countCompletedSince, isBrandNewUser, pickPrimaryFocus, resolveCategoryName,
} from "@/lib/dashboardUtils";
import { MotivationBanner } from "@/components/dashboard/MotivationBanner";
import { InterestsBanner } from "@/components/dashboard/InterestsBanner";
import { GetStartedSection } from "@/components/dashboard/GetStartedSection";
import { ActiveRoadmapSection } from "@/components/dashboard/ActiveRoadmapSection";
import { ActiveGoalsSection } from "@/components/dashboard/ActiveGoalsSection";
import { Sparkline, BarChart, DonutChart } from "@/components/ui/charts";
import { computeDailyPace, getGoalLinkedPlaylists, getGoalLinkedVideos } from "@/lib/goalUtils";
import { TourChip } from "@/components/tour/TourChip";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { getDueReviews } from "@/lib/reviewUtils";
import { trackLearningEvent } from "@/lib/analytics";
import { buildRecommendations } from "@/lib/recommendations";
import { findGoalsBehindPace, paceNotificationCopy, goalPaceMarker } from "@/lib/goalPace";
import { createNotificationIfAbsent, listNotifications } from "@/lib/firestore/notifications";
import { isResumeEligible } from "@/lib/watchProgress";
import { formatWatchTime } from "@/lib/utils";
import { getVideoWatchHref } from "@/lib/videoRoutes";
import { VideoCard } from "@/components/video/VideoCard";
import { toggleFavoriteAny, toggleWatchLaterAny, setPriorityAny, setWatchedAny, updateVideoStateOptimistically } from "@/lib/videoActions";
import type { PersonalPlaylist, PriorityLevel, QuizAttempt, VideoWithState } from "@/types";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import {
  Clock3, ListVideo, Star, Flag, BookOpen, PlayCircle, CheckCircle2, Sparkles, Flame, TrendingUp,
} from "lucide-react";

export default function DashboardPage() {
  return (
    <RequireAuth>
      <DashboardContent />
    </RequireAuth>
  );
}

function DashboardContent() {
  const { user, profile } = useAuth();
  const plan = usePlan();
  const { loading, fromCache, videos, patchVideo } = useAllVideos(user?.uid);
  const [playlists, setPlaylists] = React.useState<PersonalPlaylist[]>([]);
  const [categoryNames, setCategoryNames] = React.useState<Map<string, string>>(new Map());
  const [quizAttempts, setQuizAttempts] = React.useState<QuizAttempt[]>([]);

  const goals = plan.data.goals;
  const interests = plan.data.interests;
  const roadmaps = React.useMemo(
    () => plan.data.roadmaps.filter((roadmap) => !roadmap.archivedAt),
    [plan.data.roadmaps]
  );
  const roadmapProgress = React.useMemo(
    () => Object.values(plan.data.progressByRoadmap),
    [plan.data.progressByRoadmap]
  );

  React.useEffect(() => {
    if (!user?.uid) return;
    let cancelled = false;
    Promise.all([
      listPersonalPlaylists(user.uid),
      // Categories were never loaded here before, which is exactly why the
      // roadmap/coach cards showed raw category ids as titles. They're needed
      // to render a topic *name*, so they're part of the same load.
      listCategories(user.uid).catch(() => []),
    ])
      .then(([nextPlaylists, nextCategories]) => {
        if (cancelled) return;
        setPlaylists(nextPlaylists);
        setCategoryNames(buildCategoryNameMap(nextCategories));
      })
      .catch(() => {
        if (!cancelled) setPlaylists([]);
      });
    return () => { cancelled = true; };
  }, [user?.uid]);

  React.useEffect(() => {
    if (!user?.uid) return;
    listQuizAttempts(user.uid)
      .then((attempts) => {
        setQuizAttempts(attempts);
      })
      .catch(() => setQuizAttempts([]));
  }, [user?.uid]);

  // Quiz mastery needs the real category names too, so it's derived here
  // (after categoryNames loads) rather than inside the fetch above. Previously
  // this mapped id -> id, so "Your Growth" also listed raw ids as labels.
  const quizMastery = React.useMemo(() => {
    const uniqueCategories = Array.from(
      new Set(quizAttempts.map((attempt) => attempt.categoryId).filter(Boolean))
    ) as string[];
    const named = uniqueCategories.map((id) => ({ id, name: resolveCategoryName(id, categoryNames, "Other") }));
    return getTopCategoryMastery(quizAttempts, named, new Date(), 4);
  }, [quizAttempts, categoryNames]);


  const dueReviews = React.useMemo(() => getDueReviews(quizAttempts).slice(0, 1), [quizAttempts]);

  // ── Focus areas (Phase D + the title fix) ──
  // One row per interest that has a roadmap, with the real topic NAME and the
  // real current step. Now uses RoadmapProgress (step statuses) for real progress.
  const focusRows = React.useMemo(() => {
    const progressMap = new Map(roadmapProgress.map((p) => [p.roadmapId, p]));
    return buildRoadmapFocusRows(interests, roadmaps, progressMap, categoryNames);
  }, [interests, roadmaps, roadmapProgress, categoryNames]);
  const primaryFocus = React.useMemo(() => pickPrimaryFocus(focusRows), [focusRows]);

  const continueWatching = React.useMemo(() => {
    return videos.filter((video) => !!video.state && isResumeEligible(video.state)).sort((a, b) => {
      const bLast = b.state?.lastWatchedAt ? tsMillis(b.state.lastWatchedAt) : 0;
      const aLast = a.state?.lastWatchedAt ? tsMillis(a.state.lastWatchedAt) : 0;
      return bLast - aLast || (b.state?.watchedPercentage || 0) - (a.state?.watchedPercentage || 0);
    }).slice(0, 4);
  }, [videos]);

  const watchLater = React.useMemo(() => videos.filter((video) => video.state?.isWatchLater).slice(0, 4), [videos]);
  const highPriority = React.useMemo(() => videos.filter((video) => video.state?.priority === "high").slice(0, 4), [videos]);
  const favorites = React.useMemo(() => videos.filter((video) => video.state?.isFavorite).slice(0, 4), [videos]);
  const recentlyAdded = React.useMemo(() => [...videos].sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt)).slice(0, 4), [videos]);

  // ── Phase C3: Recommended for you ──
  // A smarter filter over the user's own library, not a discovery system.
  // Empty when nothing matches — rendered as nothing, per spec.
  const recommendations = React.useMemo(
    () => {
      const progressMap = new Map(roadmapProgress.map((p) => [p.roadmapId, p]));
      return buildRecommendations({
        videos,
        interests,
        roadmaps,
        roadmapProgress: progressMap,
        limit: 4,
      });
    },
    [videos, interests, roadmaps, roadmapProgress]
  );

  // ── Phase C4: behind-pace check, run on dashboard visit ──
  // Client-side on-load rather than a server cron: at this scale a scheduled
  // job is a lot of moving parts (and on the Spark plan, not available at
  // all) for a check that only needs to happen when the user is looking.
  React.useEffect(() => {
    if (!user?.uid || loading) return;
    let cancelled = false;

    void (async () => {
      try {
        const behind = findGoalsBehindPace(goals, videos);
        if (behind.length === 0) return;

        // Read existing notifications once so we don't re-notify for the same
        // goal on every single dashboard visit — that's the difference
        // between a useful nudge and noise the user learns to ignore.
        const existing = await listNotifications(user.uid, 50).catch(() => []);
        if (cancelled) return;

        const alreadyNotified = new Set(
          existing.filter((n) => n.type === "goal_pace").map((n) => goalPaceMarker(n.linkHref))
        );

        for (const entry of behind) {
          const marker = goalPaceMarker(`/goals?goal=${entry.goal.id}`);
          if (alreadyNotified.has(marker)) continue;
          await createNotificationIfAbsent(user.uid, {
            type: "goal_pace",
            title: `Behind pace: ${entry.goal.title}`,
            body: paceNotificationCopy(entry),
            linkHref: `/goals?goal=${entry.goal.id}`,
          });
          void trackLearningEvent(user.uid, "goal_behind_pace", { goalId: entry.goal.id });
        }
      } catch {
        // Best-effort: a missed nudge must never break the dashboard.
      }
    })();

    return () => { cancelled = true; };
  }, [user?.uid, loading, goals, videos]);

  const stats = React.useMemo(() => {
    const completed = videos.filter((v) => v.state?.status === "completed");
    const activeGoals = goals.filter((goal) => !goal.completed);
    const dueSoon = activeGoals.filter((goal) => {
      if (!goal.targetDate) return false;
      const target = tsMillis(goal.targetDate);
      const daysRemaining = Math.ceil((target - Date.now()) / 86400000);
      return daysRemaining >= 0 && daysRemaining <= 7;
    }).length;

    const inProgress = videos.filter((v) => v.state?.status === "in_progress").length;
    const watched = completed.length;

    return {
      videos: videos.length,
      playlists: playlists.length,
      watched,
      inProgress,
      completionPercent: videos.length > 0 ? Math.round((watched / videos.length) * 100) : 0,
      unwatched: videos.filter((v) => v.state?.status !== "completed").length,
      favorites: videos.filter((v) => v.state?.isFavorite).length,
      watchLater: videos.filter((v) => v.state?.isWatchLater).length,
      focusTopics: interests.length,
      activeGoals: activeGoals.length,
      dueSoon,
      studyMinutes: Math.round(completed.reduce((sum, video) => sum + (Number(video.durationSeconds || 0) || 0), 0) / 60),
    };
  }, [videos, playlists, goals, interests]);

  const goalRows = React.useMemo(() => buildGoalPaceRows(goals, videos as any), [goals, videos]);

  const weeklyActivity = React.useMemo(() => buildWeeklyActivity(videos), [videos]);
  const completedThisWeek = React.useMemo(() => weeklyActivity.reduce((sum, day) => sum + day.count, 0), [weeklyActivity]);

  const brandNew = React.useMemo(
    () => !loading && isBrandNewUser(interests, roadmaps, goals, videos.length),
    [loading, interests, roadmaps, goals, videos.length]
  );

  const coachingCards = React.useMemo(() => {
    const cards: Array<{ id: string; type: string; title: string; detail: string; meta: string; href: string }> = [];

    // Title is the topic NAME (via focusRows), never a raw category id.
    const focus = primaryFocus;
    if (focus) {
      cards.push({
        id: "focus",
        type: "Focus now",
        title: focus.categoryName,
        detail: `Step ${focus.currentStepIndex + 1} of ${focus.stepCount}: ${focus.currentStepTitle}`,
        meta: `${focus.progressPercent}% complete`,
        href: "/roadmap",
      });
    }

    const goal = goals.filter((item) => !item.completed).sort((a, b) => {
      const aDate = a.targetDate ? tsMillis(a.targetDate) : Number.MAX_SAFE_INTEGER;
      const bDate = b.targetDate ? tsMillis(b.targetDate) : Number.MAX_SAFE_INTEGER;
      return aDate - bDate;
    })[0];

    if (goal) {
      const pace = computeDailyPace(goal, videos, new Date());
      cards.push({
        id: `goal-${goal.id}`,
        type: "Goal pace",
        title: goal.title,
        detail: pace.status === "behind" ? "You’re a bit behind. Try a short focused session tonight." : pace.status === "overdue" ? "This goal needs attention soon." : "You’re on track — keep the streak going.",
        meta: pace.videosPerDayNeeded > 0 ? `${pace.videosPerDayNeeded} videos/day` : "Progress is healthy",
        href: "/goals",
      });
    } else {
      cards.push({
        id: "goal-empty",
        type: "Goal pace",
        title: "Create a goal",
        detail: "Set a learning target to get more personalized guidance and pace tracking.",
        meta: "No active goals yet",
        href: "/goals",
      });
    }

    const nextVideo = continueWatching[0] || highPriority[0] || favorites[0] || recentlyAdded[0];
    if (nextVideo) {
      cards.push({
        id: `video-${nextVideo.id}`,
        type: "Suggested next step",
        title: nextVideo.title,
        detail: nextVideo.state?.watchedPercentage ? `Resume from ${nextVideo.state.watchedPercentage}% progress.` : "A strong next session to keep momentum moving.",
        meta: nextVideo.state?.status === "completed" ? "Completed" : "Open video",
        href: getVideoWatchHref(nextVideo),
      });
    }

    const review = dueReviews[0];
    const reviewVideo = review ? videos.find((video) => video.id === review.videoId) : null;
    const reviewGoal = reviewVideo
      ? goals.find((goal) => {
        const linkedVideo = getGoalLinkedVideos(goal).some((item) => item.id === reviewVideo.id);
        const linkedPlaylist = getGoalLinkedPlaylists(goal).some((item) => item.id === reviewVideo.playlistId);
        return !goal.completed && (linkedVideo || linkedPlaylist);
      })
      : null;
    if (review) {
      cards.push({
        id: `review-${review.videoId}`,
        type: "Review due",
        title: reviewVideo?.title || "Review a recent quiz",
        detail: reviewGoal
          ? `Review this for your goal: ${reviewGoal.title}.`
          : review.scorePercent < 80 ? "A quick revisit will help strengthen this topic." : "Refresh this topic while it is still familiar.",
        meta: reviewGoal ? "Linked to an active goal" : `${review.ageDays} days since quiz`,
        href: reviewGoal ? "/goals" : reviewVideo ? getVideoWatchHref(reviewVideo) : "/library",
      });
    }

    return cards.slice(0, 3);
  }, [continueWatching, dueReviews, favorites, goals, highPriority, recentlyAdded, primaryFocus, videos]);

  async function handleToggleFavorite(v: VideoWithState) {
    if (!user) return;
    const next = !v.state?.isFavorite;
    try {
      await updateVideoStateOptimistically(v, { isFavorite: next }, patchVideo, () => toggleFavoriteAny(user.uid, v, next));
    } catch {
      toast.error("Couldn't update favorite status.");
    }
  }
  async function handleToggleWatchLater(v: VideoWithState) {
    if (!user) return;
    const next = !v.state?.isWatchLater;
    try {
      await updateVideoStateOptimistically(v, { isWatchLater: next, watchLaterOrder: next ? Date.now() : undefined }, patchVideo, () => toggleWatchLaterAny(user.uid, v, next));
    } catch {
      toast.error("Couldn't update Watch Later.");
    }
  }
  async function handleSetPriority(v: VideoWithState, p: PriorityLevel) {
    if (!user) return;
    try {
      await updateVideoStateOptimistically(v, { priority: p, priorityOrder: p ? Date.now() : undefined }, patchVideo, () => setPriorityAny(user.uid, v, p));
    } catch {
      toast.error("Couldn't update priority.");
    }
  }
  async function handleToggleWatched(v: VideoWithState) {
    if (!user) return;
    const watched = v.state?.status !== "completed";
    try {
      await updateVideoStateOptimistically(v, {
        status: watched ? "completed" : "not_started",
        watchedPercentage: watched ? 100 : 0,
        completedAt: watched ? v.state?.completedAt || null : null,
      }, patchVideo, () => setWatchedAny(user.uid, v, watched));
      if (watched) {
        plan.emit({
          type: "video-completed",
          categoryId: v.categoryId ?? undefined,
          videoId: v.id,
          videoTitle: v.title,
        });
      }
    } catch {
      toast.error("Couldn't update watched status.");
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-8">
        {!loading && user?.uid && (
          <InterestsBanner
            uid={user.uid}
            interests={interests}
            permanentlyDismissed={profile?.interestsBannerDismissed === true}
          />
        )}

        {/* Phase D: prominent, rotating motivation line. Sits above the stat
            strip so it is the first thing read, and is dismissible. */}
        <MotivationBanner
          input={{
            focus: primaryFocus,
            goalRows,
            recommendationCount: recommendations.length,
            completedThisWeek,
            streakDays: profile?.stats?.currentStreakDays ?? 0,
            totalVideos: videos.length,
          }}
        />

        <div className="overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-accent/10 via-card to-card p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{greeting()}, {profile?.displayName?.split(" ")[0] || "there"}</p>
              <h1 className="font-display text-3xl font-semibold">What are you learning today?</h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <OfflineCopyBadge fromCache={fromCache} />
              <TourChip tourId="welcome" />
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-tour="dash-stats">
            <StatTile icon={ListVideo} label="Videos" value={stats.videos} loading={loading} />
            <StatTile icon={BookOpen} label="Playlists" value={stats.playlists} loading={loading} />
            <StatTile icon={CheckCircle2} label="Watched" value={stats.watched} loading={loading} />
            <StatTile icon={PlayCircle} label="Study min" value={stats.studyMinutes} loading={loading} />
            <StatTile icon={Flag} label="Goals" value={stats.activeGoals} loading={loading} />
            <StatTile icon={Clock3} label="Due soon" value={stats.dueSoon} loading={loading} />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StatTile icon={Star} label="Favorites" value={stats.favorites} loading={loading} />
            <StatTile icon={Clock3} label="Watch Later" value={stats.watchLater} loading={loading} />
            <StatTile icon={Sparkles} label="Focus topics" value={stats.focusTopics} loading={loading} />
            <StatTile icon={Flame} label="Study streak" value={profile?.stats?.currentStreakDays ?? 0} loading={loading} />
          </div>

          {!loading && stats.videos > 0 && (
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Watch progress</span>
                <span>{stats.watched} of {stats.videos} watched ({Math.round((stats.watched / stats.videos) * 100)}%)</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-500"
                  style={{ width: `${Math.round((stats.watched / stats.videos) * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Phase D: get started (brand-new user).
            A first-time user gets ONE clear next action instead of a wall of
            empty charts and zeros. */}
        {brandNew && <GetStartedSection />}

        {/* Phase D: active roadmap — current step + completion. */}
        {focusRows.length > 0 && <ActiveRoadmapSection rows={focusRows} />}

        {/* Phase D: goals with pace status. */}
        {goalRows.length > 0 && <ActiveGoalsSection rows={goalRows} />}

        {plan.state.issues.length > 0 && (
          <section className="space-y-2 rounded-xl border border-border bg-card p-4">
            <h2 className="flex items-center gap-2 font-display text-base font-semibold">
              Plan health
            </h2>
            <PlanHealthList limit={3} />
          </section>
        )}

        {/* Phase D: charts. Real data only — each renders only when it has
            something to say, so a new user never sees an empty axis. */}
        {(weeklyActivity.some((day) => day.count > 0) || quizMastery.length > 0 || videos.length > 0) && (
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
              <TrendingUp className="h-4 w-4 text-accent" /> Your activity
            </h2>
            <div className="grid gap-3 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border-border bg-card p-4">
                <div className="flex items-baseline justify-between">
                  <p className="text-sm font-medium">Completed this week</p>
                  <p className="text-sm text-muted-foreground">{completedThisWeek} video{completedThisWeek === 1 ? "" : "s"}</p>
                </div>
                <Sparkline
                  values={weeklyActivity.map((day) => day.count)}
                  labels={weeklyActivity.map((day) => day.label)}
                  ariaLabel="Videos completed per day over the last seven days"
                />
                <p className="text-[11px] text-muted-foreground">
                  {completedThisWeek === 0
                    ? "Nothing finished in the last 7 days yet."
                    : `Average ${(completedThisWeek / 7).toFixed(1)} videos/day over 7 days.`}
                </p>
              </div>

              <div className="space-y-3 rounded-xl border-border bg-card p-4">
                <p className="text-sm font-medium">Library completion</p>
                <DonutChart
                  segments={[
                    { label: "Completed", value: stats.watched, className: "stroke-accent bg-accent" },
                    { label: "In progress", value: stats.inProgress, className: "stroke-primary bg-primary" },
                    { label: "Not started", value: stats.unwatched, className: "stroke-border bg-border" },
                  ]}
                  centerLabel={`${stats.completionPercent}%`}
                  centerSubLabel="of your library"
                  ariaLabel="Library completion breakdown"
                />
              </div>

              {focusRows.length > 0 && (
                <div className="space-y-3 rounded-xl border-border bg-card p-4">
                  <p className="text-sm font-medium">Progress by topic</p>
                  <BarChart
                    data={focusRows.map((row) => ({
                      label: row.categoryName,
                      value: row.completedSteps,
                      total: row.stepCount,
                    }))}
                    ariaLabel="Completed roadmap steps per focus topic against roadmap step count"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Bar shows completed steps; the lighter track is that topic&apos;s roadmap step count.
                  </p>
                </div>
              )}

              {quizMastery.length > 0 && (
                <div className="space-y-3 rounded-xl border-border bg-card p-4">
                  <p className="text-sm font-medium">Quiz mastery by topic</p>
                  <BarChart
                    data={quizMastery.map((row) => ({
                      label: row.categoryName,
                      value: Math.round(row.mastery * 100),
                    }))}
                    max={100}
                    formatValue={(value) => `${value}%`}
                    ariaLabel="Quiz mastery percentage by topic"
                  />
                </div>
              )}
            </div>
          </section>
        )}

        {/* Phase C3: recommendations. Rendered only when something actually
            matched — no empty-state card, per spec. */}
        {recommendations.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
                <Sparkles className="h-4 w-4 text-accent" /> Recommended for you
              </h2>
              <Link href="/library" className="text-sm text-muted-foreground hover:text-foreground">Browse library</Link>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {recommendations.map((item) => (
                <Link
                  key={item.video.id}
                  href={getVideoWatchHref(item.video)}
                  className="flex flex-col gap-2 rounded-lg border-border bg-background/60 p-3 transition-colors hover:border-accent/60 hover:bg-accent/5"
                >
                  <p className="line-clamp-2 text-sm font-medium">{item.video.title}</p>
                  <p className="text-[11px] text-muted-foreground">{item.video.playlistTitle}</p>
                  <p className="mt-auto line-clamp-2 text-[11px] text-accent">{item.reasonLabel}</p>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Phase D: recent activity — continue watching. */}
        {continueWatching.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
                <PlayCircle className="h-4 w-4 text-accent" /> Continue watching
              </h2>
              <Link href="/learning?tab=continue" className="text-sm text-muted-foreground hover:text-foreground">View all</Link>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              {continueWatching.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  showActions
                  onToggleFavorite={() => handleToggleFavorite(video)}
                  onToggleWatchLater={() => handleToggleWatchLater(video)}
                  onSetPriority={(p) => handleSetPriority(video, p)}
                  onToggleWatched={() => handleToggleWatched(video)}
                />
              ))}
            </div>
          </section>
        )}

        {/* Phase D: AI Learning Coach — secondary, below the real data. */}
        {coachingCards.length > 0 && (
          <section className="space-y-3 rounded-2xl border-border bg-card p-4">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
              <Sparkles className="h-4 w-4 text-accent" /> AI Learning Coach
            </h2>
            <div className="grid gap-3 md:grid-cols-3">
              {coachingCards.map((card) => (
                <Link key={card.id} href={card.href} className="block rounded-lg border-border bg-background/60 p-3 transition-colors hover:border-accent/60 hover:bg-accent/5">
                  <div className="mb-2 flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium">{card.type}</span>
                    <Badge variant="secondary">{card.meta}</Badge>
                  </div>
                  <p className="font-medium">{card.title}</p>
                  <p className="mt-2 text-sm text-muted-foreground">{card.detail}</p>
                </Link>
              ))}
            </div>
          </section>
        )}

      </div>
    </AppShell>
  );
}

function StatTile({ icon: Icon, label, value, loading }: { icon: React.ComponentType<{ className?: string }>; label: string; value: number; loading: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border/60 bg-background/70 px-3 py-3 shadow-sm">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15">
        <Icon className="h-4.5 w-4.5 text-accent" />
      </span>
      <div className="min-w-0">
        {loading ? <Skeleton className="h-6 w-8" /> : <p className="text-xl font-semibold leading-none">{value}</p>}
        <p className="truncate text-[11px] text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}


function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function tsMillis(value: any): number {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  return 0;
}
