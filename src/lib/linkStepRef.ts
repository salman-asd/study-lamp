/**
 * Pure link ⇄ roadmap step reference helpers (v13.2 BK7).
 *
 * A link may carry `roadmapId` + `stepId` (a step's `id`, or its legacy
 * `order` as a string). This module resolves the chip label ("React · Hooks")
 * and lists the links for a step. A missing roadmap or step is never an error:
 * the link keeps working and its chip disappears.
 */

import { stepMatchesLink } from "@/lib/roadmapModel";
import type { LearningRoadmap, LinkBookmark, RoadmapStep } from "@/types";

/**
 * The `stepId` value to store for a step. New roadmaps always have ids (IR1);
 * legacy steps fall back to their order so the link still resolves.
 */
export function stepRefFor(step: Pick<RoadmapStep, "id" | "order">): string {
  return step.id || String(step.order);
}

/**
 * Display name for a roadmap's category. Categories are stored separately from
 * the plan, so callers pass the loaded `categoryNames` map when available; the
 * fallback humanizes a slug-like id ("web-development" → "Web Development").
 */
export function categoryDisplayName(
  categoryId: string,
  categoryNames?: Readonly<Record<string, string | undefined>> | ReadonlyMap<string, string>,
): string {
  const id = (categoryId ?? "").trim();
  if (!id) return "Roadmap";
  const name = categoryNames instanceof Map
    ? categoryNames.get(id)
    : categoryNames
      ? (categoryNames as Readonly<Record<string, string | undefined>>)[id]
      : undefined;
  const clean = (name ?? "").trim();
  if (clean) return clean;
  return id
    .replace(/[-_]+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export interface LinkStepRef {
  roadmap: LearningRoadmap;
  step: RoadmapStep;
  /** Display name of the roadmap's category ("React"). */
  roadmapLabel: string;
  /** Step title ("Hooks"). */
  label: string;
  href: string;
}

/** Resolves the step a link points to, or null when the roadmap/step no longer exists. */
export function resolveLinkStep(
  link: Pick<LinkBookmark, "roadmapId" | "stepId">,
  roadmaps: Pick<LearningRoadmap, "id" | "steps" | "categoryId">[],
  categoryNames?: Readonly<Record<string, string | undefined>> | ReadonlyMap<string, string>,
): LinkStepRef | null {
  if (!link.roadmapId || link.stepId == null || link.stepId === "") return null;
  const roadmap = roadmaps.find((item) => item.id === link.roadmapId);
  if (!roadmap) return null;
  const step = roadmap.steps.find((item) => stepMatchesLink(item, link.stepId));
  if (!step) return null;
  return {
    roadmap: roadmap as LearningRoadmap,
    step,
    roadmapLabel: categoryDisplayName(roadmap.categoryId, categoryNames),
    label: step.title,
    href: `/roadmap?step=${encodeURIComponent(stepRefFor(step))}`,
  };
}

/** Links attached to one step (Resources in the step drawer). */
export function linksForStep<T extends Pick<LinkBookmark, "roadmapId" | "stepId">>(
  links: T[],
  roadmapId: string | null | undefined,
  step: Pick<RoadmapStep, "id" | "order"> | null | undefined,
): T[] {
  if (!roadmapId || !step) return [];
  return links.filter((link) => link.roadmapId === roadmapId && link.stepId != null && stepMatchesLink(step, link.stepId));
}

/** The roadmap a link should point to for a step: the active roadmap id passed in, never guessed. */
export function linkStepPatch(roadmapId: string, step: Pick<RoadmapStep, "id" | "order">): { roadmapId: string; stepId: string } {
  return { roadmapId, stepId: stepRefFor(step) };
}

export interface LinkStepCleanupPatch {
  id: string;
  stepId: null;
}

/**
 * BK7 cleanup: deleting a roadmap or step (or regenerating without it) leaves
 * links alone but clears the dangling `stepId` at the next sync. Links are
 * never deleted, and links without a step reference are returned untouched.
 */
export function cleanupLinkStepRefs<T extends Pick<LinkBookmark, "id" | "roadmapId" | "stepId">>(
  links: T[],
  roadmaps: Pick<LearningRoadmap, "id" | "steps">[],
): { links: T[]; updates: LinkStepCleanupPatch[] } {
  const updates: LinkStepCleanupPatch[] = [];
  const next = (links ?? []).map((link) => {
    if (link.stepId == null || link.stepId === "") return link;
    const roadmap = link.roadmapId ? roadmaps.find((item) => item.id === link.roadmapId) : undefined;
    const step = roadmap?.steps.find((item) => stepMatchesLink(item, link.stepId));
    if (step) return link;
    updates.push({ id: link.id, stepId: null });
    return { ...link, stepId: null };
  });
  return { links: next, updates };
}
