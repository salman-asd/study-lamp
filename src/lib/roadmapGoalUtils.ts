import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import type { OnboardingRoadmapOffer, RoadmapLevel, RoadmapStep, RoadmapProgress, RoadmapStepStatus, RoadmapStepStatusEntry } from "@/types";
import { normalizeNodeStatuses } from "@/lib/roadmapNodes";

const ROADMAP_LEVELS: RoadmapLevel[] = ["basic", "intermediate", "advanced"];

/**
 * Parses the `generate` query param onboarding hands off to /roadmap.
 *
 * The value round-trips through a URL, so it's untrusted input: anything
 * malformed, truncated by a link shortener, or hand-edited just means "no
 * offer" rather than a crash on page load. Returning null is always a valid
 * outcome here — the roadmap page works fine without an offer.
 */
export function parseOnboardingRoadmapOffer(raw: string | null | undefined): OnboardingRoadmapOffer | null {
  if (!raw) return null;

  // Decode defensively: useSearchParams().get() already hands us a decoded
  // value, but buildOnboardingRoadmapOffer (and any URL copied out of the
  // address bar) produces an encoded one. decodeURIComponent throws on a bare
  // "%", so a malformed param falls back to the raw string rather than
  // taking down the page.
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // keep raw
  }

  try {
    const parsed = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object") return null;

    const record = parsed as Record<string, unknown>;
    const categoryId = typeof record.categoryId === "string" ? record.categoryId.trim() : "";
    const categoryName = typeof record.categoryName === "string" ? record.categoryName.trim() : "";
    const level = record.level;

    if (!categoryId || !categoryName) return null;
    if (typeof level !== "string" || !ROADMAP_LEVELS.includes(level as RoadmapLevel)) return null;

    return { categoryId, categoryName, level: level as RoadmapLevel };
  } catch {
    return null;
  }
}

/**
 * Auto-generates `offer` query params for a single onboarding hand-off.
 * Kept next to the parser so the two can't drift apart.
 */
export function buildOnboardingRoadmapOffer(offer: OnboardingRoadmapOffer): string {
  return encodeURIComponent(JSON.stringify(offer));
}

/**
 * Default target date for a goal created from a roadmap step (Phase C2).
 *
 * Anchored on the step's own `week` when the roadmap has one, so "Week 4"
 * lands four weeks out rather than on an arbitrary date; steps without a
 * week fall back to a modest two-week horizon. Both are clamped the same way
 * goalDraftTargetDate clamps AI-suggested dates, so a malformed `week` can't
 * produce a date in the past or decades in the future.
 */
export function defaultGoalTargetDateForStep(step: Pick<RoadmapStep, "week">, now: Date = new Date()): string {
  const weeks = Number.isFinite(step.week as number) && (step.week as number) > 0 ? (step.week as number) : 2;
  const days = Math.min(365, Math.max(1, Math.round(weeks * 7)));
  return format(addDays(now, days), "yyyy-MM-dd");
}

/**
 * Spreads goal target dates across a roadmap's remaining steps.
 *
 * Used when a user sets goals from several steps at once: giving every goal
 * the same "week N" date would stack them on one day and make the pace
 * numbers meaningless. Steps without a `week` are spaced by `fallbackSpacingDays`
 * from the previous goal's date instead.
 */
export function spreadGoalTargetDates(
  steps: Array<Pick<RoadmapStep, "week">>,
  now: Date = new Date(),
  fallbackSpacingDays = 7
): string[] {
  return steps.map((step, index) => {
    if (Number.isFinite(step.week as number) && (step.week as number) > 0) {
      return defaultGoalTargetDateForStep(step, now);
    }
    return format(addDays(now, Math.min(365, Math.max(1, (index + 1) * fallbackSpacingDays))), "yyyy-MM-dd");
  });
}

/**
 * Index of the step a user is currently "on" for a roadmap, given how much of
 * the linked content they've finished.
 *
 * Deliberately simple and predictable: progress is measured in completed
 * videos, and the step index is capped so the last step stays reachable
 * instead of running off the end of the list once everything is watched.
 * Returns 0 for an empty step list so callers never have to guard.
 */
