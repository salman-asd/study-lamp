import { doc, serverTimestamp, writeBatch } from "@/lib/firestore/instrumented";
import { readDocLocalFirst } from "@/lib/firestore/readThrough";
import { db } from "@/lib/firebase";
import { listGoals } from "@/lib/firestore/goals";
import { listLinks } from "@/lib/firestore/links";
import { listLearningRoadmaps, listRoadmapProgress } from "@/lib/firestore/roadmaps";
import { normalizeUserInterests } from "@/lib/userInterests";
import {
  executePlanWriteOps,
  PLAN_SERVER_TIMESTAMP,
  type GenerationResult,
  type GenerationRemovedStep,
  type PlanBatchWriter,
  type PlanMutationPlan,
} from "@/lib/planActions";
import type { PlanData } from "@/lib/planState";
import type { RoadmapLevel, RoadmapProgress, UserInterest } from "@/types";

/** One cached read for the whole PlanProvider session: profile interests + roadmaps + progress + goals + links. */
export async function loadPlanData(uid: string): Promise<PlanData> {
  const [profileRes, roadmaps, progress, goals, links] = await Promise.all([
    readDocLocalFirst(doc(db, "users", uid)),
    listLearningRoadmaps(uid),
    listRoadmapProgress(uid).catch(() => [] as RoadmapProgress[]),
    listGoals(uid),
    listLinks(uid).catch(() => []),
  ]);
  const profile = profileRes.data.data() as { interests?: UserInterest[] } | undefined;
  return {
    uid,
    interests: normalizeUserInterests(profile?.interests ?? []),
    roadmaps,
    progressByRoadmap: Object.fromEntries(progress.map((item) => [item.roadmapId, item])),
    goals,
    links,
  };
}

function resolveServerTimestamp(value: unknown): unknown {
  if (value === PLAN_SERVER_TIMESTAMP) return serverTimestamp();
  if (Array.isArray(value)) return value.map(resolveServerTimestamp);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(source).map(([key, item]) => [key, resolveServerTimestamp(item)])
    );
  }
  return value;
}

function documentRef(path: string) {
  return doc(db, path);
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseRemovedSteps(value: unknown): GenerationRemovedStep[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object" && !Array.isArray(item))
    .map((item) => ({
      id: typeof item.id === "string" && item.id ? item.id : null,
      title: typeof item.title === "string" ? item.title : "",
      order: typeof item.order === "number" ? item.order : 0,
      phaseId: typeof item.phaseId === "string" && item.phaseId ? item.phaseId : null,
      kind: typeof item.kind === "string" ? item.kind : "learn",
    }))
    .filter((step) => step.title !== "");
}

function parseGenerationResult(payload: unknown): GenerationResult {
  const record = recordOf(payload);
  const level = record.level === "intermediate" || record.level === "advanced" ? record.level : "basic" as RoadmapLevel;
  return {
    categoryId: typeof record.categoryId === "string" ? record.categoryId : "",
    categoryName: typeof record.categoryName === "string" ? record.categoryName : "",
    level,
    roadmapId: typeof record.roadmapId === "string" && record.roadmapId ? record.roadmapId : null,
    removedSteps: parseRemovedSteps(record.removedSteps),
    referenceSlug: typeof record.referenceSlug === "string" && record.referenceSlug ? record.referenceSlug : null,
    referenceTitle: typeof record.referenceTitle === "string" && record.referenceTitle ? record.referenceTitle : null,
  };
}

/** Executes one mutation plan: all Firestore ops in one atomic batch, then AI generation calls. */
export async function commitPlanMutations(
  idToken: string,
  plan: PlanMutationPlan
): Promise<GenerationResult[]> {
  if (plan.ops.length > 0) {
    const batch = writeBatch(db);
    const writer: PlanBatchWriter = {
      set(path, data) {
        batch.set(documentRef(path), resolveServerTimestamp(data) as Record<string, unknown>);
      },
      update(path, data) {
        batch.update(documentRef(path), resolveServerTimestamp(data) as Record<string, unknown>);
      },
      delete(path) {
        batch.delete(documentRef(path));
      },
      commit: () => batch.commit(),
    };
    await executePlanWriteOps(writer, plan.ops);
  }

  const generations: GenerationResult[] = [];
  for (const remote of plan.remotes) {
    const response = await fetch("/api/ai/roadmap/generate", {
      method: "POST",
      headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        categoryId: remote.categoryId,
        categoryName: remote.categoryName || remote.categoryId,
        level: remote.level,
        subtopics: remote.subtopics ?? [],
        ...(remote.type === "regenerate-roadmap" ? { roadmapId: remote.roadmapId } : {}),
        ...(remote.referenceSlug !== undefined ? { referenceSlug: remote.referenceSlug } : {}),
        ...(remote.language ? { language: remote.language } : {}),
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.error || "Unable to generate this roadmap.");
    }
    generations.push(parseGenerationResult(payload));
  }
  return generations;
}
