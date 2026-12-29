"use client";

import { Page, PageHeader } from "@/components/layout/PageHeader";
import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TourChip } from "@/components/tour/TourChip";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-provider";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { newGoalId } from "@/lib/firestore/goals";
import { usePlan } from "@/components/plan/PlanProvider";
import { PlanSuggestions } from "@/components/plan/PlanSuggestions";
import { describeGoalLink } from "@/lib/planState";
import { listPersonalPlaylists } from "@/lib/firestore/personalPlaylists";
import { useAllVideos } from "@/hooks/useAllVideos";
import {
  describeDueDate, isGoalOverdue, isGoalDueToday, isGoalDueThisWeek,
  getGoalLinkedPlaylists, getGoalLinkedVideos, goalProgress, computeDailyPace,
  newGoalChecklistItem, sanitizeGoalChecklist,
} from "@/lib/goalUtils";
import { cn, todayKey } from "@/lib/utils";
import type { Goal, GoalChecklistItem, PersonalPlaylist, PriorityLevel } from "@/types";
import {
  Target, Trash2, Pencil, Plus, ListVideo, CalendarClock, CheckCircle2, Flag, Search, X, PlayCircle,
} from "lucide-react";
import { toast } from "sonner";
import { trackLearningEvent } from "@/lib/analytics";
import { CalendarSyncBanner, CalendarSyncReview } from "@/components/sync/CalendarSyncReview";
import { useCalendarSync } from "@/components/sync/useCalendarSync";
import { TasksSyncBanner, TasksSyncReview } from "@/components/sync/TasksSyncReview";
import { useTasksSync } from "@/components/sync/useTasksSync";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";

type FilterTab = "all" | "today" | "week" | "active" | "completed" | "overdue";
type SortMode = "dueDate" | "priority" | "newest" | "oldest" | "alphabetical";
type PriorityFormValue = "none" | "high" | "medium" | "low";
const FILTER_LABELS: Record<FilterTab, string> = {
  all: "All",
  today: "Today",
  week: "This week",
  active: "Active",
  completed: "Completed",
  overdue: "Overdue",
};

const SORT_LABELS: Record<SortMode, string> = {
  dueDate: "Due date",
  priority: "Priority",
  newest: "Newest first",
  oldest: "Oldest first",
  alphabetical: "A–Z",
};

const PRIORITY_RANK: Record<PriorityFormValue, number> = { high: 3, medium: 2, low: 1, none: 0 };

const emptyForm = {
  title: "",
  notes: "",
  targetDate: "",
  priority: "none" as PriorityFormValue,
  linkedPlaylistIds: [] as string[],
  linkedVideoIds: [] as string[],
  checklist: [] as GoalChecklistItem[],
};

export default function GoalsPage() {
  return (
    <RequireAuth>
      <GoalsContent />
    </RequireAuth>
  );
}

