"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { LearningRoadmap, RoadmapProgress, RoadmapStep, RoadmapStepStatus } from "@/types";
import { reconcileRoadmapProgress } from "@/lib/roadmapGoalUtils";
import { BookOpen, CheckCircle2, Circle, SkipForward, Target } from "lucide-react";
import { GoalFromStepForm } from "./GoalFromStepForm";
import { StepPlaylistSuggestions } from "./StepPlaylistSuggestions";

// ── Read-only view: description as a summary line, details as bullets. ──

const STATUS_LABEL: Record<RoadmapStepStatus, string> = {
  todo: "Not started",
  learning: "Learning",
  done: "Done",
  skipped: "Skipped",
};

const STATUS_BADGE_CLASS: Record<RoadmapStepStatus, string> = {
  todo: "border-border text-muted-foreground",
  learning: "border-primary/40 bg-primary/10 text-primary",
  done: "border-accent/40 bg-accent/10 text-accent",
  skipped: "border-border text-muted-foreground line-through",
};

function StatusIcon({ status }: { status: RoadmapStepStatus }) {
  if (status === "done") return <CheckCircle2 className="h-3.5 w-3.5" />;
  if (status === "learning") return <BookOpen className="h-3.5 w-3.5" />;
  if (status === "skipped") return <SkipForward className="h-3.5 w-3.5" />;
  return <Circle className="h-3.5 w-3.5" />;
}

export function RoadmapView({
  roadmap,
  categoryName,
  progress,
  onCreateGoal,
  onSetStepStatus,
}: {
  roadmap: LearningRoadmap | undefined;
  categoryName: string;
  progress?: RoadmapProgress;
  onCreateGoal: (step: RoadmapStep, index: number, linkedPlaylists: { id: string; title: string }[]) => Promise<void>;
  onSetStepStatus: (step: RoadmapStep, status: RoadmapStepStatus) => Promise<void>;
}) {
  const [goalStepIndex, setGoalStepIndex] = React.useState<number | null>(null);
  const [creatingGoal, setCreatingGoal] = React.useState(false);
  const [pendingStepOrder, setPendingStepOrder] = React.useState<number | null>(null);

  const effectiveProgress = React.useMemo(
    () => (roadmap ? reconcileRoadmapProgress(roadmap, progress ?? null) : null),
    [roadmap, progress]
  );

  if (!roadmap || roadmap.steps.length === 0 || !effectiveProgress) {
    return (
      <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
        No roadmap yet for this level. Use <strong>Generate</strong> above, or switch to{" "}
        <strong>Customize</strong> to write your own.
      </p>
    );
  }

  const stepCount = roadmap.steps.length;
  const completedSteps = effectiveProgress.completedSteps;
  const percent = stepCount > 0 ? Math.round((completedSteps / stepCount) * 100) : 0;
  const statusByStepOrder = new Map(effectiveProgress.steps.map((entry) => [entry.stepId, entry.status]));

  async function setStatus(step: RoadmapStep, status: RoadmapStepStatus) {
    setPendingStepOrder(step.order);
    try {
      await onSetStepStatus(step, status);
    } finally {
      setPendingStepOrder(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {completedSteps} of {stepCount} step{stepCount === 1 ? "" : "s"} completed
          </span>
          <span>{percent}%</span>
        </div>
        <Progress value={percent} className="h-1.5" />
      </div>

      <ol className="space-y-2">
        {roadmap.steps.map((step, index) => {
          const status = statusByStepOrder.get(String(step.order)) ?? "todo";
          const isCurrent = effectiveProgress.currentStepIndex === index;
          const busy = pendingStepOrder === step.order;

          return (
            <li
              key={`${roadmap.id}-${index}`}
              className={`rounded-md border bg-background p-3 text-sm ${
                isCurrent ? "border-accent/50" : "border-border"
              }`}
            >
              <div className="flex gap-2">
                <span
                  className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                    status === "done" ? "bg-accent/20 text-accent" : "bg-accent/10 text-accent"
                  }`}
                >
                  {status === "done" ? <CheckCircle2 className="h-3.5 w-3.5" /> : step.week ?? index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="font-medium">
                      {step.week ? <span className="text-muted-foreground">Week {step.week} — </span> : null}
                      <span className={status === "skipped" ? "line-through opacity-70" : undefined}>
                        {step.title}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${STATUS_BADGE_CLASS[status]}`}
                    >
                      <StatusIcon status={status} />
                      {STATUS_LABEL[status]}
                    </span>
                  </div>
                  {step.description && <p className="mt-0.5 text-muted-foreground">{step.description}</p>}
                  {step.details && step.details.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-muted-foreground">
                      {step.details.map((detail, i) => (
                        <li key={i}>{detail}</li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {status === "todo" && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={busy}
                          onClick={() => void setStatus(step, "learning")}
                        >
                          <BookOpen className="mr-1 h-3.5 w-3.5" /> Start
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={busy}
                          onClick={() => void setStatus(step, "done")}
                        >
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Mark done
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          disabled={busy}
                          onClick={() => void setStatus(step, "skipped")}
                        >
                          <SkipForward className="mr-1 h-3.5 w-3.5" /> Skip
                        </Button>
                      </>
                    )}
                    {status === "learning" && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={busy}
                          onClick={() => void setStatus(step, "done")}
                        >
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Mark done
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          disabled={busy}
                          onClick={() => void setStatus(step, "skipped")}
                        >
                          <SkipForward className="mr-1 h-3.5 w-3.5" /> Skip
                        </Button>
                      </>
                    )}
                    {(status === "done" || status === "skipped") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        disabled={busy}
                        onClick={() => void setStatus(step, "todo")}
                      >
                        <Circle className="mr-1 h-3.5 w-3.5" /> Reopen
                      </Button>
                    )}
                  </div>

                  {/* Phase C2: "here's a roadmap" → "here's a roadmap with
                      trackable commitments". This is the gap between Study Lamp
                      and a plain YouTube playlist. */}
                  {goalStepIndex === index ? (
                    <GoalFromStepForm
                      step={step}
                      index={index}
                      busy={creatingGoal}
                      onCancel={() => setGoalStepIndex(null)}
                      onConfirm={async (linkedPlaylists) => {
                        setCreatingGoal(true);
                        try {
                          await onCreateGoal(step, index, linkedPlaylists);
                          setGoalStepIndex(null);
                        } finally {
                          setCreatingGoal(false);
                        }
                      }}
                    />
                  ) : (
                    <div className="mt-2 flex flex-wrap items-start gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() => setGoalStepIndex(index)}
                        data-tour="r-step-goal"
                      >
                        <Target className="mr-1 h-3.5 w-3.5" /> Set a goal for this step
                      </Button>
                      <StepPlaylistSuggestions step={step} categoryName={categoryName} />
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
