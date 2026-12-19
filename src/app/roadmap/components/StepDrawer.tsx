"use client";

import * as React from "react";
import Link from "next/link";
import { BookOpen, CheckCircle2, Circle, Clock, ExternalLink, Library, NotebookPen, PlayCircle, SkipForward, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { PlanSuggestions } from "@/components/plan/PlanSuggestions";
import { useAuth } from "@/components/auth/AuthProvider";
import { StepResources } from "@/components/roadmap/StepResources";
import type { Goal, LearningRoadmap, RoadmapStep, RoadmapStepStatus } from "@/types";
import { GoalFromStepForm } from "./GoalFromStepForm";
import { StepPlaylistSuggestions } from "./StepPlaylistSuggestions";
import { ProgressRing } from "./ProgressRing";

const STATUS_LABEL: Record<RoadmapStepStatus, string> = {
  todo: "Not started",
  learning: "Learning",
  done: "Done",
  skipped: "Skipped",
};

const KIND_LABEL: Record<NonNullable<RoadmapStep["kind"]>, string> = {
  learn: "Learn",
  practice: "Practice",
  project: "Project",
  checkpoint: "Checkpoint",
};

function StatusIcon({ status, className = "h-4 w-4" }: { status: RoadmapStepStatus; className?: string }) {
  if (status === "done") return <CheckCircle2 className={className} />;
  if (status === "learning") return <BookOpen className={className} />;
  if (status === "skipped") return <SkipForward className={className} />;
  return <Circle className={className} />;
}

export function StepDrawer({
  open,
  onOpenChange,
  roadmap,
  step,
  stepIndex,
  phaseTitle,
  status,
  linkedGoals,
  linkedStepGoalCount,
  completedStepCount,
  totalStepCount,
  busy,
  categoryName,
  onSetStatus,
  onCreateGoal,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roadmap: LearningRoadmap | undefined;
  step: RoadmapStep | null;
  stepIndex: number | null;
  phaseTitle?: string;
  status: RoadmapStepStatus;
  linkedGoals: Goal[];
  linkedStepGoalCount: number;
  completedStepCount: number;
  totalStepCount: number;
  busy: boolean;
  categoryName?: string;
  onSetStatus: (status: RoadmapStepStatus) => Promise<void>;
  onCreateGoal: (linkedPlaylists: { id: string; title: string }[]) => Promise<void>;
}) {
  const [goalFormStep, setGoalFormStep] = React.useState<string | null>(null);
  const [creatingGoal, setCreatingGoal] = React.useState(false);
  const { user } = useAuth();
  const stepIdentity = step ? `${roadmap?.id ?? ""}:${step.id ?? ""}:${step.order}` : "";
  const goalFormOpen = goalFormStep === stepIdentity;
  const setGoalFormOpen = (open: boolean) => setGoalFormStep(open ? stepIdentity : null);

  if (!step || !roadmap) return null;
  const percent = totalStepCount > 0 ? Math.round((completedStepCount / totalStepCount) * 100) : 0;
  const childNote = step.parentId ? "Sub-topic" : undefined;
  const libraryHref = `/library?q=${encodeURIComponent(step.title)}`;
  const notesHref = `/notes?q=${encodeURIComponent(step.title)}`;

  async function handleGoalConfirm(linkedPlaylists: { id: string; title: string }[]) {
    setCreatingGoal(true);
    try {
      await onCreateGoal(linkedPlaylists);
      setGoalFormOpen(false);
    } finally {
      setCreatingGoal(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-1rem)] max-w-2xl gap-4 overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-8">
            <DialogTitle className="font-display text-xl">{step.title}</DialogTitle>
            {step.kind && (
              <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                {KIND_LABEL[step.kind]}
              </Badge>
            )}
            {step.optional && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                Optional
              </Badge>
            )}
            {childNote && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                {childNote}
              </Badge>
            )}
          </div>
          <DialogDescription className="flex flex-wrap items-center gap-2 text-xs">
            {phaseTitle && <span>Phase: {phaseTitle}</span>}
            {typeof step.week === "number" && <span>Week {step.week}</span>}
            {typeof step.estHours === "number" && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" /> {step.estHours}h
              </span>
            )}
            {stepIndex !== null && <span>Step {stepIndex + 1}</span>}
          </DialogDescription>
        </DialogHeader>

        <PlanSuggestions max={2} />

        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Step status">
            {(["todo", "learning", "done", "skipped"] as RoadmapStepStatus[]).map((next) => (
              <Button
                key={next}
                size="sm"
                variant={status === next ? "default" : "outline"}
                className="h-8 px-2.5 text-xs"
                disabled={busy}
                aria-pressed={status === next}
                onClick={() => void onSetStatus(next)}
              >
                <StatusIcon status={next} className="mr-1 h-3.5 w-3.5" />
                {STATUS_LABEL[next]}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ProgressRing percent={percent} size={34} label={`${percent}% of plan done`} />
            <div>
              <div className="font-medium text-foreground">
                {completedStepCount} / {totalStepCount} done
              </div>
              <Progress value={percent} className="mt-1 h-1.5 w-24" />
            </div>
          </div>
        </div>

        {step.description && (
          <p className="text-sm leading-relaxed text-muted-foreground">{step.description}</p>
        )}
        {step.details && step.details.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {step.details.map((detail, index) => (
              <li key={`${index}-${detail}`}>{detail}</li>
            ))}
          </ul>
        )}

        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <Target className="h-4 w-4 text-accent" /> Goals
          </h3>
          {linkedGoals.length > 0 ? (
            <div className="space-y-1.5">
              {linkedGoals.map((goal) => (
                <Link
                  key={goal.id}
                  href={`/goals?goal=${encodeURIComponent(goal.id)}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-2 text-xs hover:bg-muted/60"
                >
                  <span className="min-w-0 truncate font-medium">{goal.title}</span>
                  <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                    {goal.targetDate ? <span>Due {goal.targetDate}</span> : null}
                    <span>{goal.completed ? "Completed" : "Open"}</span>
                    <ExternalLink className="h-3 w-3" />
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No goal linked to this step yet.</p>
          )}
          {linkedStepGoalCount > 0 && (
            <p className="text-[11px] text-muted-foreground">
              {linkedStepGoalCount} goal{linkedStepGoalCount === 1 ? "" : "s"} created from this step in total.
            </p>
          )}
          {goalFormOpen ? (
            <GoalFromStepForm
              step={step}
              index={stepIndex ?? 0}
              busy={creatingGoal}
              onCancel={() => setGoalFormOpen(false)}
              onConfirm={handleGoalConfirm}
            />
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => setGoalFormOpen(true)}
            >
              <Target className="mr-1 h-3.5 w-3.5" /> Set a goal for this step
            </Button>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <PlayCircle className="h-4 w-4 text-accent" /> Resources
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline" className="h-8 text-xs">
              <Link href={libraryHref}>
                <Library className="mr-1 h-3.5 w-3.5" /> Search my library
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="h-8 text-xs">
              <Link href={notesHref}>
                <NotebookPen className="mr-1 h-3.5 w-3.5" /> Notes for this step
              </Link>
            </Button>
          </div>
          <StepPlaylistSuggestions step={step} categoryName={categoryName ?? roadmap.categoryId} />
          <div className="space-y-1.5 pt-1">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <ExternalLink className="h-3.5 w-3.5" /> Saved links
            </h4>
            <StepResources key={step.id || String(step.order)} uid={user?.uid} roadmap={roadmap} step={step} />
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">
            {status === "done"
              ? "Step complete. Linked goal suggestions appear above."
              : "Mark the step done when you finish it."}
          </p>
          <div className="flex gap-2">
            {status !== "done" ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void onSetStatus("done")}
              >
                <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Mark done
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void onSetStatus("todo")}
              >
                <Circle className="mr-1 h-3.5 w-3.5" /> Reopen
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
