/**
 * Plan health: seven pure checks with one actionable fix each.
 * No React / Firebase imports. Shown as a badge on Roadmap and a compact
 * list on Dashboard.
 */

import { applyRoadmapStepStatus, createInitialRoadmapProgress, getStepStatus, isTargetDatePast, reconcileRoadmapProgress } from "@/lib/roadmapGoalUtils";
import { stepMatchesLink } from "@/lib/roadmapModel";
import type { Proposal } from "@/lib/planSync";
import type { Goal, LearningRoadmap, RoadmapLevel, RoadmapProgress, RoadmapStep, UserInterest } from "@/types";
import type { PlanData } from "@/lib/planState";

export type PlanHealthSeverity = "warning" | "info";

export interface PlanHealthIssue {
  id: string;
  code:
    | "interest-no-roadmap"
    | "roadmap-level-mismatch"
    | "goal-missing-step"
    | "step-done-goal-open"
    | "goal-done-step-open"
    | "step-date-before-dependency"
    | "roadmap-stale-focus"
    | "goal-overdue-step-not-started";
  severity: PlanHealthSeverity;
  message: string;
  categoryId?: string;
  roadmapId?: string;
  stepId?: string;
  goalId?: string;
  fix: Proposal;
}

const LEVELS: RoadmapLevel[] = ["basic", "intermediate", "advanced"];

function isArchived(roadmap: LearningRoadmap): boolean {
  return roadmap.archivedAt != null && String(roadmap.archivedAt).trim() !== "";
}

function activeForCategory(data: PlanData, categoryId: string): LearningRoadmap[] {
  return data.roadmaps.filter((roadmap) => roadmap.categoryId === categoryId && !isArchived(roadmap));
}

function activeRoadmap(data: PlanData, interest: UserInterest): LearningRoadmap | null {
  const active = activeForCategory(data, interest.categoryId);
  if (interest.level) return active.find((roadmap) => roadmap.level === interest.level) ?? null;
  return active[0] ?? null;
}

function progressOf(data: PlanData, roadmap: LearningRoadmap): RoadmapProgress {
  const stored = data.progressByRoadmap[roadmap.id] ?? null;
  return stored
    ? reconcileRoadmapProgress(roadmap, stored)
    : createInitialRoadmapProgress(roadmap);
}

function findGoalStep(goal: Goal, data: PlanData): { roadmap: LearningRoadmap | null; step: RoadmapStep | null } {
  if (!goal.roadmapId) return { roadmap: null, step: null };
  const roadmap = data.roadmaps.find((item) => item.id === goal.roadmapId) ?? null;
  if (!roadmap) return { roadmap: null, step: null };
  const step = goal.roadmapStepId != null
    ? roadmap.steps.find((item) => stepMatchesLink(item, goal.roadmapStepId)) ?? null
    : null;
  return { roadmap, step };
}