export function currentRoadmapStepIndex(steps: RoadmapStep[], completedVideos: number): number {
  if (!steps || steps.length === 0) return 0;
  const safeCompleted = Number.isFinite(completedVideos) ? Math.max(0, Math.floor(completedVideos)) : 0;
  return Math.min(safeCompleted, steps.length - 1);
}

/** True when a target date ("YYYY-MM-DD") is in the past. */
export function isTargetDatePast(targetDate: string | null | undefined, now: Date = new Date()): boolean {
  if (!targetDate) return false;
  const due = parseISO(targetDate);
  if (Number.isNaN(due.getTime())) return false;
  return differenceInCalendarDays(due, now) < 0;
}

/**
 * Gets the status of a specific step from RoadmapProgress.
 * Returns "todo" if not found (defensive).
 */
export function getStepStatus(
  progress: RoadmapProgress | null,
  step: number | string | Pick<RoadmapStep, "id" | "order">
): RoadmapStepStatus {
  if (!progress) return "todo";
  const stepId = typeof step === "object" ? stableRoadmapStepId(step) : String(step);
  const entry = progress.steps.find((s) => s.stepId === stepId);
  return entry?.status ?? "todo";
}

export function stableRoadmapStepId(step: Pick<RoadmapStep, "id" | "order">): string {
  return step.id?.trim() || String(step.order);
}

/**
 * Computes real progress from RoadmapProgress (step statuses), not from video counts.
 * Returns the same shape as resolveCurrentStep for API compatibility.
 */
export function getRoadmapProgressSummary(
  roadmap: { steps: RoadmapStep[] },
  progress: RoadmapProgress | null
): { step: RoadmapStep | null; index: number; completedSteps: number } {
  const steps = roadmap.steps ?? [];
  if (steps.length === 0) return { step: null, index: 0, completedSteps: 0 };

  if (!progress) {
    // No progress doc yet - all steps are todo, current is first
    return { step: steps[0] ?? null, index: 0, completedSteps: 0 };
  }

  // Recompute derived values from the authoritative progress entries instead
  // of trusting denormalized aggregates that may be stale after reorder.
  const statusById = new Map(progress.steps.map((entry) => [entry.stepId, entry.status]));
  const statuses = steps.map((step) => statusById.get(stableRoadmapStepId(step)) ?? "todo");
  const currentStepIndex = computeCurrentStepIndex(statuses.map((status) => ({ status })));
  const currentStep = steps[currentStepIndex] ?? null;
  const completedSteps = statuses.filter((status) => status === "done").length;

  return { step: currentStep, index: currentStepIndex, completedSteps };
}

/**
 * Resolves the current step using REAL step statuses from RoadmapProgress.
 * This replaces the video-count-based logic in recommendations.ts.
 */
export function resolveCurrentStepWithProgress(
  roadmap: { steps: RoadmapStep[] },
  progress: RoadmapProgress | null
): { step: RoadmapStep | null; index: number; completedSteps: number } {
  return getRoadmapProgressSummary(roadmap, progress);
}

/** The index of the first step that is still todo/learning, or the last step
 *  when everything is done/skipped. Keeps the "current step" inside the list. */
function computeCurrentStepIndex(steps: Array<{ status: RoadmapStepStatus }>): number {
  if (steps.length === 0) return 0;
  for (let i = 0; i < steps.length; i += 1) {
    if (steps[i].status === "todo" || steps[i].status === "learning") return i;
  }
  return steps.length - 1;
}

/** Creates an all-todo progress document for a freshly generated roadmap. */
export function createInitialRoadmapProgress(
  roadmap: { id: string; categoryId: string; level: RoadmapLevel; steps: RoadmapStep[] },
  now: Date = new Date()
): RoadmapProgress {
  const updatedAt = now.toISOString();
  const steps = (roadmap.steps ?? []).map((step) => ({
    stepId: stableRoadmapStepId(step),
    title: step.title,
    status: "todo" as RoadmapStepStatus,
    doneAt: null,
    updatedAt,
  }));
  return {
    roadmapId: roadmap.id,
    categoryId: roadmap.categoryId,
    level: roadmap.level,
    steps,
    currentStepIndex: computeCurrentStepIndex(steps),
    completedSteps: 0,
    updatedAt,
  };
}

