import { addDoc, collection, doc, getDoc, limit, query, serverTimestamp, setDoc, updateDoc, where } from "@/lib/firestore/instrumented";
import { readDocLocalFirst, readLocalFirst } from "@/lib/firestore/readThrough";
import { db } from "@/lib/firebase";
import { renumberSteps, sanitizeRoadmapSteps } from "@/lib/roadmapUtils";
import { applyRoadmapStepStatus, createInitialRoadmapProgress, reconcileRoadmapProgress } from "@/lib/roadmapGoalUtils";
import type { LearningRoadmap, RoadmapLevel, RoadmapTemplate, RoadmapStep, RoadmapProgress, RoadmapStepStatus } from "@/types";

const roadmapTemplateDocId = (categoryId: string, level: RoadmapLevel) => `${categoryId}_${level}`;

export function newRoadmapId(uid: string): string {
  return doc(collection(db, "users", uid, "learningRoadmaps")).id;
}

export async function listRoadmapTemplates(categoryId: string): Promise<RoadmapTemplate[]> {
  const { data: snap } = await readLocalFirst(query(collection(db, "roadmapTemplates"), where("categoryId", "==", categoryId)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as RoadmapTemplate));
}

export async function getRoadmapTemplate(categoryId: string, level: RoadmapLevel): Promise<RoadmapTemplate | null> {
  const { data: snap } = await readDocLocalFirst(doc(db, "roadmapTemplates", roadmapTemplateDocId(categoryId, level)));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as RoadmapTemplate) : null;
}

export async function upsertRoadmapTemplate(categoryId: string, level: RoadmapLevel, steps: RoadmapStep[]) {
  const safeSteps = sanitizeRoadmapSteps(steps);
  const ref = doc(db, "roadmapTemplates", roadmapTemplateDocId(categoryId, level));
  await setDoc(ref, {
    categoryId,
    level,
    steps: safeSteps,
    generatedAt: serverTimestamp(),
  }, { merge: true });
}

export async function saveRoadmapPlan(categoryId: string, plan: Record<RoadmapLevel, RoadmapStep[]>) {
  await Promise.all([
    upsertRoadmapTemplate(categoryId, "basic", plan.basic ?? []),
    upsertRoadmapTemplate(categoryId, "intermediate", plan.intermediate ?? []),
    upsertRoadmapTemplate(categoryId, "advanced", plan.advanced ?? []),
  ]);
}

export async function listLearningRoadmaps(uid: string): Promise<LearningRoadmap[]> {
  const { data: snap } = await readLocalFirst(query(collection(db, "users", uid, "learningRoadmaps"), limit(50)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as LearningRoadmap));
}

export async function getLearningRoadmap(uid: string, roadmapId: string): Promise<LearningRoadmap | null> {
  const { data: snap } = await readDocLocalFirst(doc(db, "users", uid, "learningRoadmaps", roadmapId));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as LearningRoadmap) : null;
}

export async function adoptRoadmapTemplate(uid: string, categoryId: string, level: RoadmapLevel) {
  const template = await getRoadmapTemplate(categoryId, level);
  if (!template) throw new Error("Roadmap template does not exist yet.");

  const steps = sanitizeRoadmapSteps(template.steps);
  const ref = await addDoc(collection(db, "users", uid, "learningRoadmaps"), {
    categoryId,
    level,
    steps,
    adoptedFromTemplateAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return ref.id;
}

export async function updateLearningRoadmap(uid: string, roadmapId: string, steps: RoadmapStep[]) {
  await updateDoc(doc(db, "users", uid, "learningRoadmaps", roadmapId), {
    steps,
    updatedAt: serverTimestamp(),
  });
}

export async function createLearningRoadmap(
  uid: string,
  categoryId: string,
  level: RoadmapLevel,
  steps: RoadmapStep[],
  source: "generated" | "imported" = "imported"
): Promise<string> {
  const safeSteps = renumberSteps(steps);
  const ref = await addDoc(collection(db, "users", uid, "learningRoadmaps"), {
    categoryId,
    level,
    steps: safeSteps,
    source,
    adoptedFromTemplateAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

/** Gets the user's progress on a specific roadmap. */
export async function getRoadmapProgress(uid: string, roadmapId: string): Promise<RoadmapProgress | null> {
  const { data: snap } = await readDocLocalFirst(doc(db, "users", uid, "roadmapProgress", roadmapId));
  if (!snap.exists()) return null;
  return snap.data() as RoadmapProgress;
}

/** Initializes progress for a new roadmap (all steps todo) and returns it. */
export async function initRoadmapProgress(
  uid: string,
  roadmap: { id: string; categoryId: string; level: RoadmapLevel; steps: RoadmapStep[] }
): Promise<RoadmapProgress> {
  const progress = createInitialRoadmapProgress(roadmap);
  await setDoc(doc(db, "users", uid, "roadmapProgress", roadmap.id), progress);
  return progress;
}

/**
 * Updates a single step's status, recalculates aggregates, and returns the
 * updated progress. Initializes the doc on demand for roadmaps created before
 * progress tracking existed.
 */
export async function updateRoadmapStepStatus(
  uid: string,
  roadmap: { id: string; categoryId: string; level: RoadmapLevel; steps: RoadmapStep[] },
  stepOrder: number,
  status: RoadmapStepStatus
): Promise<RoadmapProgress> {
  const progressRef = doc(db, "users", uid, "roadmapProgress", roadmap.id);
  const { data: snap } = await readDocLocalFirst(progressRef);
  const current = snap.exists()
    ? reconcileRoadmapProgress(roadmap, snap.data() as RoadmapProgress)
    : createInitialRoadmapProgress(roadmap);
  const step = roadmap.steps.find((candidate) => candidate.order === stepOrder);
  const stableId = step?.id?.trim() || String(stepOrder);
  const next = applyRoadmapStepStatus(current, stableId, status);
  await setDoc(progressRef, next);
  return next;
}

/** Gets all roadmap progress docs for a user. */
export async function listRoadmapProgress(uid: string): Promise<RoadmapProgress[]> {
  const { data: snap } = await readLocalFirst(query(collection(db, "users", uid, "roadmapProgress"), limit(50)));
  return snap.docs.map((d) => d.data() as RoadmapProgress);
}
