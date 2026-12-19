"use client";

import * as React from "react";
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Clock,
  GripVertical,
  SkipForward,
  Target,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { reconcileRoadmapProgress } from "@/lib/roadmapGoalUtils";
import { resolveStepStatus, stepKey, stepMatchesLink } from "@/lib/roadmapModel";
import {
  buildTimelineWeeks,
  currentTimelineWeek,
  goalDateForWeek,
  weekForStep,
} from "@/lib/roadmapTimeline";
import type { Goal, LearningRoadmap, RoadmapProgress, RoadmapStep, RoadmapStepStatus } from "@/types";

const STATUS_LABEL: Record<RoadmapStepStatus, string> = {
  todo: "Not started",
  learning: "Learning",
  done: "Done",
  skipped: "Skipped",
};

function nextStatus(status: RoadmapStepStatus): RoadmapStepStatus {
  if (status === "todo") return "learning";
  if (status === "learning") return "done";
  return "todo";
}

function statusButtonClass(status: RoadmapStepStatus): string {
  if (status === "done") return "border-primary bg-primary text-primary-foreground";
  if (status === "learning") return "border-primary bg-primary/10 text-primary";
  if (status === "skipped") return "border-border bg-muted text-muted-foreground";
  return "border-border bg-background text-muted-foreground hover:border-primary/60";
}

function StatusGlyph({ status }: { status: RoadmapStepStatus }) {
  if (status === "done") return <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />;
  if (status === "learning") return <BookOpen className="h-3.5 w-3.5" aria-hidden />;
  if (status === "skipped") return <SkipForward className="h-3.5 w-3.5" aria-hidden />;
  return <Circle className="h-3.5 w-3.5" aria-hidden />;
}

function linkedGoalsByStep(
  roadmap: LearningRoadmap,
  goals: Goal[]
): Map<string, Goal> {
  const map = new Map<string, Goal>();
  for (const goal of goals) {
    if (goal.roadmapId !== roadmap.id) continue;
    for (const step of roadmap.steps) {
      if (!stepMatchesLink(step, goal.roadmapStepId)) continue;
      const key = stepKey(step);
      const existing = map.get(key);
      // Prefer an open goal so the "move goal date" offer targets live work.
      if (!existing || (existing.completed && !goal.completed)) map.set(key, goal);
    }
  }
  return map;
}

interface GoalMoveOffer {
  goal: Goal;
  week: number;
  date: string;
  stepTitle: string;
}

