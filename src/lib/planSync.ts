/**
 * Plan sync reducer: 13 events -> proposals with one-click actions.
 *
 * Pure (no Firebase/React). `reducePlan(state, event)` never writes anything;
 * the UI shows proposals and calls apply() only when the user clicks, except
 * proposals explicitly marked `auto: true` (rules 9, 10 and 13 — display-only
 * date follow, deleted goal link disappearance, and the Step -> Goal link).
 */

import { applyRoadmapStepStatus, createInitialRoadmapProgress, getStepStatus, reconcileRoadmapProgress } from "@/lib/roadmapGoalUtils";
import { stepMatchesLink } from "@/lib/roadmapModel";
import type { PlanData } from "@/lib/planState";
import type {
  Goal,
  GoalChecklistItem,
  LearningRoadmap,
  RoadmapLevel,
  RoadmapProgress,
  RoadmapStep,
  RoadmapStepStatus,
  UserInterest,
} from "@/types";

export type PlanAction =
  | { type: "set-interest"; interests: UserInterest[] }
  | { type: "add-interest"; categoryId: string; level?: RoadmapLevel | null; subtopics?: string[] }
  | { type: "remove-interest"; categoryId: string }
  | { type: "set-interest-level"; categoryId: string; level: RoadmapLevel }
  | { type: "set-interest-reference-slug"; categoryId: string; referenceSlug: string | null }
  | { type: "set-interest-subtopics"; categoryId: string; subtopics: string[] }
  | { type: "cleanup-link-steps" }
  | { type: "set-roadmap-node-status"; roadmapId: string; nodeId: string; status: RoadmapStepStatus }
  | { type: "archive-roadmap"; roadmapId: string }
  | { type: "restore-roadmap"; roadmapId: string }
  | { type: "generate-roadmap"; categoryId: string; level: RoadmapLevel; categoryName?: string; subtopics?: string[]; referenceSlug?: string | null; language?: string }
  | { type: "regenerate-roadmap"; roadmapId: string; categoryId: string; level: RoadmapLevel; categoryName?: string; subtopics?: string[]; referenceSlug?: string | null; language?: string }
  | { type: "add-subtopic-to-roadmap"; categoryId: string; subtopic: string }
  | { type: "mark-subtopic-skipped"; categoryId: string; subtopic: string }
  | { type: "set-step-status"; roadmapId: string; stepOrder: number; status: RoadmapStepStatus }
  | { type: "update-roadmap-steps"; roadmapId: string; steps: RoadmapStep[] }
  | { type: "create-roadmap"; roadmapId?: string; categoryId: string; level: RoadmapLevel; steps: RoadmapStep[]; source?: "generated" | "imported" | "template" }
  | { type: "create-goal"; goalId?: string; roadmapId?: string | null; roadmapStepId?: string | null; withStepLink?: boolean; input: {
      title: string;
      notes?: string;
      targetDate?: string | null;
      priority?: "high" | "medium" | "low" | null;
      linkedPlaylists?: { id: string; title: string }[];
      linkedVideos?: { id: string; playlistId: string; playlistTitle: string; title: string }[];
      checklist?: GoalChecklistItem[];
    } }
  | { type: "update-goal"; goalId: string; patch: {
      title?: string;
      notes?: string;
      targetDate?: string | null;
      priority?: "high" | "medium" | "low" | null;
      linkedPlaylists?: { id: string; title: string }[];
      linkedVideos?: { id: string; playlistId: string; playlistTitle: string; title: string }[];
      checklist?: GoalChecklistItem[];
    } }
  | { type: "complete-goal"; goalId: string; completed: boolean }
  | { type: "delete-goal"; goalId: string }
  | { type: "link-goal-to-step"; goalId: string; roadmapId: string; stepId: string }
  | { type: "relink-goal-to-step"; goalId: string; roadmapId: string; stepId: string }
  | { type: "unlink-goal-from-step"; goalId: string }
  | { type: "sync-step-target-date"; goalId: string; roadmapId: string; stepId: string; targetDate: string | null };

