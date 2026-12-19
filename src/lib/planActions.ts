/**
 * Pure plan action planner + batch execution contract.
 *
 * `buildPlanMutations` turns plan actions into:
 *  - low-level Firestore write ops (set/update/delete), so multi-document
 *    changes (e.g. step done + goal complete) go through one atomic batch;
 *  - remote AI generation actions (the only actions that hit an API route);
 *  - the optimistic next `PlanData` used to roll back on failure.
 *
 * No Firebase import here: production wires a `PlanBatchWriter` around
 * Firestore `writeBatch`, tests use a recording fake writer.
 */

import { applyRoadmapStepStatus, createInitialRoadmapProgress, reconcileRoadmapProgress } from "@/lib/roadmapGoalUtils";
import { applyNodeStatus } from "@/lib/roadmapNodes";
import { cleanupLinkStepRefs } from "@/lib/linkStepRef";
import { sanitizeGoalChecklist } from "@/lib/goalUtils";
import { renumberSteps } from "@/lib/roadmapUtils";
import {
  normalizeUserInterests,
  setUserInterestLevel,
  setUserInterestReferenceSlug,
  setUserInterestSubtopics,
} from "@/lib/userInterests";
import type { PlanData } from "@/lib/planState";
import type { PlanAction } from "@/lib/planSync";
import type {
  Goal,
  GoalChecklistItem,
  LearningRoadmap,
  LinkBookmark,
  RoadmapLevel,
  RoadmapProgress,
  RoadmapStep,
  RoadmapStepStatus,
  UserInterest,
} from "@/types";

/** Marker resolved to Firestore `serverTimestamp()` by the production adapter. */
export const PLAN_SERVER_TIMESTAMP = { __planServerTimestamp: true } as const;
export type PlanServerTimestamp = typeof PLAN_SERVER_TIMESTAMP;

export type PlanWriteOp =
  | { op: "set"; path: string; data: Record<string, unknown> }
  | { op: "update"; path: string; data: Record<string, unknown> }
  | { op: "delete"; path: string };

export type RemotePlanAction = Extract<PlanAction, { type: "generate-roadmap" | "regenerate-roadmap" }>;

export interface GenerationRemovedStep {
  id: string | null;
  title: string;
  order: number;
  phaseId: string | null;
  kind: string;
}

/** Payload returned by /api/ai/roadmap/generate for one remote action. */
export interface GenerationResult {
  categoryId: string;
  categoryName: string;
  level: RoadmapLevel;
  roadmapId: string | null;
  removedSteps: GenerationRemovedStep[];
  referenceSlug: string | null;
  referenceTitle: string | null;
}

export interface ApplyPlanResult {
  ok: boolean;
  generations: GenerationResult[];
}

export interface PlanMutationPlan {
  ops: PlanWriteOp[];
  remotes: RemotePlanAction[];
  nextData: PlanData;
}

export interface PlanBatchWriter {
  set(path: string, data: Record<string, unknown>): void;
  update(path: string, data: Record<string, unknown>): void;
  delete(path: string): void;
  commit(): Promise<void>;
  rollback?(): Promise<void> | void;
}

function cloneData(data: PlanData): PlanData {
  return {
    ...data,
    interests: data.interests.map((interest) => ({
      ...interest,
      ...(interest.subtopics ? { subtopics: [...interest.subtopics] } : {}),
    })),
    roadmaps: data.roadmaps.map((roadmap) => ({
      ...roadmap,
      steps: roadmap.steps.map((step) => ({
        ...step,
        ...(step.details ? { details: [...step.details] } : {}),
      })),
    })),
    progressByRoadmap: Object.fromEntries(
      Object.entries(data.progressByRoadmap).map(([id, progress]) => [
        id,
        {
          ...progress,
          steps: progress.steps.map((entry) => ({ ...entry })),
          ...(progress.nodes ? { nodes: { ...progress.nodes } } : {}),
        },
      ])
    ),
    goals: data.goals.map((goal) => ({
      ...goal,
      ...(goal.checklist ? { checklist: goal.checklist.map((item) => ({ ...item })) } : {}),
    })),
    ...(data.links
      ? { links: data.links.map((link) => ({ ...link, ...(link.tags ? { tags: [...link.tags] } : {}) })) }
      : {}),
    ...(data.hiddenSuggestions ? { hiddenSuggestions: [...data.hiddenSuggestions] } : {}),
  };
}