export function RoadmapTimelineView({
  roadmap,
  progress,
  goals,
  today,
  pendingKey,
  onSetStatus,
  onOpenStep,
  onMoveStepToWeek,
  onMoveGoalDate,
}: {
  roadmap: LearningRoadmap;
  progress: RoadmapProgress | null;
  goals: Goal[];
  today: Date;
  pendingKey: string | null;
  onSetStatus: (step: RoadmapStep, status: RoadmapStepStatus) => Promise<void>;
  onOpenStep: (step: RoadmapStep) => void;
  onMoveStepToWeek: (step: RoadmapStep, week: number | null) => Promise<boolean>;
  onMoveGoalDate?: (goal: Goal, targetDate: string) => Promise<boolean>;
}) {
  const effectiveProgress = React.useMemo(
    () => reconcileRoadmapProgress(roadmap, progress ?? null),
    [roadmap, progress]
  );
  const statusOf = React.useCallback(
    (step: RoadmapStep) => resolveStepStatus(step, effectiveProgress),
    [effectiveProgress]
  );
  const baseWeek = React.useMemo(() => currentTimelineWeek(roadmap.steps, statusOf), [roadmap.steps, statusOf]);
  const goalByStep = React.useMemo(() => linkedGoalsByStep(roadmap, goals), [roadmap, goals]);

  const weekByStep = React.useMemo(() => {
    const map = new Map<string, number | null>();
    for (const step of roadmap.steps) {
      const key = stepKey(step);
      map.set(key, weekForStep(step, goalByStep.get(key) ?? null, baseWeek, today));
    }
    return map;
  }, [roadmap.steps, goalByStep, baseWeek, today]);

  const columns = React.useMemo(
    () => buildTimelineWeeks(Array.from(weekByStep.values()), baseWeek, today),
    [weekByStep, baseWeek, today]
  );
  const weekOptions = React.useMemo(() => {
    const values = new Set(columns.map((column) => column.week));
    for (const week of weekByStep.values()) {
      if (week !== null) values.add(week);
    }
    return Array.from(values).sort((a, b) => a - b);
  }, [columns, weekByStep]);

  const stepsByColumn = React.useMemo(() => {
    const map = new Map<number, RoadmapStep[]>();
    for (const column of columns) map.set(column.week, []);
    for (const step of roadmap.steps) {
      const week = weekByStep.get(stepKey(step));
      if (week === null || week === undefined) continue;
      const bucket = map.get(week);
      if (bucket) bucket.push(step);
    }
    return map;
  }, [columns, roadmap.steps, weekByStep]);

  const unscheduledSteps = React.useMemo(
    () => roadmap.steps.filter((step) => weekByStep.get(stepKey(step)) == null),
    [roadmap.steps, weekByStep]
  );

  const [draggingKey, setDraggingKey] = React.useState<string | null>(null);
  const [dropTarget, setDropTarget] = React.useState<string | null>(null);
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [goalOffer, setGoalOffer] = React.useState<GoalMoveOffer | null>(null);
  const [goalBusy, setGoalBusy] = React.useState(false);

  async function applyWeek(step: RoadmapStep, week: number | null) {
    const key = stepKey(step);
    if (busyKey) return;
    setBusyKey(key);
    try {
      const ok = await onMoveStepToWeek(step, week);
      if (!ok || week === null) return;
      const goal = goalByStep.get(key);
      if (!goal || goal.completed || !onMoveGoalDate) return;
      const date = goalDateForWeek(week, baseWeek, today);
      if (goal.targetDate === date) return;
      setGoalOffer({ goal, week, date, stepTitle: step.title });
    } finally {
      setBusyKey((current) => (current === key ? null : current));
    }
  }

  async function acceptGoalMove() {
    if (!goalOffer || !onMoveGoalDate) return;
    setGoalBusy(true);
    try {
      const ok = await onMoveGoalDate(goalOffer.goal, goalOffer.date);
      if (ok) {
        toast.success(`Goal "${goalOffer.goal.title}" moved to ${goalOffer.date}.`);
        setGoalOffer(null);
      }
    } finally {
      setGoalBusy(false);
    }
  }

  function handleDragStart(event: React.DragEvent<HTMLDivElement>, step: RoadmapStep) {
    const key = stepKey(step);
    setDraggingKey(key);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", key);
  }

  function handleDragEnd() {
    setDraggingKey(null);
    setDropTarget(null);
  }

  function handleDragOver(event: React.DragEvent<HTMLElement>, target: string) {
    if (!draggingKey) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dropTarget !== target) setDropTarget(target);
  }

  function handleDrop(event: React.DragEvent<HTMLElement>, target: string, week: number | null) {
    event.preventDefault();
    const key = event.dataTransfer.getData("text/plain") || draggingKey;
    setDropTarget(null);
    setDraggingKey(null);
    if (!key) return;
    const step = roadmap.steps.find((item) => stepKey(item) === key);
    if (!step) return;
    const currentWeek = weekByStep.get(key) ?? null;
    if (currentWeek === week) return;
    void applyWeek(step, week);
  }

  function renderCard(step: RoadmapStep, week: number | null) {
    const key = stepKey(step);
    const status = statusOf(step);
    const linkedGoal = goalByStep.get(key) ?? null;
    const busy = busyKey === key;
    const label = `Step ${step.order + 1}, ${step.title}, ${STATUS_LABEL[status]}`;
    return (
      <div
        key={key}
        data-timeline-step
        data-step-key={key}
        draggable={!busy}
        onDragStart={(event) => handleDragStart(event, step)}
        onDragEnd={handleDragEnd}
        aria-label={label}
        className={`rounded-lg border bg-background p-2 text-xs shadow-sm transition ${
          status === "done" ? "border-border/70 opacity-80" : "border-border"
        } ${step.optional ? "border-dashed" : ""} ${draggingKey === key ? "opacity-50" : ""} ${
          week === null ? "" : "cursor-grab active:cursor-grabbing"
        }`}
      >
        <div className="flex items-start gap-1.5">
          {week !== null && (
            <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <button
            type="button"
            disabled={busy || pendingKey === key}
            aria-label={`Status: ${STATUS_LABEL[status]}. Click to change.`}
            title={`${STATUS_LABEL[status]} — click to cycle, right-click to skip`}
            onClick={() => void onSetStatus(step, nextStatus(status))}
            onContextMenu={(event) => {
              event.preventDefault();
              void onSetStatus(step, status === "skipped" ? "todo" : "skipped");
            }}
            className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50 ${statusButtonClass(status)}`}
          >
            <StatusGlyph status={status} />
          </button>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onOpenStep(step)}
              className={`block w-full text-left font-medium hover:underline ${
                status === "skipped" ? "line-through opacity-70" : ""
              }`}
            >
              {step.parentId ? <span className="mr-1 text-muted-foreground">↳</span> : null}
              {step.title}
            </button>
            {step.description ? (
              <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{step.description}</p>
            ) : null}
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {typeof step.estHours === "number" && (
                <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground">
                  <Clock className="h-3 w-3" aria-hidden /> {step.estHours}h
                </span>
              )}
              {step.optional && (
                <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                  Optional
                </Badge>
              )}
              {linkedGoal ? (
                <Badge
                  variant={linkedGoal.completed ? "secondary" : "accent"}
                  className="h-4 max-w-full truncate px-1 text-[10px]"
                  title={linkedGoal.title}
                >
                  <Target className="mr-0.5 h-2.5 w-2.5 shrink-0" aria-hidden />
                  {linkedGoal.completed
                    ? "Goal done"
                    : linkedGoal.targetDate
                      ? `Goal: ${linkedGoal.targetDate}`
                      : "Goal linked"}
                </Badge>
              ) : null}
            </div>
            <label className="mt-1.5 flex items-center gap-1 text-[10px] text-muted-foreground">
              <span className="sr-only">Move {step.title} to</span>
              <select
                aria-label={`Move ${step.title} to week`}
                value={week === null ? "unscheduled" : String(week)}
                disabled={busy}
                onChange={(event) => {
                  const value = event.target.value;
                  void applyWeek(step, value === "unscheduled" ? null : Number(value));
                }}
                className="h-7 min-w-0 rounded border border-border bg-background px-1 text-[11px] text-foreground disabled:opacity-50 sm:h-6"
              >
                <option value="unscheduled">Unscheduled</option>
                {weekOptions.map((option) => (
                  <option key={option} value={option}>
                    Week {option}
                    {option === baseWeek ? " (this week)" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p>
          Drag a step to a week, or use its <span className="font-medium text-foreground">Move to</span> menu.
          {columns.find((column) => column.isCurrent)
            ? ` This week is highlighted (${columns.find((column) => column.isCurrent)?.dateRange}).`
            : ""}
        </p>
        <span className="text-[11px]">
          {roadmap.steps.length} step{roadmap.steps.length === 1 ? "" : "s"} · {unscheduledSteps.length} unscheduled
        </span>
      </div>

      <div
        role="region"
        aria-label="Roadmap weeks"
        className="flex gap-3 overflow-x-auto pb-2"
      >
        {columns.map((column) => {
          const items = stepsByColumn.get(column.week) ?? [];
          const target = `week-${column.week}`;
          return (
            <section
              key={column.week}
              aria-label={`${column.label}, ${column.dateRange}${column.isCurrent ? ", this week" : ""}`}
              onDragOver={(event) => handleDragOver(event, target)}
              onDrop={(event) => handleDrop(event, target, column.week)}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                setDropTarget((current) => (current === target ? null : current));
              }}
              className={`min-w-[15rem] max-w-[20rem] flex-1 shrink-0 rounded-xl border p-2 transition sm:min-w-[16rem] ${
                column.isCurrent ? "border-primary/70 bg-primary/5" : "border-border bg-muted/20"
              } ${dropTarget === target ? "ring-2 ring-accent ring-offset-1 ring-offset-background" : ""}`}
            >
              <header className="mb-2 flex items-start justify-between gap-2 px-1">
                <div className="min-w-0">
                  <h3 className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                    {column.label}
                    {column.isCurrent && (
                      <Badge variant="accent" className="h-4 px-1.5 text-[10px]">
                        This week
                      </Badge>
                    )}
                  </h3>
                  <p className="text-[10px] text-muted-foreground">{column.dateRange}</p>
                </div>
                <span className="shrink-0 text-[10px] text-muted-foreground">
                  {items.length} step{items.length === 1 ? "" : "s"}
                </span>
              </header>
              <div className="space-y-2">
                {items.length > 0 ? (
                  items.map((step) => renderCard(step, column.week))
                ) : (
                  <p className="rounded-lg border border-dashed border-border/80 px-2 py-4 text-center text-[11px] text-muted-foreground">
                    Drop a step here
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <section
        aria-label="Unscheduled steps"
        onDragOver={(event) => handleDragOver(event, "unscheduled")}
        onDrop={(event) => handleDrop(event, "unscheduled", null)}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          setDropTarget((current) => (current === "unscheduled" ? null : current));
        }}
        className={`rounded-xl border border-dashed border-border bg-muted/10 p-2 transition ${
          dropTarget === "unscheduled" ? "ring-2 ring-accent ring-offset-1 ring-offset-background" : ""
        }`}
      >
        <header className="mb-2 flex flex-wrap items-baseline justify-between gap-1 px-1">
          <h3 className="text-xs font-semibold">Unscheduled</h3>
          <p className="text-[10px] text-muted-foreground">
            Steps with no week or goal date — drop a card here to clear its week.
          </p>
        </header>
        {unscheduledSteps.length > 0 ? (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {unscheduledSteps.map((step) => renderCard(step, null))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-border/80 px-2 py-3 text-center text-[11px] text-muted-foreground">
            Everything is scheduled.
          </p>
        )}
      </section>

      <Dialog
        open={!!goalOffer}
        onOpenChange={(open) => {
          if (!open && !goalBusy) setGoalOffer(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move linked goal date?</DialogTitle>
            <DialogDescription>
              {goalOffer
                ? `"${goalOffer.stepTitle}" is linked to the goal "${goalOffer.goal.title}". Move that goal's target date to ${goalOffer.date} (end of week ${goalOffer.week})?`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={goalBusy} onClick={() => setGoalOffer(null)}>
              Keep goal date
            </Button>
            <Button type="button" disabled={goalBusy} onClick={() => void acceptGoalMove()}>
              {goalBusy ? "Moving…" : "Move goal date"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