export type PlanProposalKind =
  | "generate-roadmap"
  | "restore-roadmap"
  | "switch-level"
  | "set-interest-level"
  | "add-subtopic"
  | "skip-subtopic"
  | "archive-roadmap"
  | "regenerate-roadmap"
  | "complete-goal"
  | "level-up"
  | "set-step-status"
  | "set-goal-date"
  | "goal-deleted"
  | "unlink-goal"
  | "video-step"
  | "link-goal";

export interface Proposal {
  id: string;
  kind: PlanProposalKind;
  message: string;
  apply: PlanAction[];
  /** Rule number from the 13 sync rules; used for dismissing/hiding. */
  rule?: number;
  /** Safe automatic cases (rules 9, 10, 13): may be applied without a click. */
  auto?: boolean;
}

export type PlanEvent =
  | { type: "interest-added"; categoryId: string; level?: RoadmapLevel | null; categoryName?: string }
  | { type: "interest-level-changed"; categoryId: string; fromLevel?: RoadmapLevel | null; toLevel: RoadmapLevel; categoryName?: string }
  | { type: "subtopic-added"; categoryId: string; subtopic: string }
  | { type: "subtopic-removed"; categoryId: string; subtopic: string }
  | { type: "interest-removed"; categoryId: string }
  | { type: "reference-topic-changed"; roadmapId?: string; categoryId?: string; fromSlug?: string | null; toSlug: string; categoryName?: string }
  | { type: "step-marked-done"; roadmapId: string; stepId: string | number }
  | { type: "goal-completed"; goalId: string; goalTitle?: string }
  | { type: "goal-due-date-changed"; goalId: string; targetDate: string | null }
  | { type: "goal-deleted"; goalId: string; goalTitle?: string }
  | { type: "step-removed"; roadmapId: string; stepId: string | number }
  | { type: "video-completed"; categoryId?: string; roadmapId?: string; videoId: string; videoTitle: string }
  | { type: "goal-created-from-step"; goalId: string; roadmapId: string; stepId: string | number; goalTitle?: string };

const LEVEL_ORDER: RoadmapLevel[] = ["basic", "intermediate", "advanced"];

function nextLevel(level: RoadmapLevel): RoadmapLevel | null {
  const index = LEVEL_ORDER.indexOf(level);
  if (index < 0 || index >= LEVEL_ORDER.length - 1) return null;
  return LEVEL_ORDER[index + 1];
}

function isArchived(roadmap: LearningRoadmap): boolean {
  return roadmap.archivedAt != null && String(roadmap.archivedAt).trim() !== "";
}

function activeForCategory(data: PlanData, categoryId: string): LearningRoadmap[] {
  return data.roadmaps.filter((roadmap) => roadmap.categoryId === categoryId && !isArchived(roadmap));
}

function activeRoadmapFor(data: PlanData, categoryId: string, level?: RoadmapLevel | null): LearningRoadmap | null {
  const active = activeForCategory(data, categoryId);
  if (level) return active.find((roadmap) => roadmap.level === level) ?? null;
  const interest = data.interests.find((item) => item.categoryId === categoryId);
  if (interest?.level) {
    const matching = active.find((roadmap) => roadmap.level === interest.level);
    if (matching) return matching;
  }
  return active[0] ?? null;
}

function roadmapById(data: PlanData, roadmapId: string | undefined): LearningRoadmap | null {
  if (!roadmapId) return null;
  return data.roadmaps.find((roadmap) => roadmap.id === roadmapId) ?? null;
}

function normalize(value: string | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "with", "your", "you", "my",
  "learn", "learning", "tutorial", "tutorials", "course", "basics", "basic", "introduction", "intro",
  "part", "full", "complete", "video", "guide",
]);