/**
 * Returns a new progress object with one step's status changed, recalculating
 * the current step and completed count. Pure so both the Firestore layer and
 * the page's optimistic state share one implementation.
 */
export function applyRoadmapStepStatus(
  progress: RoadmapProgress,
  stepOrder: number | string,
  status: RoadmapStepStatus,
  now: Date = new Date()
): RoadmapProgress {
  const updatedAt = now.toISOString();
  const stepId = String(stepOrder);
  if (!progress.steps.some((step) => step.stepId === stepId)) {
    return progress;
  }
  const steps = progress.steps.map((step) =>
    step.stepId === stepId
      ? { ...step, status, doneAt: status === "done" ? updatedAt : null, updatedAt }
      : step
  );
  return {
    ...progress,
    steps,
    currentStepIndex: computeCurrentStepIndex(steps),
    completedSteps: steps.filter((step) => step.status === "done").length,
    updatedAt,
  };
}

function normalizeStepTitle(title: string | undefined): string {
  return (title ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Reconciles stored progress with a roadmap's current steps after the user
 * edits or regenerates the roadmap:
 * - a step whose id/order still points at the same title keeps its status;
 * - a step whose title moved to a different order keeps its status by title;
 * - new steps start as todo;
 * - entries whose step no longer exists are dropped.
 */
export function reconcileRoadmapProgress(
  roadmap: { id: string; categoryId: string; level: RoadmapLevel; steps: RoadmapStep[] },
  progress: RoadmapProgress | null,
  now: Date = new Date()
): RoadmapProgress {
  const updatedAt = now.toISOString();
  const existingSteps = progress?.steps ?? [];
  const existingById = new Map(existingSteps.map((step) => [step.stepId, step]));
  const usedIds = new Set<string>();

  // First match by id when the title at that id is unchanged (or unknown for
  // documents written before titles were stored).
  const tentative = (roadmap.steps ?? []).map((step) => {
    const stableId = stableRoadmapStepId(step);
    const existing = existingById.get(stableId) ?? existingById.get(String(step.order));
    if (!existing) return null;
    if (existing.title != null && normalizeStepTitle(existing.title) !== normalizeStepTitle(step.title)) {
      return null;
    }
    usedIds.add(existing.stepId);
    return existing;
  });

  // Then let unmatched steps claim an unused entry with the same title.
  const existingByTitle = new Map<string, RoadmapStepStatusEntry[]>();
  for (const entry of existingSteps) {
    const key = normalizeStepTitle(entry.title);
    if (!key) continue;
    existingByTitle.set(key, [...(existingByTitle.get(key) ?? []), entry]);
  }

  const steps: RoadmapStepStatusEntry[] = (roadmap.steps ?? []).map((step, index) => {
    const stepId = stableRoadmapStepId(step);
    let matched: RoadmapStepStatusEntry | null = tentative[index] ?? null;
    if (!matched) {
      const candidates = existingByTitle.get(normalizeStepTitle(step.title)) ?? [];
      matched = candidates.find((entry) => !usedIds.has(entry.stepId)) ?? null;
      if (matched) usedIds.add(matched.stepId);
    }
    if (matched) {
      return {
        stepId,
        title: step.title,
        status: matched.status,
        doneAt: matched.doneAt,
        updatedAt: matched.updatedAt,
      };
    }
    return {
      stepId,
      title: step.title,
      status: "todo" as RoadmapStepStatus,
      doneAt: null,
      updatedAt,
    };
  });

  return {
    roadmapId: roadmap.id,
    categoryId: roadmap.categoryId,
    level: roadmap.level,
    steps,
    currentStepIndex: computeCurrentStepIndex(steps),
    completedSteps: steps.filter((step) => step.status === "done").length,
    ...(progress?.nodes ? { nodes: normalizeNodeStatuses(progress.nodes) } : {}),
    updatedAt,
  };
}
