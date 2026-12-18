import { doc, getDoc, serverTimestamp, writeBatch } from "@/lib/firestore/instrumented";
import { db } from "@/lib/firebase";
import { listGoals } from "@/lib/firestore/goals";
import { listLearningRoadmaps, listRoadmapProgress } from "@/lib/firestore/roadmaps";
import { normalizeUserInterests } from "@/lib/userInterests";
import { executePlanWriteOps, PLAN_SERVER_TIMESTAMP, type PlanBatchWriter, type PlanMutationPlan } from "@/lib/planActions";
import type { PlanData } from "@/lib/planState";
import type { RoadmapProgress, UserInterest } from "@/types";

/** One cached read for the whole PlanProvider session: profile interests + roadmaps + progress + goals. */
export async function loadPlanData(uid: string): Promise<PlanData> {
  const [profileSnap, roadmaps, progress, goals] = await Promise.all([
    getDoc(doc(db, "users", uid)),
    listLearningRoadmaps(uid),
    listRoadmapProgress(uid).catch(() => [] as RoadmapProgress[]),
    listGoals(uid),
  ]);
  const profile = profileSnap.data() as { interests?: UserInterest[] } | undefined;
  return {
    uid,
    interests: normalizeUserInterests(profile?.interests ?? []),
    roadmaps,
    progressByRoadmap: Object.fromEntries(progress.map((item) => [item.roadmapId, item])),
    goals,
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

/** Executes one mutation plan: all Firestore ops in one atomic batch, then AI generation calls. */
export async function commitPlanMutations(
  idToken: string,
  plan: PlanMutationPlan
): Promise<void> {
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
        ...(remote.language ? { language: remote.language } : {}),
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.error || "Unable to generate this roadmap.");
    }
  }
}