function normalizeTitle(value: string | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function roadmapText(roadmap: LearningRoadmap): string {
  return roadmap.steps
    .map((step) => [step.title, step.description, ...(step.details ?? [])].join(" "))
    .join(" ")
    .toLowerCase();
}

/**
 * Returns every health issue for the current plan data.
 * `now` is injectable so overdue checks are deterministic in tests.
 */
export function selectPlanHealth(data: PlanData, now: Date = new Date()): PlanHealthIssue[] {
  const issues: PlanHealthIssue[] = [];
  const validSuggestions = new Set(data.hiddenSuggestions ?? []);

  // 1. Interest without a roadmap.
  for (const interest of data.interests) {
    const active = activeForCategory(data, interest.categoryId);
    if (active.length === 0) {
      const level = interest.level ?? "basic";
      const proposalId = `health-generate:${interest.categoryId}:${level}`;
      if (validSuggestions.has(proposalId)) continue;
      issues.push({
        id: `interest-no-roadmap:${interest.categoryId}`,
        code: "interest-no-roadmap",
        severity: "warning",
        categoryId: interest.categoryId,
        message: `No roadmap yet for ${interest.categoryId} (${level}).`,
        fix: {
          id: proposalId,
          kind: "generate-roadmap",
          message: `Generate a ${level} roadmap for ${interest.categoryId}?`,
          apply: [{ type: "generate-roadmap", categoryId: interest.categoryId, level }],
          rule: 1,
        },
      });
    }
  }

  // 2. Roadmap for a level that is no longer the interest's level (info only).
  for (const interest of data.interests) {
    if (!interest.level) continue;
    const active = activeForCategory(data, interest.categoryId);
    for (const roadmap of active) {
      if (roadmap.level === interest.level) continue;
      issues.push({
        id: `roadmap-level-mismatch:${roadmap.id}`,
        code: "roadmap-level-mismatch",
        severity: "info",
        categoryId: interest.categoryId,
        roadmapId: roadmap.id,
        message: `You have a ${roadmap.level} roadmap for ${interest.categoryId}, while your current level is ${interest.level}.`,
        fix: {
          id: `health-switch-level:${interest.categoryId}:${roadmap.level}`,
          kind: "set-interest-level",
          message: `Switch back to ${roadmap.level}?`,
          apply: [{ type: "set-interest-level", categoryId: interest.categoryId, level: roadmap.level }],
          rule: 2,
        },
      });
    }
  }

  // 3. Goal linked to a missing roadmap or step.
  for (const goal of data.goals) {
    if (!goal.roadmapId || goal.roadmapStepId == null) continue;
    const { roadmap, step } = findGoalStep(goal, data);
    if (roadmap && step) continue;
    issues.push({
      id: `goal-missing-step:${goal.id}`,
      code: "goal-missing-step",
      severity: "warning",
      categoryId: roadmap?.categoryId,
      roadmapId: goal.roadmapId,
      stepId: String(goal.roadmapStepId),
      goalId: goal.id,
      message: `Goal "${goal.title}" points to a missing step.`,
      fix: {
        id: `health-unlink-goal:${goal.id}`,
        kind: "unlink-goal",
        message: `Unlink "${goal.title}" from the removed step?`,
        apply: [{ type: "unlink-goal-from-step", goalId: goal.id }],
        rule: 11,
      },
    });
  }

  // 4. Step done but linked goal still open, and the reverse.
  for (const goal of data.goals) {
    const { roadmap, step } = findGoalStep(goal, data);
    if (!roadmap || !step) continue;
    const status = getStepStatus(progressOf(data, roadmap), step.order);
    if (status === "done" && !goal.completed) {
      issues.push({
        id: `step-done-goal-open:${goal.id}`,
        code: "step-done-goal-open",
        severity: "warning",
        categoryId: roadmap.categoryId,
        roadmapId: roadmap.id,
        stepId: String(step.order),
        goalId: goal.id,
        message: `Step "${step.title}" is done, but goal "${goal.title}" is still open.`,
        fix: {
          id: `health-complete-goal:${goal.id}`,
          kind: "complete-goal",
          message: `Mark goal "${goal.title}" complete?`,
          apply: [{ type: "complete-goal", goalId: goal.id, completed: true }],
          rule: 7,
        },
      });
    } else if (goal.completed && status !== "done" && status !== "skipped") {
      issues.push({
        id: `goal-done-step-open:${goal.id}`,
        code: "goal-done-step-open",
        severity: "warning",
        categoryId: roadmap.categoryId,
        roadmapId: roadmap.id,
        stepId: String(step.order),
        goalId: goal.id,
        message: `Goal "${goal.title}" is complete, but step "${step.title}" is not done.`,
        fix: {
          id: `health-mark-step-done:${roadmap.id}:${step.order}`,
          kind: "set-step-status",
          message: `Mark step "${step.title}" done?`,
          apply: [{ type: "set-step-status", roadmapId: roadmap.id, stepOrder: step.order, status: "done" }],
          rule: 8,
        },
      });
    }
  }

  // 5. Step with a target date earlier than its dependency (previous step in
  //    the same roadmap that also has a dated linked goal) — info only.
  const linkedByRoadmap = new Map<string, Goal[]>();
  for (const goal of data.goals) {
    if (!goal.roadmapId || goal.roadmapStepId == null || !goal.targetDate) continue;
    const { roadmap, step } = findGoalStep(goal, data);
    if (!roadmap || !step) continue;
    linkedByRoadmap.set(roadmap.id, [...(linkedByRoadmap.get(roadmap.id) ?? []), goal]);
  }
  for (const [roadmapId, linked] of linkedByRoadmap) {
    for (const goal of linked) {
      const { roadmap, step } = findGoalStep(goal, data);
      if (!roadmap || !step || !goal.targetDate) continue;
      const earlierDependency = linked
        .filter((other) => other.id !== goal.id)
        .map((other) => ({ other, otherStep: findGoalStep(other, data).step }))
        .filter((entry) => entry.otherStep && entry.otherStep.order < step.order)
        .find((entry) => (entry.other.targetDate ?? "") > (goal.targetDate ?? ""));
      if (!earlierDependency?.otherStep || !earlierDependency.other.targetDate) continue;
      const dependencyDate = earlierDependency.other.targetDate;
      issues.push({
        id: `step-date-before-dependency:${goal.id}`,
        code: "step-date-before-dependency",
        severity: "info",
        categoryId: roadmap.categoryId,
        roadmapId,
        stepId: String(step.order),
        goalId: goal.id,
        message: `"${step.title}" is due before its prerequisite "${earlierDependency.otherStep.title}".`,
        fix: {
          id: `health-shift-goal:${goal.id}`,
          kind: "set-goal-date",
          message: `Move the goal date to ${dependencyDate}?`,
          apply: [{ type: "update-goal", goalId: goal.id, patch: { targetDate: dependencyDate } }],
          rule: 9,
        },
      });
    }
  }

  // 6. Roadmap older than the interest's focus subtopics (stale warning).
  for (const interest of data.interests) {
    const roadmap = activeRoadmap(data, interest);
    if (!roadmap) continue;
    const subtopics = (interest.subtopics ?? []).filter((topic) => topic.trim());
    if (subtopics.length === 0) continue;
    const text = roadmapText(roadmap);
    const missing = subtopics.filter((topic) => !text.includes(normalizeTitle(topic)));
    if (missing.length === 0) continue;
    issues.push({
      id: `roadmap-stale-focus:${interest.categoryId}`,
      code: "roadmap-stale-focus",
      severity: "warning",
      categoryId: interest.categoryId,
      roadmapId: roadmap.id,
      message: `Your roadmap is older than your focus subtopics: ${missing.join(", ")}.`,
      fix: {
        id: `health-regenerate:${roadmap.id}`,
        kind: "regenerate-roadmap",
        message: `Regenerate the roadmap with your focus subtopics?`,
        apply: [{
          type: "regenerate-roadmap",
          roadmapId: roadmap.id,
          categoryId: roadmap.categoryId,
          level: roadmap.level,
          subtopics,
        }],
        rule: 6,
      },
    });
  }

  // 7. Goal overdue and its linked step not started (todo).
  for (const goal of data.goals) {
    if (goal.completed || !goal.targetDate) continue;
    const { roadmap, step } = findGoalStep(goal, data);
    if (!roadmap || !step) continue;
    if (!isTargetDatePast(goal.targetDate, now)) continue;
    const progress = progressOf(data, roadmap);
    const status = getStepStatus(progress, step.order);
    if (status !== "todo") continue;
    issues.push({
      id: `goal-overdue-step-not-started:${goal.id}`,
      code: "goal-overdue-step-not-started",
      severity: "warning",
      categoryId: roadmap.categoryId,
      roadmapId: roadmap.id,
      stepId: String(step.order),
      goalId: goal.id,
      message: `Goal "${goal.title}" is overdue and step "${step.title}" has not started.`,
      fix: {
        id: `health-start-step:${roadmap.id}:${step.order}`,
        kind: "set-step-status",
        message: `Start step "${step.title}"?`,
        apply: [{ type: "set-step-status", roadmapId: roadmap.id, stepOrder: step.order, status: "learning" }],
        rule: 7,
      },
    });
  }

  return issues;
}

export function planHealthCount(data: PlanData, now: Date = new Date()): number {
  return selectPlanHealth(data, now).length;
}

export { LEVELS as PLAN_LEVELS };
