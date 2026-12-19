/**
 * Pure plan selectors (no React, no Firebase).
 *
 * One model: interests own what to learn, roadmaps own the plan and step
 * status, goals own dated commitments linked to a roadmap + step. Everything
 * a page needs is derived here so Roadmap, Goals, Interests, Dashboard and
 * Today cannot disagree about progress or links.
 */

import { reconcileRoadmapProgress, resolveCurrentStepWithProgress } from "@/lib/roadmapGoalUtils";
import { stepMatchesLink } from "@/lib/roadmapModel";
import { selectPlanHealth, type PlanHealthIssue } from "@/lib/planHealth";
import type {
  Goal,
  LearningRoadmap,
  LinkBookmark,
  RoadmapLevel,
  RoadmapProgress,
  RoadmapStep,
  UserInterest,
} from "@/types";

export interface PlanData {
  uid: string;
  interests: UserInterest[];
  roadmaps: LearningRoadmap[];
  progressByRoadmap: Record<string, RoadmapProgress>;
  goals: Goal[];
  /** Saved link bookmarks (loaded for BK7 step-reference cleanup). Optional so
   *  pure tests/fixtures without links keep working. */
  links?: LinkBookmark[];
  /** Proposal ids hidden by the user (rule 12 only). Optional for tests; the
   *  provider merges generalPrefs.hiddenSuggestions in before reducing. */
  hiddenSuggestions?: string[];
}

export interface PlanInterestState {
  interest: UserInterest;
  /** The unarchived roadmap matching the interest's current level (or null). */
  roadmap: LearningRoadmap | null;
  /** Every unarchived roadmap for this category (all levels kept). */
  roadmaps: LearningRoadmap[];
  progress: RoadmapProgress | null;
  nextStep: RoadmapStep | null;
  nextStepIndex: number;
  linkedGoals: Goal[];
  issues: PlanHealthIssue[];
  subtopics: string[];
}

export interface PlanStateSnapshot {
  data: PlanData;
  entries: PlanInterestState[];
  issues: PlanHealthIssue[];
  goals: Goal[];
  roadmaps: LearningRoadmap[];
}

export function isArchivedRoadmap(roadmap: Pick<LearningRoadmap, "archivedAt">): boolean {
  return roadmap.archivedAt != null && String(roadmap.archivedAt).trim() !== "";
}

export function activeRoadmapsForCategory(data: PlanData, categoryId: string): LearningRoadmap[] {
  return data.roadmaps.filter(
    (roadmap) => roadmap.categoryId === categoryId && !isArchivedRoadmap(roadmap)
  );
}

/** The active roadmap for an interest: matching level, never archived. */
export function findActiveRoadmap(
  data: PlanData,
  categoryId: string,
  level: RoadmapLevel | null | undefined
): LearningRoadmap | null {
  const active = activeRoadmapsForCategory(data, categoryId);
  if (level) {
    return active.find((roadmap) => roadmap.level === level) ?? null;
  }
  return active[0] ?? null;
}

/** Progress reconciled against the roadmap's current steps (handles stale docs). */
export function progressForRoadmap(data: PlanData, roadmap: LearningRoadmap | null): RoadmapProgress | null {
  if (!roadmap) return null;
  const stored = data.progressByRoadmap[roadmap.id] ?? null;
  return stored ? reconcileRoadmapProgress(roadmap, stored) : null;
}

export function goalsForRoadmap(data: PlanData, roadmapId: string | null | undefined): Goal[] {
  if (!roadmapId) return [];
  return data.goals.filter((goal) => goal.roadmapId === roadmapId);
}

export function goalsForStep(
  data: PlanData,
  roadmapId: string | null | undefined,
  stepId: string | number | null | undefined
): Goal[] {
  if (!roadmapId || stepId == null) return [];
  const roadmap = data.roadmaps.find((item) => item.id === roadmapId) ?? null;
  const step = roadmap?.steps.find((item) => stepMatchesLink(item, stepId)) ?? null;
  return data.goals.filter(
    (goal) =>
      goal.roadmapId === roadmapId &&
      (stepMatchesLink({ id: step?.id, order: step ? step.order : -1 }, goal.roadmapStepId) ||
        String(goal.roadmapStepId ?? "") === String(stepId))
  );
}

export type GoalLinkState =
  | "none"
  | "linked"
  | "missing-roadmap"
  | "missing-step"
  | "interest-removed";

export interface GoalLinkDescription {
  state: GoalLinkState;
  roadmap: LearningRoadmap | null;
  step: RoadmapStep | null;
  label: string | null;
}

/**
 * Describes a goal's link for UI chips. A deleted/removed step never deletes the
 * goal — it only changes the chip to "Step removed".
 */
export function describeGoalLink(goal: Goal, data: PlanData): GoalLinkDescription {
  if (!goal.roadmapId) {
    return { state: "none", roadmap: null, step: null, label: null };
  }
  const roadmap = data.roadmaps.find((item) => item.id === goal.roadmapId) ?? null;
  if (!roadmap) {
    return { state: "missing-roadmap", roadmap: null, step: null, label: "Step removed" };
  }
  const step = goal.roadmapStepId != null
    ? roadmap.steps.find((item) => stepMatchesLink(item, goal.roadmapStepId)) ?? null
    : null;
  if (!step) {
    return { state: "missing-step", roadmap, step: null, label: "Step removed" };
  }
  const interestExists = data.interests.some((interest) => interest.categoryId === roadmap.categoryId);
  if (!interestExists) {
    return { state: "interest-removed", roadmap, step, label: "Interest removed" };
  }
  return { state: "linked", roadmap, step, label: `Step: ${step.title}` };
}

/**
 * Per-interest view `{ roadmap, progress, nextStep, linkedGoals, issues[] }`
 * plus the global lists pages need. Pure and deterministic.
 */
export function selectPlanState(data: PlanData, now: Date = new Date()): PlanStateSnapshot {
  const allIssues = selectPlanHealth(data, now);
  const entries: PlanInterestState[] = data.interests.map((interest) => {
    const roadmaps = activeRoadmapsForCategory(data, interest.categoryId);
    const roadmap = findActiveRoadmap(data, interest.categoryId, interest.level);
    const progress = progressForRoadmap(data, roadmap);
    const { step, index } = resolveCurrentStepWithProgress(roadmap ?? { steps: [] }, progress);
    const linkedGoals = goalsForRoadmap(data, roadmap?.id);
    const issues = allIssues.filter((issue) => {
      if (issue.categoryId === interest.categoryId) return true;
      if (issue.roadmapId && roadmaps.some((item) => item.id === issue.roadmapId)) return true;
      if (issue.goalId && linkedGoals.some((goal) => goal.id === issue.goalId)) return true;
      return false;
    });
    return {
      interest,
      roadmap,
      roadmaps,
      progress,
      nextStep: step,
      nextStepIndex: index,
      linkedGoals,
      issues,
      subtopics: interest.subtopics ?? [],
    };
  });

  return {
    data,
    entries,
    issues: allIssues,
    goals: data.goals,
    roadmaps: data.roadmaps.filter((roadmap) => !isArchivedRoadmap(roadmap)),
  };
}
