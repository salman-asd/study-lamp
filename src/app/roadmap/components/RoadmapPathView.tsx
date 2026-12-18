"use client";

import * as React from "react";
import {
  BadgeCheck,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  GripVertical,
  Hammer,
  Rocket,
  Search,
  SkipForward,
  Target,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { SortableList } from "@/components/dnd/SortableList";
import { reconcileRoadmapProgress } from "@/lib/roadmapGoalUtils";
import {
  groupByPhase,
  phaseProgress,
  resolveStepStatus,
  stepChildren,
  stepKey,
  stepMatchesLink,
  type RoadmapPhaseGroup,
} from "@/lib/roadmapModel";
import { renumberSteps } from "@/lib/roadmapUtils";
import type { Goal, LearningRoadmap, RoadmapProgress, RoadmapStep, RoadmapStepStatus } from "@/types";

type PathFilter = "all" | "not-done" | "learning" | "this-week";

const FILTERS: { id: PathFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "not-done", label: "Not done" },
  { id: "learning", label: "Learning" },
  { id: "this-week", label: "This week" },
];

const STATUS_LABEL: Record<RoadmapStepStatus, string> = {
  todo: "Not started",
  learning: "Learning",
  done: "Done",
  skipped: "Skipped",
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function nextStatus(status: RoadmapStepStatus): RoadmapStepStatus {
  if (status === "todo") return "learning";
  if (status === "learning") return "done";
  return "todo";
}

function kindIcon(step: RoadmapStep) {
  if (step.kind === "project") return <Rocket className="h-3.5 w-3.5" aria-hidden />;
  if (step.kind === "checkpoint") return <BadgeCheck className="h-3.5 w-3.5" aria-hidden />;
  if (step.kind === "practice") return <Hammer className="h-3.5 w-3.5" aria-hidden />;
  return <BookOpen className="h-3.5 w-3.5" aria-hidden />;
}

function statusCircleClass(status: RoadmapStepStatus): string {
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

interface StepRowProps {
  step: RoadmapStep;
  index: number;
  status: RoadmapStepStatus;
  childSteps: Array<{ step: RoadmapStep; status: RoadmapStepStatus }>;
  linkedGoal: Goal | null;
  pending: boolean;
  onSetStatus: (step: RoadmapStep, status: RoadmapStepStatus) => Promise<void>;
  onOpenStep: (step: RoadmapStep) => void;
  dragHandleProps?: React.HTMLAttributes<HTMLElement> & { style?: React.CSSProperties };
}

function StepRow({
  step,
  index,
  status,
  childSteps,
  linkedGoal,
  pending,
  onSetStatus,
  onOpenStep,
  dragHandleProps,
}: StepRowProps) {
  const longPressTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFired = React.useRef(false);

  React.useEffect(() => () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  }, []);

  function clearLongPress() {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }

  function handleStatusPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    longPressFired.current = false;
    clearLongPress();
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true;
      void onSetStatus(step, "skipped");
    }, 550);
  }

  function handleStatusClick(event: React.MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    clearLongPress();
    if (longPressFired.current) {
      longPressFired.current = false;
      return;
    }
    void onSetStatus(step, nextStatus(status));
  }

  const stepLabel = `Step ${index + 1}, ${step.title}, ${STATUS_LABEL[status]}${typeof step.estHours === "number" ? `, ${step.estHours} hours` : ""}`;

  return (
    <div
      data-step-row
      data-step-key={stepKey(step)}
      tabIndex={0}
      role="group"
      aria-label={stepLabel}
      className={`rounded-lg border bg-background p-2.5 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring ${
        status === "done" ? "border-border/70 opacity-75" : "border-border"
      } ${step.optional ? "border-dashed" : ""}`}
    >
      <div className="flex items-start gap-2">
        {dragHandleProps ? (
          <button
            type="button"
            {...dragHandleProps}
            aria-label={`Drag to reorder ${step.title}`}
            className="mt-0.5 cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:text-foreground active:cursor-grabbing"
          >
            <GripVertical className="h-4 w-4" />
          </button>
        ) : null}
        <button
          type="button"
          disabled={pending}
          aria-label={`Status: ${STATUS_LABEL[status]}. Click to change.`}
          title={`${STATUS_LABEL[status]} — click to cycle, long-press or right-click to skip`}
          onPointerDown={handleStatusPointerDown}
          onPointerUp={clearLongPress}
          onPointerLeave={clearLongPress}
          onPointerCancel={clearLongPress}
          onContextMenu={(event) => {
            event.preventDefault();
            clearLongPress();
            void onSetStatus(step, status === "skipped" ? "todo" : "skipped");
          }}
          onClick={handleStatusClick}
          className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50 ${statusCircleClass(status)}`}
        >
          <StatusGlyph status={status} />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <button
              type="button"
              onClick={() => onOpenStep(step)}
              className={`text-left font-medium hover:underline ${status === "skipped" ? "line-through opacity-70" : ""} ${
                step.parentId ? "text-xs" : ""
              }`}
            >
              {step.parentId ? <span className="mr-1 text-muted-foreground">↳</span> : null}
              {step.title}
            </button>
            <span className="inline-flex items-center text-muted-foreground" title={step.kind ?? "learn"}>
              {kindIcon(step)}
            </span>
            {typeof step.estHours === "number" && (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Clock className="h-3 w-3" /> {step.estHours}h
              </span>
            )}
            {typeof step.week === "number" && (
              <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                Week {step.week}
              </Badge>
            )}
            {step.optional && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                Optional
              </Badge>
            )}
            {linkedGoal ? (
              <Badge
                variant={linkedGoal.completed ? "secondary" : "accent"}
                className="h-5 max-w-full truncate px-1.5 text-[10px]"
                title={linkedGoal.title}
              >
                <Target className="mr-1 h-3 w-3 shrink-0" />
                {linkedGoal.completed
                  ? "Goal done"
                  : linkedGoal.targetDate
                    ? `Goal: due ${linkedGoal.targetDate}`
                    : "Goal linked"}
              </Badge>
            ) : null}
          </div>

          {step.description && (
            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{step.description}</p>
          )}

          {childSteps.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5 pl-1" aria-label="Sub-topics">
              {childSteps.map(({ step: child, status: childStatus }) => {
                const done = childStatus === "done";
                return (
                  <button
                    key={stepKey(child)}
                    type="button"
                    disabled={pending}
                    aria-pressed={done}
                    aria-label={`Sub-topic ${child.title}, ${STATUS_LABEL[childStatus]}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      void onSetStatus(child, done ? "todo" : "done");
                    }}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition disabled:opacity-50 ${
                      done
                        ? "border-primary/40 bg-primary/10 text-primary"
                        : childStatus === "learning"
                          ? "border-accent/50 bg-accent/10 text-accent"
                          : "border-border bg-muted/40 text-muted-foreground hover:border-primary/40"
                    }`}
                  >
                    <span
                      className={`flex h-3 w-3 items-center justify-center rounded-sm border ${
                        done ? "border-primary bg-primary text-primary-foreground" : "border-current"
                      }`}
                      aria-hidden
                    >
                      {done ? <CheckCircle2 className="h-2.5 w-2.5" /> : null}
                    </span>
                    {child.title}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function RoadmapPathView({
  roadmap,
  progress,
  goals,
  pendingKey,
  today,
  onSetStatus,
  onOpenStep,
  onReorderSteps,
}: {
  roadmap: LearningRoadmap;
  progress: RoadmapProgress | null;
  goals: Goal[];
  pendingKey: string | null;
  today: Date;
  onSetStatus: (step: RoadmapStep, status: RoadmapStepStatus) => Promise<void>;
  onOpenStep: (step: RoadmapStep) => void;
  onReorderSteps?: (steps: RoadmapStep[]) => Promise<void>;
}) {
  const effectiveProgress = React.useMemo(
    () => reconcileRoadmapProgress(roadmap, progress ?? null),
    [roadmap, progress]
  );
  const groups = React.useMemo(() => groupByPhase(roadmap), [roadmap]);
  const [filter, setFilter] = React.useState<PathFilter>("all");
  const [query, setQuery] = React.useState("");

  const currentStep = roadmap.steps[effectiveProgress.currentStepIndex] ?? roadmap.steps[0] ?? null;
  const currentStepKey = currentStep ? stepKey(currentStep) : null;

  const initialExpanded = React.useMemo(() => {
    const group = groups.find((item) => item.steps.some((step) => stepKey(step) === currentStepKey));
    return new Set<string>(group ? [group.id] : groups.slice(0, 1).map((item) => item.id));
    // Only used for initial state; keyed by roadmap.id in the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [expanded, setExpanded] = React.useState<Set<string>>(initialExpanded);

  function toggleGroup(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const statusFor = React.useCallback(
    (step: RoadmapStep) => resolveStepStatus(step, effectiveProgress),
    [effectiveProgress]
  );

  const unfinishedWeeks = React.useMemo(() => {
    return roadmap.steps
      .filter((step) => {
        const status = resolveStepStatus(step, effectiveProgress);
        return status !== "done" && status !== "skipped" && typeof step.week === "number" && Number.isFinite(step.week);
      })
      .map((step) => step.week as number);
  }, [roadmap.steps, effectiveProgress]);
  const currentWeek = unfinishedWeeks.length > 0 ? Math.min(...unfinishedWeeks) : null;
  const weekAheadIso = React.useMemo(
    () => new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    [today]
  );

  const matchesFilter = React.useCallback(
    (step: RoadmapStep) => {
      const status = statusFor(step);
      if (filter === "not-done" && status === "done") return false;
      if (filter === "learning" && status !== "learning") return false;
      if (filter === "this-week") {
        const inWeek = typeof step.week === "number" && currentWeek !== null && step.week === currentWeek;
        const dueSoon = !!step.targetDate && step.targetDate <= weekAheadIso;
        if (!inWeek && !dueSoon) return false;
      }
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return [step.title, step.description, ...(step.details ?? [])]
        .join(" ")
        .toLowerCase()
        .includes(q);
    },
    [filter, query, statusFor, currentWeek, weekAheadIso]
  );

  const filtering = filter !== "all" || query.trim().length > 0;

  function linkedGoalFor(step: RoadmapStep): Goal | null {
    const linked = goals.filter(
      (goal) => goal.roadmapId === roadmap.id && stepMatchesLink(step, goal.roadmapStepId)
    );
    return linked.find((goal) => !goal.completed) ?? linked[0] ?? null;
  }

  function renderStepRow(
    step: RoadmapStep,
    index: number,
    groupSteps: RoadmapStep[],
    dragHandleProps?: React.HTMLAttributes<HTMLElement> & { style?: React.CSSProperties }
  ) {
    const children = stepChildren(groupSteps, stepKey(step));
    const childSteps = filtering ? children.filter((child) => matchesFilter(child)) : children;
    return (
      <StepRow
        key={stepKey(step)}
        step={step}
        index={index}
        status={statusFor(step)}
        childSteps={childSteps.map((child) => ({ step: child, status: statusFor(child) }))}
        linkedGoal={linkedGoalFor(step)}
        pending={pendingKey === stepKey(step)}
        onSetStatus={onSetStatus}
        onOpenStep={onOpenStep}
        dragHandleProps={dragHandleProps}
      />
    );
  }

  function handleGroupReorder(group: RoadmapPhaseGroup, newTopLevel: RoadmapStep[]) {
    if (!onReorderSteps) return;
    const groupsNow = groupByPhase(roadmap);
    const rebuilt: RoadmapStep[] = [];
    for (const item of groupsNow) {
      if (item.id !== group.id) {
        rebuilt.push(...item.steps);
        continue;
      }
      const childLists = new Map<string, RoadmapStep[]>();
      for (const step of item.steps) {
        if (!step.parentId) continue;
        const list = childLists.get(step.parentId);
        if (list) list.push(step);
        else childLists.set(step.parentId, [step]);
      }
      const placed = new Set<string>();
      for (const top of newTopLevel) {
        const key = stepKey(top);
        rebuilt.push(top);
        placed.add(key);
        const children = childLists.get(key) ?? item.steps.filter((child) => child.parentId && stepMatchesLink(top, child.parentId));
        for (const child of children) {
          rebuilt.push(child);
          placed.add(stepKey(child));
        }
      }
      for (const leftover of item.steps) {
        if (!placed.has(stepKey(leftover))) rebuilt.push(leftover);
      }
    }
    const renumbered = renumberSteps(rebuilt);
    void onReorderSteps(renumbered)
      .catch((error: unknown) => {
        // Parent shows the failure toast; this catch prevents unhandled rejection.
        console.error(errorMessage(error, "Unable to reorder steps."));
      });
  }

  function handleListKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return;
    const row = target.closest<HTMLElement>("[data-step-row]");
    if (!row) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-step-row]"));
      const index = rows.indexOf(row);
      if (index < 0) return;
      const next = rows[index + (event.key === "ArrowDown" ? 1 : -1)];
      if (next) {
        event.preventDefault();
        next.focus();
      }
      return;
    }
    if (target !== row) return;
    const key = row.dataset.stepKey;
    const step = roadmap.steps.find((item) => stepKey(item) === key);
    if (!step) return;
    if (event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      const status = statusFor(step);
      void onSetStatus(step, nextStatus(status));
    } else if (event.key === "Enter") {
      event.preventDefault();
      onOpenStep(step);
    }
  }

  let flatIndex = 0;
  const globalIndex = new Map<string, number>();
  for (const step of roadmap.steps) {
    globalIndex.set(stepKey(step), flatIndex);
    flatIndex += 1;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter steps">
          {FILTERS.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={filter === item.id ? "default" : "outline"}
              className="h-7 px-2.5 text-xs"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search steps"
            aria-label="Search roadmap steps"
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      <div className="space-y-3" data-path-list onKeyDown={handleListKeyDown}>
        {groups.map((group) => {
          const isExpanded = expanded.has(group.id);
          const progressSummary = phaseProgress(group.steps, effectiveProgress);
          const topSteps = group.steps.filter(
            (step) =>
              !step.parentId || !group.steps.some((candidate) => stepKey(candidate) === step.parentId)
          );
          const visibleTops = filtering
            ? topSteps.filter((step) => {
                if (matchesFilter(step)) return true;
                return stepChildren(group.steps, stepKey(step)).some((child) => matchesFilter(child));
              })
            : topSteps;
          if (filtering && visibleTops.length === 0) return null;
          const canSort = !filtering && !!onReorderSteps && visibleTops.length > 1;
          const done = progressSummary.done;
          const total = progressSummary.total;

          return (
            <section
              key={group.id}
              className={`rounded-xl border bg-card ${isExpanded ? "border-border" : "border-border/70"}`}
            >
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                aria-expanded={isExpanded}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left transition hover:bg-muted/40"
              >
                {isExpanded ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-base font-semibold">{group.title}</span>
                    {group.legacy && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                        Legacy grouping
                      </Badge>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {done} / {total} done · {progressSummary.percent}%
                    </span>
                  </span>
                  {group.summary && isExpanded && (
                    <span className="mt-0.5 block text-xs text-muted-foreground">{group.summary}</span>
                  )}
                </span>
                <Progress value={progressSummary.percent} className="hidden h-1.5 w-20 sm:block" />
              </button>

              {isExpanded && (
                <div className="space-y-2 border-t border-border/70 px-2.5 py-2.5 sm:px-3">
                  {visibleTops.length === 0 ? (
                    <p className="px-1 py-2 text-xs text-muted-foreground">No steps match this filter.</p>
                  ) : canSort ? (
                    <SortableList
                      items={visibleTops}
                      getId={(step) => stepKey(step)}
                      onReorder={(newTop) => handleGroupReorder(group, newTop)}
                      className="space-y-2"
                      renderItem={(step, dragHandleProps) =>
                        renderStepRow(step, globalIndex.get(stepKey(step)) ?? 0, group.steps, dragHandleProps)
                      }
                    />
                  ) : (
                    <div className="space-y-2">
                      {visibleTops.map((step) =>
                        renderStepRow(step, globalIndex.get(stepKey(step)) ?? 0, group.steps)
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