function generateLocalId(prefix: string): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoApi?.randomUUID) return `${prefix}-${cryptoApi.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function cleanPatch<T extends Record<string, unknown>>(patch: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function normalizeText(value: string | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function findStepForTopic(roadmap: LearningRoadmap, topic: string): RoadmapStep | null {
  const wanted = normalizeText(topic);
  if (!wanted) return null;
  const direct = roadmap.steps.find((step) => {
    const haystack = [step.title, step.description, ...(step.details ?? [])].map(normalizeText).join(" ");
    return normalizeText(step.title) === wanted || haystack.includes(wanted);
  });
  if (direct) return direct;
  const wantedWords = wanted.split(/[^a-z0-9+#.]+/).filter((word) => word.length > 1);
  if (wantedWords.length === 0) return null;
  for (const step of roadmap.steps) {
    const haystack = [step.title, step.description, ...(step.details ?? [])].map(normalizeText).join(" ");
    if (wantedWords.every((word) => haystack.includes(word))) return step;
  }
  return null;
}

function addSubtopicToSteps(steps: RoadmapStep[], subtopic: string): RoadmapStep[] {
  const clean = subtopic.trim();
  if (!clean) return steps;
  const existing = steps.find((step) => {
    const title = normalizeText(step.title);
    return title === normalizeText(clean) || (step.details ?? []).some((detail) => normalizeText(detail).includes(normalizeText(clean)));
  });
  if (existing) return steps;
  const roadmapLike: LearningRoadmap = {
    id: "temp",
    categoryId: "temp",
    level: "basic",
    steps,
    adoptedFromTemplateAt: null,
    createdAt: null,
    updatedAt: null,
  };
  const matched = findStepForTopic(roadmapLike, clean);
  if (matched) {
    return steps.map((step) =>
      step === matched || step.order === matched.order
        ? { ...step, details: [...(step.details ?? []), `Focus: ${clean}`] }
        : step
    );
  }
  // "Your focus" fallback: a real step so statuses/progress work with the
  // current roadmap model, added at the end and ordered deterministically.
  const withNew = renumberSteps([
    ...steps,
    {
      title: clean,
      description: "Your chosen focus subtopic.",
      details: [`Focus on ${clean}`],
      order: steps.length,
    },
  ]);
  return withNew;
}

function upsertProgress(
  ops: OpCollector,
  uid: string,
  working: PlanData,
  roadmap: LearningRoadmap,
  next: RoadmapProgress
) {
  ops.set(`users/${uid}/roadmapProgress/${roadmap.id}`, next as unknown as Record<string, unknown>);
  working.progressByRoadmap = { ...working.progressByRoadmap, [roadmap.id]: next };
}

class OpCollector {
  private ops = new Map<string, PlanWriteOp>();

  set(path: string, data: Record<string, unknown>) {
    this.ops.set(path, { op: "set", path, data });
  }

  update(path: string, data: Record<string, unknown>) {
    const existing = this.ops.get(path);
    if (existing?.op === "set") {
      this.ops.set(path, { op: "set", path, data: { ...existing.data, ...data } });
    } else if (existing?.op === "update") {
      this.ops.set(path, { op: "update", path, data: { ...existing.data, ...data } });
    } else {
      this.ops.set(path, { op: "update", path, data });
    }
  }

  delete(path: string) {
    this.ops.set(path, { op: "delete", path });
  }

  list(): PlanWriteOp[] {
    return [...this.ops.values()];
  }
}

/**
 * Builds the writes for one proposal/action list. Chained actions in one list
 * see each other's optimistic changes, so a "step done + goal complete"
 * proposal results in one consistent batch and one optimistic snapshot.
 */
export function buildPlanMutations(
  uid: string,
  data: PlanData,
  actions: PlanAction[],
  now: Date = new Date()
): PlanMutationPlan {
  const working = cloneData(data);
  working.uid = uid;
  const ops = new OpCollector();
  const remotes: RemotePlanAction[] = [];
  const nowIso = now.toISOString();
  const userPath = `users/${uid}`;

  const findRoadmap = (roadmapId: string): LearningRoadmap | undefined =>
    working.roadmaps.find((roadmap) => roadmap.id === roadmapId);

  const activeForCategory = (categoryId: string): LearningRoadmap[] =>
    working.roadmaps.filter((roadmap) => roadmap.categoryId === categoryId && !roadmap.archivedAt);

  const activeForInterest = (categoryId: string): LearningRoadmap | null => {
    const active = activeForCategory(categoryId);
    const interest = working.interests.find((item) => item.categoryId === categoryId);
    if (interest?.level) {
      const matching = active.find((roadmap) => roadmap.level === interest.level);
      if (matching) return matching;
    }
    return active[0] ?? null;
  };

  const setInterests = (next: UserInterest[]) => {
    working.interests = normalizeUserInterests(next);
    ops.update(userPath, { interests: working.interests });
  };

  // BK7: clears dangling link step references after a roadmap changes; links
  // themselves are never deleted.
  const cleanupLinks = () => {
    if (!working.links || working.links.length === 0) return;
    const cleaned = cleanupLinkStepRefs(working.links, working.roadmaps);
    if (cleaned.updates.length === 0) return;
    for (const update of cleaned.updates) {
      ops.update(`users/${uid}/links/${update.id}`, { stepId: update.stepId, updatedAt: PLAN_SERVER_TIMESTAMP });
    }
    working.links = cleaned.links;
  };

  const setNodeStatus = (roadmap: LearningRoadmap, nodeId: string, status: RoadmapStepStatus) => {
    const stored = working.progressByRoadmap[roadmap.id] ?? null;
    const current = stored
      ? reconcileRoadmapProgress(roadmap, stored, now)
      : createInitialRoadmapProgress(roadmap, now);
    const next: RoadmapProgress = {
      ...current,
      nodes: applyNodeStatus(current.nodes, nodeId, status),
      updatedAt: nowIso,
    };
    upsertProgress(ops, uid, working, roadmap, next);
  };

  const setStepStatus = (roadmap: LearningRoadmap, stepOrder: number, status: RoadmapStepStatus) => {
    const stored = working.progressByRoadmap[roadmap.id] ?? null;
    const current = stored
      ? reconcileRoadmapProgress(roadmap, stored, now)
      : createInitialRoadmapProgress(roadmap, now);
    const step = roadmap.steps.find((candidate) => candidate.order === stepOrder);
    const stepId = step?.id?.trim() || String(stepOrder);
    const next = applyRoadmapStepStatus(current, stepId, status, now);
    upsertProgress(ops, uid, working, roadmap, next);
  };

  for (const action of actions) {
    switch (action.type) {
      case "set-interest": {
        setInterests(action.interests);
        break;
      }
      case "add-interest": {
        const existing = working.interests.find((interest) => interest.categoryId === action.categoryId);
        const next = existing
          ? setUserInterestLevel(working.interests, action.categoryId, action.level ?? existing.level)
          : normalizeUserInterests([
              ...working.interests,
              {
                categoryId: action.categoryId,
                level: action.level ?? null,
                ...(action.subtopics ? { subtopics: action.subtopics } : {}),
              },
            ]);
        setInterests(next);
        break;
      }
      case "remove-interest": {
        setInterests(working.interests.filter((interest) => interest.categoryId !== action.categoryId));
        break;
      }
      case "set-interest-level": {
        setInterests(setUserInterestLevel(working.interests, action.categoryId, action.level));
        break;
      }
      case "set-interest-subtopics": {
        setInterests(setUserInterestSubtopics(working.interests, action.categoryId, action.subtopics));
        break;
      }
      case "set-interest-reference-slug": {
        setInterests(setUserInterestReferenceSlug(working.interests, action.categoryId, action.referenceSlug));
        break;
      }
      case "cleanup-link-steps": {
        cleanupLinks();
        break;
      }
      case "set-roadmap-node-status": {
        const roadmap = findRoadmap(action.roadmapId);
        if (!roadmap) break;
        setNodeStatus(roadmap, action.nodeId, action.status);
        break;
      }
      case "archive-roadmap": {
        const roadmap = findRoadmap(action.roadmapId);
        if (!roadmap) break;
        ops.update(`users/${uid}/learningRoadmaps/${roadmap.id}`, { archivedAt: nowIso });
        working.roadmaps = working.roadmaps.map((item) =>
          item.id === roadmap.id ? { ...item, archivedAt: nowIso } : item
        );
        break;
      }
      case "restore-roadmap": {
        const roadmap = findRoadmap(action.roadmapId);
        if (!roadmap) break;
        ops.update(`users/${uid}/learningRoadmaps/${roadmap.id}`, { archivedAt: null });
        working.roadmaps = working.roadmaps.map((item) =>
          item.id === roadmap.id ? { ...item, archivedAt: null } : item
        );
        break;
      }
      case "generate-roadmap": {
        remotes.push(action);
        break;
      }
      case "regenerate-roadmap": {
        remotes.push(action);
        break;
      }
      case "create-roadmap": {
        const roadmapId = action.roadmapId ?? generateLocalId("roadmap");
        const steps = renumberSteps(action.steps);
        const source = action.source ?? "generated";
        const doc = {
          categoryId: action.categoryId,
          level: action.level,
          steps,
          source,
          adoptedFromTemplateAt: source === "template" ? PLAN_SERVER_TIMESTAMP : null,
          createdAt: PLAN_SERVER_TIMESTAMP,
          updatedAt: PLAN_SERVER_TIMESTAMP,
        };
        ops.set(`users/${uid}/learningRoadmaps/${roadmapId}`, doc);
        const roadmap: LearningRoadmap = {
          id: roadmapId,
          categoryId: action.categoryId,
          level: action.level,
          steps,
          source,
          adoptedFromTemplateAt: null,
          createdAt: null,
          updatedAt: null,
        };
        working.roadmaps = [...working.roadmaps, roadmap];
        break;
      }
      case "update-roadmap-steps": {
        const roadmap = findRoadmap(action.roadmapId);
        if (!roadmap) break;
        const steps = renumberSteps(action.steps);
        ops.update(`users/${uid}/learningRoadmaps/${roadmap.id}`, { steps });
        const updated = { ...roadmap, steps };
        working.roadmaps = working.roadmaps.map((item) => (item.id === roadmap.id ? updated : item));
        const storedProgress = working.progressByRoadmap[roadmap.id];
        if (storedProgress) {
          const next = reconcileRoadmapProgress(updated, storedProgress, now);
          upsertProgress(ops, uid, working, updated, next);
        }
        cleanupLinks();
        break;
      }
      case "add-subtopic-to-roadmap": {
        const roadmap = activeForInterest(action.categoryId);
        if (!roadmap) break;
        const steps = addSubtopicToSteps(roadmap.steps, action.subtopic);
        if (steps === roadmap.steps) break;
        ops.update(`users/${uid}/learningRoadmaps/${roadmap.id}`, { steps });
        const updated = { ...roadmap, steps };
        working.roadmaps = working.roadmaps.map((item) => (item.id === roadmap.id ? updated : item));
        const storedProgress = working.progressByRoadmap[roadmap.id];
        if (storedProgress) {
          const next = reconcileRoadmapProgress(updated, storedProgress, now);
          upsertProgress(ops, uid, working, updated, next);
        }
        break;
      }
      case "mark-subtopic-skipped": {
        const roadmap = activeForInterest(action.categoryId);
        if (!roadmap) break;
        const step = findStepForTopic(roadmap, action.subtopic);
        if (!step) break;
        setStepStatus(roadmap, step.order, "skipped");
        break;
      }
      case "set-step-status": {
        const roadmap = findRoadmap(action.roadmapId);
        if (!roadmap) break;
        setStepStatus(roadmap, action.stepOrder, action.status);
        break;
      }
      case "create-goal": {
        const goalId = action.goalId ?? generateLocalId("goal");
        const linked = action.withStepLink || action.roadmapId != null;
        const roadmapId = linked ? action.roadmapId ?? null : null;
        const roadmapStepId = linked && action.roadmapStepId != null ? String(action.roadmapStepId) : null;
        const checklist = sanitizeGoalChecklist(action.input.checklist ?? []);
        const doc = {
          title: action.input.title,
          notes: action.input.notes || "",
          targetDate: action.input.targetDate || null,
          priority: action.input.priority ?? null,
          linkedPlaylists: action.input.linkedPlaylists || [],
          linkedVideos: action.input.linkedVideos || [],
          checklist,
          completed: false,
          completedAt: null,
          ...(linked ? { roadmapId, roadmapStepId } : {}),
          createdAt: PLAN_SERVER_TIMESTAMP,
          updatedAt: PLAN_SERVER_TIMESTAMP,
        };
        ops.set(`users/${uid}/goals/${goalId}`, doc);
        const goal: Goal = {
          id: goalId,
          title: action.input.title,
          notes: action.input.notes || "",
          targetDate: action.input.targetDate || null,
          priority: action.input.priority ?? null,
          linkedPlaylists: action.input.linkedPlaylists || [],
          linkedVideos: action.input.linkedVideos || [],
          checklist,
          completed: false,
          ...(linked ? { roadmapId, roadmapStepId } : {}),
          createdAt: null,
          updatedAt: null,
        };
        working.goals = [...working.goals, goal];
        break;
      }
      case "update-goal": {
        const goal = working.goals.find((item) => item.id === action.goalId);
        if (!goal) break;
        const rawPatch: Record<string, unknown> = { ...action.patch };
        if ("checklist" in rawPatch) rawPatch.checklist = sanitizeGoalChecklist(rawPatch.checklist);
        const patch = cleanPatch(rawPatch);
        ops.update(`users/${uid}/goals/${goal.id}`, { ...patch, updatedAt: PLAN_SERVER_TIMESTAMP });
        working.goals = working.goals.map((item) =>
          item.id === goal.id ? ({ ...item, ...patch } as Goal) : item
        );
        break;
      }
      case "complete-goal": {
        const goal = working.goals.find((item) => item.id === action.goalId);
        if (!goal) break;
        ops.update(`users/${uid}/goals/${goal.id}`, {
          completed: action.completed,
          completedAt: action.completed ? PLAN_SERVER_TIMESTAMP : null,
          updatedAt: PLAN_SERVER_TIMESTAMP,
        });
        working.goals = working.goals.map((item) =>
          item.id === goal.id ? { ...item, completed: action.completed } : item
        );
        break;
      }
      case "delete-goal": {
        const exists = working.goals.some((item) => item.id === action.goalId);
        if (!exists) break;
        ops.delete(`users/${uid}/goals/${action.goalId}`);
        working.goals = working.goals.filter((item) => item.id !== action.goalId);
        break;
      }
      case "link-goal-to-step":
      case "relink-goal-to-step": {
        const goal = working.goals.find((item) => item.id === action.goalId);
        if (!goal) break;
        const patch = { roadmapId: action.roadmapId, roadmapStepId: action.stepId };
        ops.update(`users/${uid}/goals/${goal.id}`, { ...patch, updatedAt: PLAN_SERVER_TIMESTAMP });
        working.goals = working.goals.map((item) => (item.id === goal.id ? { ...item, ...patch } : item));
        break;
      }
      case "unlink-goal-from-step": {
        const goal = working.goals.find((item) => item.id === action.goalId);
        if (!goal) break;
        const patch = { roadmapId: null, roadmapStepId: null };
        ops.update(`users/${uid}/goals/${goal.id}`, { ...patch, updatedAt: PLAN_SERVER_TIMESTAMP });
        working.goals = working.goals.map((item) => (item.id === goal.id ? { ...item, ...patch } : item));
        break;
      }
      case "sync-step-target-date": {
        // Display-only: step shows its linked goal's targetDate; nothing stored.
        break;
      }
      default: {
        const exhaustive: never = action;
        void exhaustive;
      }
    }
  }

  return { ops: ops.list(), remotes, nextData: working };
}

/** Executes write ops through one writer/batch. Rolls back the fake writer on failure. */
export async function executePlanWriteOps(writer: PlanBatchWriter, ops: PlanWriteOp[]): Promise<void> {
  try {
    for (const op of ops) {
      if (op.op === "set") writer.set(op.path, op.data);
      else if (op.op === "update") writer.update(op.path, op.data);
      else writer.delete(op.path);
    }
    await writer.commit();
  } catch (error) {
    try {
      await writer.rollback?.();
    } catch {
      // Rollback is best-effort; the original write error is what matters.
    }
    throw error;
  }
}

/**
 * Applies optimistic data, runs the write, and restores `previous` on failure.
 * Used by PlanProvider so every page sees the rollback consistently.
 */
export async function applyWithRollback<T>(
  previous: T,
  optimistic: T,
  setState: (value: T) => void,
  work: () => Promise<void>
): Promise<void> {
  setState(optimistic);
  try {
    await work();
  } catch (error) {
    setState(previous);
    throw error;
  }
}