function GoalsContent() {
  const { user } = useAuth();
  const plan = usePlan();
  const goals = plan.data.goals;
  const confirm = useConfirm();
  const searchParams = useSearchParams();
  // A goal-pace notification links to /goals?goal=<id>. Highlighting the
  // arrived-at goal keeps that link meaningful instead of dropping the user
  // into an undifferentiated list of every goal they have.
  const highlightedGoalId = searchParams.get("goal");
  const highlightRef = React.useRef<HTMLDivElement | null>(null);
  const [playlists, setPlaylists] = React.useState<PersonalPlaylist[]>([]);
  const allVideosCache = useAllVideos(user?.uid);
  const allVideos = allVideosCache.videos;
  const loading = allVideosCache.loading || plan.loading || !plan.ready;

  const [filterTab, setFilterTab] = React.useState<FilterTab>("all");
  const [sortMode, setSortMode] = React.useState<SortMode>("dueDate");

  const [dialogOpen, setDialogOpen] = React.useState(() => searchParams.get("add") === "1");
  const [editingGoal, setEditingGoal] = React.useState<Goal | null>(null);
  const [form, setForm] = React.useState(emptyForm);
  const [videoSearch, setVideoSearch] = React.useState("");
  const [checklistText, setChecklistText] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (searchParams.get("add") !== "1") return;
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("add");
    const nextUrl = nextParams.toString();
    window.history.replaceState(window.history.state, "", nextUrl ? `${window.location.pathname}?${nextUrl}` : window.location.pathname);
  }, [searchParams]);

  // Goals come from PlanProvider; this page loads playlists for the dialog.
  // Video data uses AllVideosProvider, so visits do not re-read the library.
  // After external (Calendar/Tasks) sync writes we refresh the shared snapshot.
  React.useEffect(() => {
    if (!user) return;
    let cancelled = false;
    listPersonalPlaylists(user.uid)
      .then((pls) => {
        if (cancelled) return;
        setPlaylists(pls);
      })
      .catch((error: unknown) => {
        if (!cancelled) toast.error(error instanceof Error && error.message ? error.message : "Unable to load your playlists.");
      });
    return () => { cancelled = true; };
  }, [user]);

  // Google Calendar sync. Every call here is a READ-ONLY check; nothing is written until the user confirms in the review dialog.
  // After changes are applied the shared plan snapshot is reloaded so pulled changes appear everywhere.
  const sync = useCalendarSync({ autoCheck: true, onApplied: () => { void plan.refresh(); } });
  // Google Tasks sync: the same rule. Read-only look at a goal after it changes; the review dialog is the only way to write.
  const tasksSync = useTasksSync({ detectEnabled: true, onApplied: () => { void plan.refresh(); } });
  const tasksReviewRequested = searchParams.get("tasksReview") === "1";
  const tasksReviewOpenedRef = React.useRef(false);
  React.useEffect(() => {
    if (!tasksReviewRequested || !tasksSync.enabled || tasksReviewOpenedRef.current) return;
    tasksReviewOpenedRef.current = true;
    void tasksSync.check({ openDialog: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasksReviewRequested, tasksSync.enabled]);
  const reviewRequested = searchParams.get("calendarReview") === "1";
  const reviewOpenedRef = React.useRef(false);
  React.useEffect(() => {
    if (!reviewRequested || !sync.enabled || reviewOpenedRef.current) return;
    reviewOpenedRef.current = true;
    void sync.checkAll({ force: true, openDialog: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewRequested, sync.enabled]);

  // A highlighted goal may be filtered out of view or sorted to the bottom,
  // which would make the notification's link silently do nothing. Reset to
  // "All" so the goal the user was sent to is guaranteed to be rendered.

  const highlightVisible = React.useMemo(
    () => !!highlightedGoalId && goals.some((goal) => goal.id === highlightedGoalId),
    [highlightedGoalId, goals]
  );

  React.useEffect(() => {
    if (loading || !highlightVisible) return;
    // Wait a frame so the card exists before scrolling to it.
    const handle = requestAnimationFrame(() => {
      highlightRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => cancelAnimationFrame(handle);
  }, [loading, highlightVisible]);

  const today = todayKey();

  const stats = React.useMemo(() => ({
    total: goals.length,
    active: goals.filter((g) => !g.completed).length,
    completed: goals.filter((g) => g.completed).length,
    overdue: goals.filter((g) => isGoalOverdue(g)).length,
  }), [goals]);

  const visibleGoals = React.useMemo(() => {
    let list = [...goals];
    if (filterTab === "today") list = list.filter((g) => isGoalDueToday(g, new Date(`${today}T12:00:00`)));
    else if (filterTab === "week") list = list.filter((g) => isGoalDueThisWeek(g, new Date(`${today}T12:00:00`)));
    else if (filterTab === "active") list = list.filter((g) => !g.completed);
    else if (filterTab === "completed") list = list.filter((g) => g.completed);
    else if (filterTab === "overdue") list = list.filter((g) => isGoalOverdue(g));

    // Pin the goal a notification linked to at the top so it's the first thing
    // the user sees, regardless of the chosen sort.
    if (highlightedGoalId) {
      list.sort((a, b) => (a.id === highlightedGoalId ? -1 : b.id === highlightedGoalId ? 1 : 0));
      return list;
    }

    list.sort((a, b) => {
      if (sortMode === "alphabetical") return a.title.localeCompare(b.title);
      if (sortMode === "priority") {
        const rank = (g: Goal) => PRIORITY_RANK[(g.priority || "none") as PriorityFormValue];
        return rank(b) - rank(a);
      }
      if (sortMode === "newest") return tsMillis(b.createdAt) - tsMillis(a.createdAt);
      if (sortMode === "oldest") return tsMillis(a.createdAt) - tsMillis(b.createdAt);
      // dueDate: goals with a target date first (soonest first), undated goals last, newest-first within that group
      if (a.targetDate && b.targetDate) return a.targetDate.localeCompare(b.targetDate);
      if (a.targetDate) return -1;
      if (b.targetDate) return 1;
      return tsMillis(b.createdAt) - tsMillis(a.createdAt);
    });
    return list;
  }, [goals, filterTab, sortMode, highlightedGoalId, today]);

  function openAddDialog() {
    setEditingGoal(null);
    setForm(emptyForm);
    setVideoSearch("");
    setChecklistText("");
    setDialogOpen(true);
  }

  function openEditDialog(goal: Goal) {
    setEditingGoal(goal);
    setForm({
      title: goal.title,
      notes: goal.notes || "",
      targetDate: goal.targetDate || "",
      priority: (goal.priority || "none") as PriorityFormValue,
      linkedPlaylistIds: getGoalLinkedPlaylists(goal).map((p) => p.id),
      linkedVideoIds: getGoalLinkedVideos(goal).map((v) => v.id),
      checklist: sanitizeGoalChecklist(goal.checklist),
    });
    setVideoSearch("");
    setChecklistText("");
    setDialogOpen(true);
  }

  function toggleFormPlaylist(playlistId: string) {
    setForm((f) => ({
      ...f,
      linkedPlaylistIds: f.linkedPlaylistIds.includes(playlistId)
        ? f.linkedPlaylistIds.filter((id) => id !== playlistId)
        : [...f.linkedPlaylistIds, playlistId],
    }));
  }

  function toggleFormVideo(videoId: string) {
    setForm((f) => ({
      ...f,
      linkedVideoIds: f.linkedVideoIds.includes(videoId)
        ? f.linkedVideoIds.filter((id) => id !== videoId)
        : [...f.linkedVideoIds, videoId],
    }));
  }

  function addChecklistItem() {
    const item = newGoalChecklistItem(checklistText);
    if (!item.text) return;
    setForm((f) => ({ ...f, checklist: [...f.checklist, item].slice(0, 20) }));
    setChecklistText("");
  }

  function toggleChecklistItem(id: string) {
    setForm((f) => ({
      ...f,
      checklist: f.checklist.map((item) => item.id === id ? { ...item, done: !item.done } : item),
    }));
  }

  function removeChecklistItem(id: string) {
    setForm((f) => ({ ...f, checklist: f.checklist.filter((item) => item.id !== id) }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !form.title.trim()) return;
    setSaving(true);
    try {
      const linkedPlaylists = form.linkedPlaylistIds
        .map((id) => playlists.find((p) => p.id === id))
        .filter((p): p is PersonalPlaylist => !!p)
        .map((p) => ({ id: p.id, title: p.title }));

      const linkedVideos = form.linkedVideoIds
        .map((id) => allVideos.find((v) => v.id === id))
        .filter((v) => !!v)
        .map((v) => ({
          id: v!.id,
          playlistId: v!.playlistId ?? "",
          playlistTitle: v!.playlistTitle ?? "Personal video",
          title: v!.title,
        }));

      const input = {
        title: form.title.trim(),
        notes: form.notes.trim(),
        targetDate: form.targetDate || null,
        priority: (form.priority === "none" ? null : form.priority) as PriorityLevel,
        linkedPlaylists,
        linkedVideos,
        checklist: sanitizeGoalChecklist(form.checklist),
      };

      if (editingGoal) {
        const ok = await plan.apply({ type: "update-goal", goalId: editingGoal.id, patch: input });
        if (!ok) return;
        toast.success("Goal updated");
        if ((editingGoal.targetDate ?? null) !== (input.targetDate ?? null)) {
          plan.emit({ type: "goal-due-date-changed", goalId: editingGoal.id, targetDate: input.targetDate });
        }
        void sync.checkGoal(editingGoal.id);
        void tasksSync.checkGoal(editingGoal.id);
      } else {
        const goalId = newGoalId(user.uid);
        const ok = await plan.apply({ type: "create-goal", goalId, input });
        if (!ok) return;
        toast.success("Goal added");
        void sync.checkGoal(goalId);
        void tasksSync.checkGoal(goalId);
      }
      setDialogOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(goal: Goal, completed: boolean) {
    if (!user) return;
    const ok = await plan.apply({ type: "complete-goal", goalId: goal.id, completed });
    if (!ok) return;
    void sync.checkGoal(goal.id);
    void tasksSync.checkGoal(goal.id);
    if (completed) {
      void trackLearningEvent(user.uid, "goal_completed", { goalId: goal.id });
      toast.success("Nice work! Goal marked complete.");
      plan.emit({ type: "goal-completed", goalId: goal.id, goalTitle: goal.title });
    }
  }

  const [deletingGoalId, setDeletingGoalId] = React.useState<string | null>(null);

  async function handleDelete(goal: Goal) {
    if (!user) return;
    if (!(await confirm({
      title: "Delete goal?",
      description: `Delete the goal "${goal.title}"?`,
      confirmLabel: "Delete",
      tone: "danger",
    }))) return;
    setDeletingGoalId(goal.id);
    try {
      const ok = await plan.apply({ type: "delete-goal", goalId: goal.id });
      if (!ok) return;
      toast.success("Goal deleted");
      plan.emit({ type: "goal-deleted", goalId: goal.id, goalTitle: goal.title });
    } finally {
      setDeletingGoalId(null);
    }
  }

  const filteredVideoOptions = React.useMemo(() => {
    const q = videoSearch.trim().toLowerCase();
    const base = q ? allVideos.filter((v) => v.title.toLowerCase().includes(q)) : allVideos;
    // Cap the rendered list — with hundreds/thousands of personal videos,
    // rendering every match at once isn't necessary; typing narrows it down.
    return base.slice(0, 60);
  }, [allVideos, videoSearch]);

  return (
    <AppShell>
      <Page width="form" className="max-sm:pb-24">
        <PageHeader
          title="Goals"
          info={<p>Set intentions, track deadlines, and link goals to playlists or individual videos so progress adds up automatically.</p>}
          badge={<><OfflineCopyBadge fromCache={allVideosCache.fromCache} /><TourChip tourId="goals" /></>}
        />

        <CalendarSyncBanner sync={sync} />
        <TasksSyncBanner sync={tasksSync} />
        <PlanSuggestions />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-tour="g-stats">
          <StatTile icon={Target} label="Total" value={stats.total} loading={loading} />
          <StatTile icon={Flag} label="Active" value={stats.active} loading={loading} />
          <StatTile icon={CheckCircle2} label="Completed" value={stats.completed} loading={loading} />
          <StatTile icon={CalendarClock} label="Overdue" value={stats.overdue} loading={loading} tone={stats.overdue > 0 ? "danger" : undefined} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs value={filterTab} onValueChange={(v) => setFilterTab(v as FilterTab)}>
            <TabsList>
              {(Object.keys(FILTER_LABELS) as FilterTab[]).map((tab) => (
                <TabsTrigger key={tab} value={tab}>{FILTER_LABELS[tab]}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <div className="flex items-center gap-2">
            <Label className="text-xs text-muted-foreground">Sort</Label>
            <Select value={sortMode} onValueChange={(v) => setSortMode(v as SortMode)}>
              <SelectTrigger className="w-[150px]">
                <SelectValue placeholder="Sort" />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(SORT_LABELS) as SortMode[]).map((mode) => (
                  <SelectItem key={mode} value={mode}>{SORT_LABELS[mode]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button className="hidden sm:inline-flex" onClick={openAddDialog} data-tour="g-new"><Plus /> Add goal</Button>
          </div>
        </div>

        <div className="space-y-2">
          {loading ? (
            Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-lg" />)
          ) : visibleGoals.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
              <Target className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
              {filterTab === "all"
                ? "No goals yet. Add your first one above."
                : `No ${FILTER_LABELS[filterTab].toLowerCase()} goals.`}
            </p>
          ) : (
            visibleGoals.map((g) => {
              const due = describeDueDate(g.targetDate, g.completed, new Date(`${today}T12:00:00`));
              const linkedPlaylists = getGoalLinkedPlaylists(g);
              const linkedVideos = getGoalLinkedVideos(g);
              const progress = goalProgress(g, allVideos);
              const progressPercent = progress.percent;
              const pace = computeDailyPace(g, allVideos, new Date(`${today}T12:00:00`));
              const hasLinkedContent = linkedPlaylists.length > 0 || linkedVideos.length > 0;

              const isHighlighted = g.id === highlightedGoalId;

              return (
                <Card
                  key={g.id}
                  ref={isHighlighted ? (el) => { highlightRef.current = el; } : undefined}
                  className={cn(
                    g.completed ? "opacity-70" : "",
                    isHighlighted && "border-accent ring-1 ring-accent/40"
                  )}
                >
                  <CardContent className="space-y-2.5 p-3.5">
                    <div className="flex items-start gap-3">
                      <Checkbox
                        className="mt-0.5"
                        checked={g.completed}
                        onCheckedChange={(v) => handleToggle(g, !!v)}
                        aria-label={`Mark "${g.title}" ${g.completed ? "incomplete" : "complete"}`}
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={g.completed ? "text-sm text-muted-foreground line-through" : "text-sm font-medium"}>{g.title}</span>
                          {g.priority && (
                            <Badge variant={g.priority === "high" ? "priorityHigh" : g.priority === "medium" ? "priorityMedium" : "priorityLow"}>
                              {g.priority}
                            </Badge>
                          )}
                          {due.label && (
                            <Badge variant={due.status === "overdue" ? "destructive" : due.status === "today" || due.status === "soon" ? "accent" : "outline"}>
                              {due.label}
                            </Badge>
                          )}
                          {(() => {
                            const link = describeGoalLink(g, plan.data);
                            if (!link.label) return null;
                            return (
                              <Link href="/roadmap" title={link.roadmap ? `${link.roadmap.level} roadmap` : undefined}>
                                <Badge variant="outline" className="font-normal hover:bg-secondary">{link.label}</Badge>
                              </Link>
                            );
                          })()}
                        </div>
                        {g.notes && <p className="text-xs text-muted-foreground">{g.notes}</p>}

                        {hasLinkedContent && (
                          <div className="space-y-1.5 pt-1">
                            {linkedPlaylists.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <ListVideo className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                {linkedPlaylists.map((p) => (
                                  <Link key={p.id} href={`/playlists/${p.id}`}>
                                    <Badge variant="outline" className="font-normal hover:bg-secondary">{p.title}</Badge>
                                  </Link>
                                ))}
                              </div>
                            )}
                            {linkedVideos.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <PlayCircle className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                {linkedVideos.map((v) => (
                                  <Link key={v.id} href={`/playlists/${v.playlistId}/${v.id}`}>
                                    <Badge variant="outline" className="font-normal hover:bg-secondary">{v.title}</Badge>
                                  </Link>
                                ))}
                              </div>
                            )}
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                              <span>Progress</span>
                              <span>{progress.watched} of {progress.total} complete ({progressPercent}%)</span>
                            </div>
                            <Progress value={progressPercent} className="h-1.5" />
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                              <span>Daily pace</span>
                              <span className={pace.status === "overdue" ? "text-destructive" : pace.status === "behind" ? "text-amber-600" : "text-emerald-600"}>
                                {pace.status === "ahead" ? "Ahead" : pace.status === "on-track" ? "On track" : pace.status === "behind" ? "Behind" : "Overdue"}
                                {pace.videosPerDayNeeded > 0 ? ` · ${pace.videosPerDayNeeded}/day` : ""}
                              </span>
                            </div>
                          </div>
                        )}
                        {progress.total > 0 && !hasLinkedContent && (
                          <div className="space-y-1.5 pt-1">
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                              <span>Progress</span>
                              <span>{progress.watched} of {progress.total} complete ({progressPercent}%)</span>
                            </div>
                            <Progress value={progressPercent} className="h-1.5" />
                          </div>
                        )}
                        {!g.completed && progressPercent === 100 && progress.total > 0 && (
                          <Button size="sm" variant="outline" className="mt-1" onClick={() => handleToggle(g, true)}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Mark complete
                          </Button>
                        )}
                        {g.checklist && g.checklist.length > 0 && (
                          <details className="pt-1">
                            <summary className="cursor-pointer text-xs text-muted-foreground">
                              Checklist · {progress.checklistDone}/{progress.checklistTotal}
                            </summary>
                            <div className="mt-1.5 space-y-1">
                              {g.checklist.map((item) => (
                                <div key={item.id} className="flex items-center gap-2 text-xs">
                                  <Checkbox checked={item.done} disabled aria-label={item.text} />
                                  <span className={cn(item.done && "text-muted-foreground line-through")}>{item.text}</span>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button variant="ghost" size="icon" onClick={() => openEditDialog(g)} aria-label="Edit goal"><Pencil className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" onClick={() => handleDelete(g)} aria-label="Delete goal" loading={deletingGoalId === g.id}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      </Page>


      {/*
        Modal structure fix:
        - DialogContent is a fixed-height flex column (`flex flex-col`) capped at
          90dvh (dvh, not vh, so mobile browser chrome doesn't clip it) and width
          is `calc(100%-2rem)` so it never touches the screen edges on small phones.
        - `p-0 gap-0` removes the built-in padding so header/body/footer can each
          control their own spacing and borders — this is what makes it look like
          one continuous sheet instead of a box with dead space at the bottom.
        - Only the middle section (`overflow-y-auto`) scrolls. Header and footer
          are pinned via `shrink-0`, which is what stops the "huge empty area":
          previously the *whole dialog* sized itself to content-when-short and
          only clipped when content overflowed, leaving leftover blank space.
        - `overflow-x-hidden` on the body is a safety net; the real horizontal
          scroll came from the video row's playlist-name span (see below).
      */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg flex-col gap-0 overflow-hidden p-0 sm:w-full">
          <DialogHeader className="shrink-0 border-b border-border px-4 py-3.5 sm:px-6">
            <DialogTitle>{editingGoal ? "Edit Goal" : "Add Goal"}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6">
              <div className="space-y-1.5">
                <Label>Title</Label>
                <Input
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="e.g. Learn English"
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <Label>Notes (optional)</Label>
                <Textarea
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Why this matters, or what 'done' looks like"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Due date (optional)</Label>
                  <Input
                    type="date"
                    value={form.targetDate}
                    onChange={(e) => setForm((f) => ({ ...f, targetDate: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Priority</Label>
                  <Select value={form.priority} onValueChange={(v) => setForm((f) => ({ ...f, priority: v as PriorityFormValue }))}>
                    <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      <SelectItem value="high">High</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                      <SelectItem value="low">Low</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Playlists ({form.linkedPlaylistIds.length} selected)</Label>
                {playlists.length === 0 ? (
                  <p className="text-xs text-muted-foreground">You don&apos;t have any personal playlists yet.</p>
                ) : (
                  <div className="max-h-36 space-y-0.5 overflow-y-auto overflow-x-hidden rounded-md border border-input p-1.5">
                    {playlists.map((p) => (
                      <label key={p.id} className="flex min-w-0 cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-secondary">
                        <Checkbox className="shrink-0" checked={form.linkedPlaylistIds.includes(p.id)} onCheckedChange={() => toggleFormPlaylist(p.id)} />
                        <span className="min-w-0 flex-1 truncate" title={p.title}>{p.title}</span>
                        <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">{p.videoCount} videos</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>Individual videos ({form.linkedVideoIds.length} selected)</Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    value={videoSearch}
                    onChange={(e) => setVideoSearch(e.target.value)}
                    placeholder="Search your videos by title"
                    className="pl-8 text-sm"
                  />
                </div>
                {form.linkedVideoIds.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {form.linkedVideoIds.map((id) => {
                      const v = allVideos.find((video) => video.id === id);
                      if (!v) return null;
                      return (
                        <Badge key={id} variant="secondary" className="max-w-full gap-1 pr-1 font-normal">
                          <span className="max-w-[160px] truncate" title={v.title}>{v.title}</span>
                          <button type="button" onClick={() => toggleFormVideo(id)} aria-label={`Remove ${v.title}`} className="shrink-0 rounded-full p-0.5 hover:bg-background/60">
                            <X className="h-3 w-3" />
                          </button>
                        </Badge>
                      );
                    })}
                  </div>
                )}
                <div className="max-h-36 space-y-0.5 overflow-y-auto overflow-x-hidden rounded-md border border-input p-1.5">
                  {filteredVideoOptions.length === 0 ? (
                    <p className="px-1.5 py-2 text-xs text-muted-foreground">
                      {videoSearch ? "No videos match that search." : "You don't have any personal videos yet."}
                    </p>
                  ) : (
                    filteredVideoOptions.map((v) => (
                      <label key={v.id} className="flex min-w-0 cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-secondary">
                        <Checkbox className="shrink-0" checked={form.linkedVideoIds.includes(v.id)} onCheckedChange={() => toggleFormVideo(v.id)} />
                        {/*
                          These two spans previously caused horizontal scroll: the
                          playlist-name span had `shrink-0` + `truncate` with no
                          max-width, so `truncate` had nothing to clip against and
                          the row (and the whole dialog) stretched to fit the full
                          text. Now both are properly truncated and clipped, with
                          `title` giving a native hover tooltip for the full text
                          instead of adding a scrollbar inside a tiny list row.
                        */}
                        <span className="min-w-0 flex-1 truncate" title={v.title}>{v.title}</span>
                        <span className="max-w-[30%] shrink-0 truncate text-xs text-muted-foreground sm:max-w-[140px]" title={v.playlistTitle}>
                          {v.playlistTitle}
                        </span>
                      </label>
                    ))
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  A video counted through a linked playlist above won&apos;t be counted twice even if you also pick it here.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label>Checklist ({form.checklist.length}/20)</Label>
                <div className="flex gap-2">
                  <Input
                    value={checklistText}
                    onChange={(e) => setChecklistText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addChecklistItem();
                      }
                    }}
                    placeholder="Add a milestone"
                   
                    maxLength={200}
                  />
                  <Button type="button" variant="outline" onClick={addChecklistItem} disabled={!checklistText.trim() || form.checklist.length >= 20}>
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                {form.checklist.length > 0 && (
                  <div className="space-y-1 rounded-md border border-input p-1.5">
                    {form.checklist.map((item) => (
                      <div key={item.id} className="flex items-center gap-2 rounded px-1.5 py-1">
                        <Checkbox checked={item.done} onCheckedChange={() => toggleChecklistItem(item.id)} aria-label={`Mark ${item.text} ${item.done ? "not done" : "done"}`} />
                        <span className={cn("min-w-0 flex-1 text-sm", item.done && "text-muted-foreground line-through")}>{item.text}</span>
                        <Button type="button" variant="ghost" size="icon" onClick={() => removeChecklistItem(item.id)} aria-label={`Remove ${item.text}`}>
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <DialogFooter className="shrink-0 gap-2 border-t border-border px-4 py-3.5 sm:px-6">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving || !form.title.trim()}>{saving ? "Saving…" : editingGoal ? "Save changes" : "Add Goal"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <CalendarSyncReview sync={sync} />
      <TasksSyncReview sync={tasksSync} />
    </AppShell>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
  loading,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  loading: boolean;
  tone?: "danger";
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border/60 bg-background/70 px-3 py-3 shadow-sm">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone === "danger" ? "bg-destructive/15" : "bg-accent/15"}`}>
        <Icon className={`h-4.5 w-4.5 ${tone === "danger" ? "text-destructive" : "text-accent"}`} />
      </span>
      <div className="min-w-0">
        {loading ? <Skeleton className="h-6 w-8" /> : <p className={`text-xl font-semibold leading-none ${tone === "danger" && value > 0 ? "text-destructive" : ""}`}>{value}</p>}
        <p className="truncate text-xs text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

function tsMillis(value: any): number {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  return 0;
}