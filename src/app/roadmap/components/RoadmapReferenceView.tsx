"use client";

import * as React from "react";
import { CheckCircle2, ExternalLink, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { reconcileRoadmapProgress } from "@/lib/roadmapGoalUtils";
import { MAX_ROADMAP_STEPS, resolveStepStatus } from "@/lib/roadmapModel";
import { coverage, matchConceptToStep, type CoverageStepInput } from "@/lib/roadmapCoverage";
import type { LearningRoadmap, RoadmapProgress, RoadmapStepStatus } from "@/types";
import { RoadmapDiagram } from "./RoadmapDiagram";

const STATUS_LEGEND: { status: RoadmapStepStatus; label: string; className: string }[] = [
  { status: "todo", label: "Not started", className: "border-dashed border-primary/65 bg-background text-foreground" },
  { status: "learning", label: "Learning", className: "border-accent bg-accent/20 text-foreground" },
  { status: "done", label: "Done", className: "border-primary bg-primary text-primary-foreground" },
  { status: "skipped", label: "Skipped", className: "border-border bg-muted text-muted-foreground line-through" },
];

export function RoadmapReferenceView({
  categoryName,
  subtopics,
  roadmap,
  progress,
  onAddTopic,
}: {
  categoryName: string;
  subtopics: string[];
  roadmap: LearningRoadmap;
  progress: RoadmapProgress | null;
  onAddTopic?: (concept: string) => Promise<boolean>;
}) {
  const effectiveProgress = React.useMemo(
    () => reconcileRoadmapProgress(roadmap, progress ?? null),
    [roadmap, progress]
  );

  const coverageSteps = React.useMemo<CoverageStepInput[]>(
    () =>
      roadmap.steps.map((step) => ({
        id: step.id,
        order: step.order,
        title: step.title,
        status: resolveStepStatus(step, effectiveProgress),
      })),
    [roadmap.steps, effectiveProgress]
  );

  const nodeStatus = React.useCallback(
    (label: string): RoadmapStepStatus | null => {
      const hit = matchConceptToStep(label, coverageSteps);
      return hit ? (hit.step.status ?? "todo") : null;
    },
    [coverageSteps]
  );

  const [addingLabel, setAddingLabel] = React.useState<string | null>(null);
  const atStepLimit = roadmap.steps.length >= MAX_ROADMAP_STEPS;

  async function handleAdd(concept: string) {
    if (!onAddTopic || addingLabel) return;
    setAddingLabel(concept);
    try {
      const ok = await onAddTopic(concept);
      if (ok) toast.success(`Added "${concept}" to your plan.`);
    } finally {
      setAddingLabel(null);
    }
  }

  return (
    <div className="space-y-3">
      <RoadmapDiagram
        categoryName={categoryName}
        subtopics={subtopics}
        roadmap={roadmap}
        nodeStatus={nodeStatus}
        footer={(info) => {
          if (info.loading && !info.matched) {
            return (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading roadmap.sh reference…
              </p>
            );
          }
          if (!info.matched) {
            return (
              <Card>
                <CardContent className="space-y-1 p-4">
                  <h3 className="font-display text-base font-semibold">Coverage check</h3>
                  <p className="text-xs text-muted-foreground">
                    {info.error
                      ? `The roadmap.sh reference could not be loaded (${info.error}), so there is no reference to check.`
                      : "No roadmap.sh topic matched this category, so there is no reference curriculum to compare your plan with yet."}
                  </p>
                </CardContent>
              </Card>
            );
          }

          const result = coverage(info.concepts, coverageSteps);
          return (
            <Card>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <h3 className="font-display text-base font-semibold">Coverage check</h3>
                    <p className="text-sm">
                      My plan covers{" "}
                      <span className="font-semibold">{result.covered}</span> of{" "}
                      <span className="font-semibold">{result.total}</span> reference topics (
                      <span className="font-semibold">{result.percent}%</span>).
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Topic names are read live from{" "}
                      {info.sourceUrl && info.title ? (
                        <a
                          href={info.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-accent hover:underline"
                        >
                          {info.title} <ExternalLink className="inline h-3 w-3" />
                        </a>
                      ) : (
                        "roadmap.sh"
                      )}{" "}
                      — only names are compared; no roadmap.sh text is stored.
                    </p>
                  </div>
                  <Badge variant={result.percent >= 80 ? "default" : "secondary"} className="shrink-0">
                    {result.percent}% covered
                  </Badge>
                </div>

                <Progress value={result.percent} className="h-2" aria-label="Reference coverage" />

                <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                  <span className="font-medium text-foreground">Node colours:</span>
                  {STATUS_LEGEND.map((item) => (
                    <span
                      key={item.status}
                      className={`inline-flex items-center rounded border px-1.5 py-0.5 ${item.className}`}
                    >
                      {item.label}
                    </span>
                  ))}
                </div>

                {result.total === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No topic names could be extracted from the reference graph.
                  </p>
                ) : result.missing.length === 0 ? (
                  <p className="flex items-start gap-1.5 text-xs text-primary">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                    Your plan covers every reference topic. Use the Path, Map and Timeline views to keep going.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium">Not in my plan ({result.missing.length})</p>
                    <ul className="flex flex-wrap gap-1.5" aria-label="Reference topics not in your plan">
                      {result.missing.map((concept) => {
                        const adding = addingLabel === concept;
                        const disabled = !onAddTopic || atStepLimit || (addingLabel !== null && !adding);
                        return (
                          <li key={concept} className="max-w-full">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 max-w-full gap-1 rounded-full px-2.5 text-[11px]"
                              disabled={disabled}
                              aria-label={`Add ${concept} to plan`}
                              title={
                                atStepLimit
                                  ? `Plan limit reached (${MAX_ROADMAP_STEPS} steps)`
                                  : `Add "${concept}" as a step in your plan`
                              }
                              onClick={() => void handleAdd(concept)}
                            >
                              {adding ? (
                                <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden />
                              ) : (
                                <Plus className="h-3 w-3 shrink-0" aria-hidden />
                              )}
                              <span className="truncate">{concept}</span>
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                    {atStepLimit && (
                      <p className="text-[11px] text-muted-foreground">
                        Plan limit reached ({MAX_ROADMAP_STEPS} steps). Remove a step before adding more.
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        }}
      />
    </div>
  );
}