function tokens(value: string | undefined): string[] {
  return normalize(value)
    .split(/[^a-z0-9+#.]+/)
    .map((token) => token.replace(/^\.+|\.+$/g, ""))
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

function findStepForTopic(roadmap: LearningRoadmap, topic: string): RoadmapStep | null {
  const wanted = normalize(topic);
  if (!wanted) return null;
  const exact = roadmap.steps.find((step) => {
    const title = normalize(step.title);
    const details = (step.details ?? []).map(normalize).join(" ");
    const description = normalize(step.description);
    return title === wanted || title.includes(wanted) || wanted.includes(title) || details.includes(wanted) || description.includes(wanted);
  });
  if (exact) return exact;

  const wantedTokens = tokens(topic);
  if (wantedTokens.length === 0) return null;
  let best: { step: RoadmapStep; score: number } | null = null;
  for (const step of roadmap.steps) {
    const stepTokens = new Set(tokens(`${step.title} ${step.description} ${(step.details ?? []).join(" ")}`));
    const score = wantedTokens.filter((token) => stepTokens.has(token)).length;
    if (score > 0 && (!best || score > best.score)) best = { step, score };
  }
  if (!best) return null;
  if (wantedTokens.length > 1 && best.score < 2) return null;
  return best.step;
}

function findStepForVideo(roadmap: LearningRoadmap, videoTitle: string): RoadmapStep | null {
  const title = normalize(videoTitle);
  if (!title) return null;
  const direct = roadmap.steps.find((step) => {
    const stepTitle = normalize(step.title);
    return stepTitle.length > 2 && (title.includes(stepTitle) || stepTitle.includes(title));
  });
  if (direct) return direct;

  const videoTokens = new Set(tokens(videoTitle));
  let best: { step: RoadmapStep; score: number } | null = null;
  for (const step of roadmap.steps) {
    const stepTokens = tokens(step.title);
    if (stepTokens.length === 0) continue;
    const overlap = stepTokens.filter((token) => videoTokens.has(token)).length;
    if (overlap === 0) continue;
    const covers = overlap === stepTokens.length || overlap >= 2;
    if (!covers) continue;
    if (!best || overlap > best.score) best = { step, score: overlap };
  }
  return best?.step ?? null;
}

function effectiveProgress(data: PlanData, roadmap: LearningRoadmap): RoadmapProgress {
  const stored = data.progressByRoadmap[roadmap.id] ?? null;
  return stored
    ? reconcileRoadmapProgress(roadmap, stored)
    : createInitialRoadmapProgress(roadmap);
}

function roadmapsForEvent(data: PlanData, event: Extract<PlanEvent, { type: "reference-topic-changed" }>): LearningRoadmap[] {
  if (event.roadmapId) {
    const roadmap = roadmapById(data, event.roadmapId);
    return roadmap && !isArchived(roadmap) ? [roadmap] : [];
  }
  if (event.categoryId) return activeForCategory(data, event.categoryId);
  return [];
}

/**
 * Reduces one sync event against the current plan data into proposals.
 * Pure: does not mutate `data`, does not write, does not filter dismissals
 * (the provider handles in-memory dismissals; rule-12 hidden ids live in data).
 */
export function reducePlan(data: PlanData, event: PlanEvent): Proposal[] {
  switch (event.type) {
    case "interest-added": {
      const interest = data.interests.find((item) => item.categoryId === event.categoryId);
      const level = event.level ?? interest?.level ?? "basic";
      const name = event.categoryName ?? event.categoryId;
      const archived = data.roadmaps.find(
        (roadmap) => roadmap.categoryId === event.categoryId && roadmap.level === level && isArchived(roadmap)
      );
      if (archived) {
        return [{
          id: `restore-roadmap:${archived.id}`,
          kind: "restore-roadmap",
          rule: 1,
          auto: true,
          message: `Restore your ${level} roadmap for ${name}?`,
          apply: [{ type: "restore-roadmap", roadmapId: archived.id }],
        }];
      }
      const existing = activeRoadmapFor(data, event.categoryId, level);
      if (existing) return [];
      return [{
        id: `generate-roadmap:${event.categoryId}:${level}`,
        kind: "generate-roadmap",
        rule: 1,
        message: `Generate a ${level} roadmap for ${name}?`,
        apply: [{
          type: "generate-roadmap",
          categoryId: event.categoryId,
          level,
          categoryName: name,
          subtopics: interest?.subtopics ?? [],
          referenceSlug: interest?.referenceSlug,
        }],
      }];
    }

    case "interest-level-changed": {
      const name = event.categoryName ?? event.categoryId;
      const interest = data.interests.find((item) => item.categoryId === event.categoryId);
      const archived = data.roadmaps.find(
        (roadmap) => roadmap.categoryId === event.categoryId && roadmap.level === event.toLevel && isArchived(roadmap)
      );
      if (archived) {
        return [{
          id: `restore-roadmap:${archived.id}`,
          kind: "restore-roadmap",
          rule: 2,
          auto: true,
          message: `Restore your ${event.toLevel} roadmap for ${name}?`,
          apply: [{ type: "restore-roadmap", roadmapId: archived.id }],
        }];
      }
      const target = activeRoadmapFor(data, event.categoryId, event.toLevel);
      if (!target) {
        return [{
          id: `generate-roadmap:${event.categoryId}:${event.toLevel}`,
          kind: "generate-roadmap",
          rule: 2,
          message: `No ${event.toLevel} roadmap yet for ${name}. Generate one?`,
          apply: [{
            type: "generate-roadmap",
            categoryId: event.categoryId,
            level: event.toLevel,
            categoryName: name,
            subtopics: interest?.subtopics ?? [],
            referenceSlug: interest?.referenceSlug,
          }],
        }];
      }
      if (interest?.level === event.toLevel) return [];
      return [{
        id: `switch-level:${event.categoryId}:${event.toLevel}`,
        kind: "switch-level",
        rule: 2,
        message: `Switch ${name} to your ${event.toLevel} roadmap? Your ${event.fromLevel ?? "other"} roadmap and statuses are kept.`,
        apply: [{ type: "set-interest-level", categoryId: event.categoryId, level: event.toLevel }],
      }];
    }

    case "subtopic-added": {
      const subtopic = event.subtopic.trim();
      if (!subtopic) return [];
      const roadmap = activeRoadmapFor(data, event.categoryId);
      if (!roadmap) return [];
      return [{
        id: `add-subtopic:${event.categoryId}:${normalize(subtopic)}`,
        kind: "add-subtopic",
        rule: 3,
        message: `Add "${subtopic}" to your roadmap?`,
        apply: [{ type: "add-subtopic-to-roadmap", categoryId: event.categoryId, subtopic }],
      }];
    }

    case "subtopic-removed": {
      const subtopic = event.subtopic.trim();
      if (!subtopic) return [];
      const roadmap = activeRoadmapFor(data, event.categoryId);
      if (!roadmap) return [];
      const step = findStepForTopic(roadmap, subtopic);
      if (!step) return [];
      const status = getStepStatus(effectiveProgress(data, roadmap), step.order);
      if (status === "skipped") return [];
      return [{
        id: `skip-subtopic:${event.categoryId}:${normalize(subtopic)}`,
        kind: "skip-subtopic",
        rule: 4,
        message: `Mark "${step.title}" skipped? It will not be deleted.`,
        apply: [{
          type: "mark-subtopic-skipped",
          categoryId: event.categoryId,
          subtopic,
        }],
      }];
    }

    case "interest-removed": {
      const roadmaps = data.roadmaps.filter(
        (roadmap) => roadmap.categoryId === event.categoryId && !isArchived(roadmap)
      );
      return roadmaps.map((roadmap) => ({
        id: `archive-roadmap:${roadmap.id}`,
        kind: "archive-roadmap",
        rule: 5,
        message: "Hide this roadmap? It is archived, never deleted, and comes back when you re-add the interest.",
        apply: [{ type: "archive-roadmap", roadmapId: roadmap.id }],
      }));
    }

    case "reference-topic-changed": {
      const name = event.categoryName ?? event.categoryId ?? "this interest";
      return roadmapsForEvent(data, event)
        .filter((roadmap) => roadmap.referenceSlug !== event.toSlug)
        .map((roadmap) => {
          const interest = data.interests.find((item) => item.categoryId === roadmap.categoryId);
          return {
            id: `regenerate-roadmap:${roadmap.id}:${event.toSlug}`,
            kind: "regenerate-roadmap" as const,
            rule: 6,
            message: `The matched roadmap topic for ${name} changed. Regenerate it and keep progress by step title?`,
            apply: [{
              type: "regenerate-roadmap" as const,
              roadmapId: roadmap.id,
              categoryId: roadmap.categoryId,
              level: roadmap.level,
              subtopics: interest?.subtopics ?? [],
              referenceSlug: event.toSlug,
            }],
          };
        });
    }

    case "step-marked-done": {
      const roadmap = roadmapById(data, event.roadmapId);
      if (!roadmap) return [];
      const targetStepId = String(event.stepId);
      const step = roadmap.steps.find((item) => stepMatchesLink(item, targetStepId));
      const proposals: Proposal[] = [];

      // Rule 7a: linked open goal -> offer to complete it.
      const linkedOpenGoals = data.goals.filter(
        (goal) =>
          goal.roadmapId === roadmap.id &&
          (goal.roadmapStepId != null &&
            (String(goal.roadmapStepId) === targetStepId ||
              (step ? stepMatchesLink(step, goal.roadmapStepId) : false))) &&
          !goal.completed
      );
      for (const goal of linkedOpenGoals) {
        proposals.push({
          id: `complete-goal:${goal.id}`,
          kind: "complete-goal",
          rule: 7,
          message: `Complete goal "${goal.title}" too?`,
          apply: [{ type: "complete-goal", goalId: goal.id, completed: true }],
        });
      }

      // Rule 7b: every non-optional step is done -> offer to level up.
      if (step) {
        const current = effectiveProgress(data, roadmap);
        const nextProgress = applyRoadmapStepStatus(current, step.order, "done");
        const required = roadmap.steps.filter(
          (item) => !(item as RoadmapStep & { optional?: boolean }).optional
        );
        const statusById = new Map(nextProgress.steps.map((entry) => [entry.stepId, entry.status]));
        const allDone =
          required.length > 0 &&
          required.every((item) => statusById.get(String(item.order)) === "done");
        const upgraded = nextLevel(roadmap.level);
        const interest = data.interests.find((item) => item.categoryId === roadmap.categoryId);
        if (allDone && upgraded && interest?.level !== upgraded) {
          proposals.push({
            id: `level-up:${roadmap.categoryId}:${upgraded}`,
            kind: "level-up",
            rule: 7,
            message: `You finished every required ${roadmap.level} step. Level up to ${upgraded}?`,
            apply: [{ type: "set-interest-level", categoryId: roadmap.categoryId, level: upgraded }],
          });
        }
      }
      return proposals;
    }

    case "goal-completed": {
      const goal = data.goals.find((item) => item.id === event.goalId);
      if (!goal || !goal.roadmapId || goal.roadmapStepId == null) return [];
      const roadmap = roadmapById(data, goal.roadmapId);
      const step = roadmap?.steps.find((item) => stepMatchesLink(item, goal.roadmapStepId));
      if (!roadmap || !step) return [];
      const status = getStepStatus(effectiveProgress(data, roadmap), step.order);
      if (status === "done" || status === "skipped") return [];
      return [{
        id: `mark-step-done:${roadmap.id}:${step.order}`,
        kind: "set-step-status",
        rule: 8,
        message: `Mark step "${step.title}" done?`,
        apply: [{ type: "set-step-status", roadmapId: roadmap.id, stepOrder: step.order, status: "done" }],
      }];
    }

    case "goal-due-date-changed": {
      const goal = data.goals.find((item) => item.id === event.goalId);
      if (!goal || !goal.roadmapId || goal.roadmapStepId == null) return [];
      const roadmap = roadmapById(data, goal.roadmapId);
      const step = roadmap?.steps.find((item) => stepMatchesLink(item, goal.roadmapStepId));
      if (!roadmap || !step) return [];
      return [{
        id: `sync-goal-date:${goal.id}`,
        kind: "set-goal-date",
        rule: 9,
        auto: true,
        message: `Step "${step.title}" date follows goal "${goal.title}"${event.targetDate ? ` (${event.targetDate})` : ""}.`,
        apply: [],
      }];
    }

    case "goal-deleted": {
      const goal = data.goals.find((item) => item.id === event.goalId);
      // Rule 10 is auto and only display: links live on the goal, so deleting
      // the goal removes the link without touching the step or roadmap.
      return [{
        id: `goal-deleted:${event.goalId}`,
        kind: "goal-deleted",
        rule: 10,
        auto: true,
        message: `Goal "${goal?.title ?? event.goalTitle ?? event.goalId}" was deleted. Its step link is gone.`,
        apply: [],
      }];
    }

    case "step-removed": {
      const roadmap = roadmapById(data, event.roadmapId);
      const targetStepId = String(event.stepId);
      const step = roadmap?.steps.find((item) => stepMatchesLink(item, targetStepId)) ?? null;
      const affected = data.goals.filter((goal) => {
        if (goal.roadmapId !== event.roadmapId || goal.roadmapStepId == null) return false;
        if (String(goal.roadmapStepId) === targetStepId) return true;
        return step ? stepMatchesLink(step, goal.roadmapStepId) : false;
      });
      return affected.map((goal) => ({
        id: `unlink-goal:${goal.id}`,
        kind: "unlink-goal",
        rule: 11,
        message: `Step removed. Goal "${goal.title}" still works — unlink it from the missing step?`,
        apply: [{ type: "unlink-goal-from-step", goalId: goal.id }],
      }));
    }

    case "video-completed": {
      const roadmap = event.roadmapId
        ? roadmapById(data, event.roadmapId)
        : event.categoryId
          ? activeRoadmapFor(data, event.categoryId)
          : null;
      if (!roadmap || isArchived(roadmap)) return [];
      const step = findStepForVideo(roadmap, event.videoTitle);
      if (!step) return [];
      const status = getStepStatus(effectiveProgress(data, roadmap), step.order);
      if (status === "done" || status === "skipped") return [];
      const id = `video-step:${roadmap.id}:${step.order}:${event.videoId}`;
      if ((data.hiddenSuggestions ?? []).includes(id)) return [];
      return [{
        id,
        kind: "video-step",
        rule: 12,
        message: `You finished "${event.videoTitle}". Mark "${step.title}" done?`,
        apply: [{ type: "set-step-status", roadmapId: roadmap.id, stepOrder: step.order, status: "done" }],
      }];
    }

    case "goal-created-from-step": {
      const goal = data.goals.find((item) => item.id === event.goalId);
      return [{
        id: `link-goal:${event.goalId}`,
        kind: "link-goal",
        rule: 13,
        auto: true,
        message: `Linked goal "${goal?.title ?? event.goalTitle ?? event.goalId}" to its roadmap step.`,
        apply: [{
          type: "link-goal-to-step",
          goalId: event.goalId,
          roadmapId: event.roadmapId,
          stepId: String(event.stepId),
        }],
      }];
    }

    default: {
      const exhaustive: never = event;
      return exhaustive;
    }
  }
}

/** Convenience factory for one-click page actions (e.g. mark done button). */
export function actionProposal(
  kind: PlanProposalKind,
  message: string,
  actions: PlanAction[],
  rule?: number
): Proposal {
  const id = `${kind}:${actions.map((action) => action.type).join("+")}:${Math.random().toString(36).slice(2, 10)}`;
  return { id, kind, message, apply: actions, rule };
}

export type { Goal };
