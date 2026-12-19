/**
 * Pure roadmap data-model v2 helpers (no React, no Firebase).
 *
 * Roadmaps stay one Firestore document per category + level:
 *   { phases?: RoadmapPhase[], steps: RoadmapStep[] }
 * Legacy flat roadmaps (no `phases`) still group into a synthetic "Plan"
 * phase or week buckets so every view can share one model.
 */

import { addDays, format } from "date-fns";
import type {
  LearningRoadmap,
  RoadmapPhase,
  RoadmapProgress,
  RoadmapStep,
  RoadmapStepKind,
  RoadmapStepStatus,
} from "@/types";
import { sanitizeRoadmapStepDetails } from "@/lib/roadmapUtils";

export const MAX_ROADMAP_PHASES = 6;
export const MAX_ROADMAP_STEPS = 60;
export const MIN_ROADMAP_EST_HOURS = 0.5;
export const MAX_ROADMAP_EST_HOURS = 80;
/** Legacy steps without estHours fall back to this so time estimates stay usable. */
export const DEFAULT_STEP_HOURS = 1;

export const ROADMAP_STEP_KINDS: readonly RoadmapStepKind[] = [
  "learn",
  "practice",
  "project",
  "checkpoint",
];

const STEP_STATUSES: readonly RoadmapStepStatus[] = ["todo", "learning", "done", "skipped"];
const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const STEP_ID_LENGTH = 8;

export interface RoadmapPhaseGroup {
  id: string;
  title: string;
  summary?: string;
  order: number;
  /** True when the group was inferred for a legacy flat roadmap (Plan / week buckets). */
  legacy: boolean;
  steps: RoadmapStep[];
}

export interface PhaseProgress {
  done: number;
  total: number;
  percent: number;
}

export interface HoursLeftSummary {
  /** Remaining estimated hours on required, unfinished steps. */
  hours: number;
  /** Remaining weeks at the provided weekly pace, or null when no pace is set. */
  weeks: number | null;
  totalHours: number;
  doneHours: number;
}

export interface RoadmapV2ValidationResult {
  ok: boolean;
  phases: RoadmapPhase[];
  steps: RoadmapStep[];
  errors: string[];
}

export interface MergeRegeneratedResult {
  steps: RoadmapStep[];
  /** Old steps that did not match an id or title in the new plan. */
  removed: RoadmapStep[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function copyOrderedSteps(steps: RoadmapStep[] | undefined): RoadmapStep[] {
  return (steps ?? [])
    .map((step, index) => ({ step, index }))
    .sort((a, b) => (a.step.order ?? 0) - (b.step.order ?? 0) || a.index - b.index)
    .map((entry) => entry.step);
}

function normalizeTitleKey(title: string | undefined): string {
  return (title ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function clampFiniteNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function validWeek(week: unknown): number | null {
  const n = clampFiniteNumber(week);
  if (n === null || n <= 0) return null;
  return n;
}

/**
 * Groups a roadmap's steps into ordered phases.
 * - v2 roadmaps use their explicit `phases` (steps with a missing/unknown phaseId
 *   land in a synthetic "Plan" fallback group instead of disappearing).
 * - legacy flat roadmaps with `week` values are bucketed into two-week groups
 *   ("Week 1" / "Weeks 1-2"); week-less ones become a single "Plan" group.
 */
export function groupByPhase(roadmap: Pick<LearningRoadmap, "phases" | "steps">): RoadmapPhaseGroup[] {
  const steps = copyOrderedSteps(roadmap.steps);
  const phases = (roadmap.phases ?? [])
    .map((phase, index) => ({ phase, index }))
    .filter((entry) => !!entry.phase && typeof entry.phase.id === "string" && entry.phase.id.trim() !== "")
    .sort((a, b) => (a.phase.order ?? 0) - (b.phase.order ?? 0) || a.index - b.index)
    .map((entry) => entry.phase);

  if (phases.length > 0) {
    const phaseIds = new Set(phases.map((phase) => phase.id));
    const groups: RoadmapPhaseGroup[] = phases.map((phase) => {
      const group: RoadmapPhaseGroup = {
        id: phase.id,
        title: phase.title,
        order: phase.order,
        legacy: false,
        steps: steps.filter((step) => step.phaseId === phase.id),
      };
      if (phase.summary) group.summary = phase.summary;
      return group;
    });
    const orphans = steps.filter((step) => !step.phaseId || !phaseIds.has(step.phaseId));
    if (orphans.length > 0) {
      groups.push({
        id: "__plan",
        title: "Plan",
        order: groups.length,
        legacy: true,
        steps: orphans,
      });
    }
    return groups;
  }

  if (steps.length === 0) {
    return [{ id: "plan", title: "Plan", order: 0, legacy: true, steps: [] }];
  }

  const weekSteps = steps.filter((step) => validWeek(step.week) !== null);
  if (weekSteps.length === 0) {
    return [{ id: "plan", title: "Plan", order: 0, legacy: true, steps }];
  }

  // Two-week buckets: weeks 1-2 -> "Weeks 1-2", weeks 3-4 -> "Weeks 3-4".
  const buckets = new Map<number, RoadmapStep[]>();
  const unscheduled: RoadmapStep[] = [];
  for (const step of steps) {
    const week = validWeek(step.week);
    if (week === null) {
      unscheduled.push(step);
      continue;
    }
    const bucketStart = Math.floor((Math.max(1, Math.floor(week)) - 1) / 2) * 2 + 1;
    const bucket = buckets.get(bucketStart);
    if (bucket) bucket.push(step);
    else buckets.set(bucketStart, [step]);
  }

  const groups: RoadmapPhaseGroup[] = Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([bucketStart, bucketSteps]) => {
      const weeks = bucketSteps
        .map((step) => validWeek(step.week))
        .filter((week): week is number => week !== null)
        .map((week) => Math.max(1, Math.floor(week)));
      const minWeek = Math.min(...weeks);
      const maxWeek = Math.max(...weeks);
      const title = minWeek === maxWeek ? `Week ${minWeek}` : `Weeks ${minWeek}-${maxWeek}`;
      return {
        id: `weeks-${bucketStart}-${bucketStart + 1}`,
        title,
        order: groupsOrder(bucketStart),
        legacy: true,
        steps: bucketSteps,
      };
    });

  if (unscheduled.length > 0) {
    groups.push({
      id: "unscheduled",
      title: "Unscheduled",
      order: groups.length,
      legacy: true,
      steps: unscheduled,
    });
  }
  // Normalize order to the sorted array.
  return groups.map((group, index) => ({ ...group, order: index }));
}

function groupsOrder(bucketStart: number): number {
  return Math.floor((bucketStart - 1) / 2);
}

/** Stable key for a step: its id when present, else its legacy order. */
export function stepKey(step: Pick<RoadmapStep, "id" | "order">): string {
  return step.id || String(step.order);
}

/**
 * True when a stored goal link points at this step. Accepts either the stable
 * step id or the legacy `String(step.order)` form so old links keep working
 * after reordering.
 */
export function stepMatchesLink(
  step: Pick<RoadmapStep, "id" | "order">,
  stepLink: string | number | null | undefined
): boolean {
  if (stepLink == null) return false;
  const target = String(stepLink);
  if (target === String(step.order)) return true;
  return !!step.id && target === step.id;
}

/** Direct sub-topics of a step, ordered by step order. */
export function stepChildren(steps: RoadmapStep[], parentId: string | null | undefined): RoadmapStep[] {
  if (!parentId) return [];
  return copyOrderedSteps(steps).filter((step) => step.parentId === parentId);
}

/** The effective status of one step, preferring stored progress over step fields. */
export function resolveStepStatus(
  step: RoadmapStep,
  progress?: RoadmapProgress | null
): RoadmapStepStatus {
  if (progress) {
    const byOrder = progress.steps.find((entry) => entry.stepId === String(step.order));
    if (byOrder) return byOrder.status;
    if (step.id) {
      const byId = progress.steps.find((entry) => entry.stepId === step.id);
      if (byId) return byId.status;
    }
  }
  return STEP_STATUSES.includes(step.status as RoadmapStepStatus) ? (step.status as RoadmapStepStatus) : "todo";
}

/** Steps that count toward progress: optional and skipped steps are excluded. */
function countedSteps(
  steps: RoadmapStep[],
  progress?: RoadmapProgress | null
): Array<{ step: RoadmapStep; status: RoadmapStepStatus }> {
  return steps
    .map((step) => ({ step, status: resolveStepStatus(step, progress) }))
    .filter((entry) => !entry.step.optional && entry.status !== "skipped");
}

/** Real progress for a set of steps (a phase, or the whole roadmap). */
export function phaseProgress(
  steps: RoadmapStep[],
  progress?: RoadmapProgress | null
): PhaseProgress {
  const counted = countedSteps(steps, progress);
  const done = counted.filter((entry) => entry.status === "done").length;
  const total = counted.length;
  return {
    done,
    total,
    percent: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

function estHoursFor(step: RoadmapStep): number {
  const hours = step.estHours;
  if (typeof hours === "number" && Number.isFinite(hours) && hours > 0) return hours;
  return DEFAULT_STEP_HOURS;
}

function roundHours(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Remaining estimated hours and weeks at the student's weekly pace.
 * Optional and skipped steps do not count; legacy steps without estHours use
 * DEFAULT_STEP_HOURS so the summary stays meaningful.
 */
export function hoursLeft(
  steps: RoadmapStep[],
  weeklyHours: number,
  progress?: RoadmapProgress | null
): HoursLeftSummary {
  const counted = countedSteps(steps, progress);
  let total = 0;
  let done = 0;
  for (const entry of counted) {
    const hours = estHoursFor(entry.step);
    total += hours;
    if (entry.status === "done") done += hours;
  }
  const remaining = Math.max(0, total - done);
  const pace = Number.isFinite(weeklyHours) && weeklyHours > 0 ? weeklyHours : 0;
  return {
    hours: roundHours(remaining),
    weeks: pace > 0 ? remaining / pace : null,
    totalHours: roundHours(total),
    doneHours: roundHours(done),
  };
}

/**
 * Estimated finish date ("YYYY-MM-DD") at a weekly pace, or null when the
 * plan is finished / has no estimated hours / has no weekly pace.
 */
export function estimateFinish(
  steps: RoadmapStep[],
  weeklyHours: number,
  today: Date = new Date(),
  progress?: RoadmapProgress | null
): string | null {
  const summary = hoursLeft(steps, weeklyHours, progress);
  if (summary.hours <= 0 || summary.weeks === null) return null;
  const days = Math.max(1, Math.ceil(summary.weeks * 7));
  const base = Number.isNaN(today.getTime()) ? new Date() : today;
  return format(addDays(base, days), "yyyy-MM-dd");
}

function defaultStepId(): string {
  let id = "";
  for (let i = 0; i < STEP_ID_LENGTH; i += 1) {
    id += ID_ALPHABET[Math.floor(Math.random() * ID_ALPHABET.length)];
  }
  return id;
}

/** Generates a unique 8-character step id not present in `used`. */
export function newRoadmapStepId(
  used: Iterable<string> = [],
  makeId: () => string = defaultStepId
): string {
  const taken = new Set<string>(used);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = makeId();
    if (candidate && !taken.has(candidate)) return candidate;
  }
  let counter = 0;
  let next = "";
  do {
    counter += 1;
    next = `s${String(counter).padStart(7, "0")}`;
  } while (taken.has(next));
  return next;
}

/** Gives every step a unique 8-character id without mutating the input. */
export function ensureStepIds(
  steps: RoadmapStep[],
  makeId: () => string = defaultStepId
): RoadmapStep[] {
  const used = new Set<string>();
  return (steps ?? []).map((step) => {
    const given = typeof step.id === "string" ? step.id.trim() : "";
    if (given && !used.has(given)) {
      used.add(given);
      return { ...step, id: given };
    }
    let next = "";
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const candidate = makeId();
      if (candidate && !used.has(candidate)) {
        next = candidate;
        break;
      }
    }
    if (!next) {
      let counter = 0;
      do {
        counter += 1;
        next = `s${String(counter).padStart(7, "0")}`;
      } while (used.has(next));
    }
    used.add(next);
    return { ...step, id: next };
  });
}

function parsePhaseInput(raw: unknown, index: number, errors: string[]): RoadmapPhase | null {
  if (!isRecord(raw)) {
    errors.push(`Phase ${index + 1} must be an object.`);
    return null;
  }
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!id) {
    errors.push(`Phase ${index + 1} is missing an id.`);
    return null;
  }
  if (id.length > 64) {
    errors.push(`Phase ${id} id is too long.`);
  }
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) {
    errors.push(`Phase ${id} is missing a title.`);
  } else if (title.length > 160) {
    errors.push(`Phase ${id} title is too long.`);
  }
  const orderValue = raw.order === undefined ? index : clampFiniteNumber(raw.order);
  if (orderValue === null) {
    errors.push(`Phase ${id} has an invalid order.`);
  }
  let summary: string | undefined;
  if (raw.summary !== undefined && raw.summary !== null) {
    if (typeof raw.summary !== "string") {
      errors.push(`Phase ${id} summary must be text.`);
    } else {
      const trimmed = raw.summary.trim();
      if (trimmed.length > 500) errors.push(`Phase ${id} summary is too long.`);
      if (trimmed) summary = trimmed;
    }
  }
  if (!id || !title) return null;
  const phase: RoadmapPhase = {
    id,
    title,
    order: orderValue === null ? index : orderValue,
  };
  if (summary) phase.summary = summary;
  return phase;
}

function normalizeTargetDate(raw: unknown, errors: string[], label: string): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== "string") {
    errors.push(`${label} has an invalid targetDate.`);
    return undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    errors.push(`${label} targetDate must be YYYY-MM-DD.`);
    return undefined;
  }
  return trimmed;
}

function parseStepInput(
  raw: unknown,
  index: number,
  phaseIds: Set<string>,
  errors: string[]
): RoadmapStep | null {
  if (!isRecord(raw)) {
    errors.push(`Step ${index + 1} must be an object.`);
    return null;
  }
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!id) {
    errors.push(`Step ${index + 1} is missing an id.`);
  } else if (id.length > 64) {
    errors.push(`Step ${id} id is too long.`);
  }
  const label = id || `Step ${index + 1}`;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) {
    errors.push(`${label} is missing a title.`);
  } else if (title.length > 300) {
    errors.push(`${label} title is too long.`);
  }
  if (raw.description !== undefined && raw.description !== null && typeof raw.description !== "string") {
    errors.push(`${label} description must be text.`);
  }
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  if (description.length > 5000) {
    errors.push(`${label} description is too long.`);
  }

  const phaseId = typeof raw.phaseId === "string" ? raw.phaseId.trim() : "";
  if (!phaseId) {
    errors.push(`${label} is missing a phaseId.`);
  } else if (!phaseIds.has(phaseId)) {
    errors.push(`${label} references an unknown phase ${phaseId}.`);
  }

  const orderValue = raw.order === undefined ? index : clampFiniteNumber(raw.order);
  if (orderValue === null) errors.push(`${label} has an invalid order.`);

  let kind: RoadmapStepKind = "learn";
  if (raw.kind !== undefined && raw.kind !== null) {
    if (typeof raw.kind === "string" && (ROADMAP_STEP_KINDS as readonly string[]).includes(raw.kind)) {
      kind = raw.kind as RoadmapStepKind;
    } else {
      errors.push(`${label} has an unknown kind.`);
    }
  }

  let estHours: number | undefined;
  if (raw.estHours !== undefined && raw.estHours !== null) {
    const hours = clampFiniteNumber(raw.estHours);
    if (
      hours === null ||
      hours < MIN_ROADMAP_EST_HOURS ||
      hours > MAX_ROADMAP_EST_HOURS
    ) {
      errors.push(
        `${label} estHours must be between ${MIN_ROADMAP_EST_HOURS} and ${MAX_ROADMAP_EST_HOURS}.`
      );
    } else {
      estHours = hours;
    }
  }

  let optional: boolean | undefined;
  if (raw.optional !== undefined && raw.optional !== null) {
    if (typeof raw.optional !== "boolean") {
      errors.push(`${label} optional must be true or false.`);
    } else {
      optional = raw.optional;
    }
  }

  let parentId: string | undefined;
  if (raw.parentId !== undefined && raw.parentId !== null) {
    if (typeof raw.parentId !== "string" || !raw.parentId.trim()) {
      errors.push(`${label} has an invalid parentId.`);
    } else {
      parentId = raw.parentId.trim();
      if (parentId === id) errors.push(`${label} cannot be its own parent.`);
    }
  }

  let week: number | undefined;
  if (raw.week !== undefined && raw.week !== null) {
    const weekValue = validWeek(raw.week);
    if (weekValue === null) {
      errors.push(`${label} has an invalid week.`);
    } else {
      week = Math.floor(weekValue);
    }
  }

  const targetDate = normalizeTargetDate(raw.targetDate, errors, label);
  const details = sanitizeRoadmapStepDetails(raw.details);
  if (details && details.some((bullet) => bullet.length > 500)) {
    errors.push(`${label} has a detail bullet that is too long.`);
  }

  if (!id || !title) return null;
  const step: RoadmapStep = {
    id,
    title,
    description,
    order: orderValue === null ? index : orderValue,
    phaseId,
    kind,
  };
  if (details) step.details = details;
  if (week !== undefined) step.week = week;
  if (estHours !== undefined) step.estHours = estHours;
  if (optional !== undefined) step.optional = optional;
  if (parentId !== undefined) step.parentId = parentId;
  if (targetDate !== undefined) step.targetDate = targetDate;
  return step;
}

/**
 * Validates untrusted (AI) roadmap v2 JSON before it is saved.
 * Caps phases at 6 and steps at 60, enforces enums and hour range, unique ids,
 * parent exists and is not itself a child, and every step belongs to a phase.
 */
export function validateRoadmapV2(input: unknown): RoadmapV2ValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) {
    return { ok: false, phases: [], steps: [], errors: ["Roadmap must be an object."] };
  }
  const rawPhases = input.phases;
  const rawSteps = input.steps;
  if (!Array.isArray(rawPhases)) errors.push("Roadmap phases must be a list.");
  if (!Array.isArray(rawSteps)) errors.push("Roadmap steps must be a list.");
  if (!Array.isArray(rawPhases) || !Array.isArray(rawSteps)) {
    return { ok: false, phases: [], steps: [], errors };
  }
  if (rawPhases.length === 0) errors.push("Roadmap needs at least one phase.");
  if (rawPhases.length > MAX_ROADMAP_PHASES) {
    errors.push(`Roadmap has more than ${MAX_ROADMAP_PHASES} phases.`);
  }
  if (rawSteps.length === 0) errors.push("Roadmap needs at least one step.");
  if (rawSteps.length > MAX_ROADMAP_STEPS) {
    errors.push(`Roadmap has more than ${MAX_ROADMAP_STEPS} steps.`);
  }

  const parsedPhases = rawPhases.map((raw, index) => parsePhaseInput(raw, index, errors));
  const phaseIds = new Set<string>();
  for (const phase of parsedPhases) {
    if (!phase) continue;
    if (phaseIds.has(phase.id)) errors.push(`Duplicate phase id ${phase.id}.`);
    phaseIds.add(phase.id);
  }

  const parsedSteps = rawSteps.map((raw, index) => parseStepInput(raw, index, phaseIds, errors));
  const stepIds = new Set<string>();
  for (const step of parsedSteps) {
    if (!step || !step.id) continue;
    if (stepIds.has(step.id)) errors.push(`Duplicate step id ${step.id}.`);
    stepIds.add(step.id);
  }

  const byId = new Map<string, RoadmapStep>();
  for (const step of parsedSteps) {
    if (step?.id) byId.set(step.id, step);
  }
  for (const step of parsedSteps) {
    if (!step?.parentId || !step.id) continue;
    if (step.parentId === step.id) continue; // already reported
    const parent = byId.get(step.parentId);
    if (!parent) {
      errors.push(`${step.id} references an unknown parent ${step.parentId}.`);
    } else if (parent.parentId) {
      errors.push(`${step.id} is nested more than one level (${parent.id} already has a parent).`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, phases: [], steps: [], errors };
  }

  const phases = parsedPhases
    .filter((phase): phase is RoadmapPhase => phase !== null)
    .map((phase, index) => ({ phase, index }))
    .sort((a, b) => a.phase.order - b.phase.order || a.index - b.index)
    .map((entry, index) => ({ ...entry.phase, order: index }));

  const steps = parsedSteps
    .filter((step): step is RoadmapStep => step !== null)
    .map((step, index) => ({ step, index }))
    .sort((a, b) => a.step.order - b.step.order || a.index - b.index)
    .map((entry, index) => ({ ...entry.step, order: index }));

  return { ok: true, phases, steps, errors: [] };
}

/**
 * Merges a regenerated plan with the old one so the student keeps work:
 * - matches new steps to old ones by id first, then by case-insensitive title;
 * - matched steps keep status/doneAt/targetDate and their old id (so goal links
 *   using the id keep working when only the title matched);
 * - unmatched old steps are returned in `removed` (never silently deleted by
 *   this function — the caller decides keep/drop).
 */
export function mergeRegenerated(
  oldPlan: Pick<LearningRoadmap, "steps">,
  nextPlan: Pick<LearningRoadmap, "steps">
): MergeRegeneratedResult {
  const oldSteps = copyOrderedSteps(oldPlan.steps);
  const nextSteps = copyOrderedSteps(nextPlan.steps);
  const matchedOld = new Set<number>();
  const oldById = new Map<string, number>();
  const oldByTitle = new Map<string, number[]>();
  oldSteps.forEach((step, index) => {
    if (step.id) oldById.set(step.id, index);
    const key = normalizeTitleKey(step.title);
    if (!key) return;
    const list = oldByTitle.get(key);
    if (list) list.push(index);
    else oldByTitle.set(key, [index]);
  });

  const matches: Array<number | null> = nextSteps.map(() => null);
  // Pass 1: same step id.
  nextSteps.forEach((step, index) => {
    if (!step.id) return;
    const oldIndex = oldById.get(step.id);
    if (oldIndex === undefined || matchedOld.has(oldIndex)) return;
    matches[index] = oldIndex;
    matchedOld.add(oldIndex);
  });
  // Pass 2: same normalized title.
  nextSteps.forEach((step, index) => {
    if (matches[index] !== null) return;
    const candidates = oldByTitle.get(normalizeTitleKey(step.title)) ?? [];
    const oldIndex = candidates.find((candidate) => !matchedOld.has(candidate));
    if (oldIndex === undefined) return;
    matches[index] = oldIndex;
    matchedOld.add(oldIndex);
  });

  // If a title match replaced the new step's id with the old id, remap any
  // parentId references pointing at the new id.
  const idRemap = new Map<string, string>();
  nextSteps.forEach((step, index) => {
    const oldIndex = matches[index];
    if (oldIndex === null) return;
    const oldStep = oldSteps[oldIndex];
    if (step.id && oldStep.id && step.id !== oldStep.id) idRemap.set(step.id, oldStep.id);
  });

  const steps = nextSteps.map((step, index) => {
    const oldIndex = matches[index];
    if (oldIndex === null) {
      const unchanged: RoadmapStep = { ...step };
      if (unchanged.parentId) {
        const remapped = idRemap.get(unchanged.parentId);
        if (remapped) unchanged.parentId = remapped;
      }
      return unchanged;
    }
    const oldStep = oldSteps[oldIndex];
    const merged: RoadmapStep = { ...step };
    if (oldStep.id) merged.id = oldStep.id;
    if (oldStep.status !== undefined) merged.status = oldStep.status;
    if (oldStep.doneAt !== undefined) merged.doneAt = oldStep.doneAt;
    if (oldStep.targetDate !== undefined) merged.targetDate = oldStep.targetDate;
    if (merged.parentId) {
      const remapped = idRemap.get(merged.parentId);
      if (remapped) merged.parentId = remapped;
    }
    return merged;
  });

  const removed = oldSteps.filter((_, index) => !matchedOld.has(index));
  return { steps, removed };
}

export interface MigrateRoadmapResult {
  phases: RoadmapPhase[];
  steps: RoadmapStep[];
}

function normalizePhaseKey(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Upgrades a legacy flat roadmap (or a partially v2 plan) to the v2 shape
 * without touching stored data until the caller writes the result:
 * - missing step ids get unique 8-character ids (existing ids are kept);
 * - missing/invalid phases become a single "Plan" phase;
 * - every step gets a valid `phaseId` and `kind`;
 * - invalid parent links (unknown/self/nested > 1 level) are dropped and
 *   children inherit their parent's phase.
 */
export function migrateRoadmapToV2(
  roadmap: Pick<LearningRoadmap, "phases" | "steps">,
  makeId?: () => string
): MigrateRoadmapResult {
  const seenPhaseIds = new Set<string>();
  const inputPhases = (roadmap.phases ?? [])
    .map((phase, index) => ({ phase, index }))
    .filter(
      (entry) =>
        !!entry.phase &&
        typeof entry.phase.id === "string" &&
        entry.phase.id.trim() !== "" &&
        typeof entry.phase.title === "string" &&
        entry.phase.title.trim() !== ""
    )
    .sort((a, b) => (a.phase.order ?? 0) - (b.phase.order ?? 0) || a.index - b.index)
    .filter((entry) => {
      const id = entry.phase.id.trim();
      if (seenPhaseIds.has(id)) return false;
      seenPhaseIds.add(id);
      return true;
    })
    .slice(0, MAX_ROADMAP_PHASES)
    .map((entry, index) => ({
      ...entry.phase,
      id: entry.phase.id.trim(),
      title: entry.phase.title.trim(),
      order: index,
    }));

  const phases: RoadmapPhase[] =
    inputPhases.length > 0 ? inputPhases : [{ id: "plan", title: "Plan", order: 0 }];
  const phaseIds = new Set(phases.map((phase) => phase.id));
  const fallbackPhaseId = phases[0].id;

  const initial = ensureStepIds(roadmap.steps ?? [], makeId).map((step) => ({
    ...step,
    phaseId: step.phaseId && phaseIds.has(step.phaseId) ? step.phaseId : fallbackPhaseId,
    kind:
      step.kind && (ROADMAP_STEP_KINDS as readonly string[]).includes(step.kind)
        ? step.kind
        : ("learn" as RoadmapStepKind),
  }));

  const byId = new Map<string, RoadmapStep>();
  for (const step of initial) if (step.id) byId.set(step.id, step);

  const steps = initial.map((step) => {
    if (!step.parentId) return step;
    const parent = byId.get(step.parentId);
    if (!parent || step.parentId === step.id || parent.parentId) {
      const next = { ...step };
      delete next.parentId;
      return next;
    }
    return step.phaseId === parent.phaseId ? step : { ...step, phaseId: parent.phaseId };
  });

  return { phases, steps };
}

export interface FocusSubtopicsResult {
  phases: RoadmapPhase[];
  steps: RoadmapStep[];
}

const MAX_FOCUS_SUBTOPICS = 12;

function splitWords(text: string): string[] {
  return normalizeTitleKey(text)
    .replace(/[^a-z0-9\s+#.-]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

/**
 * Turns interest sub-topics the student picked into sub-topic steps:
 * attaches them under a matching parent step when one exists, otherwise adds
 * a "Your focus" phase. Sub-topics already covered by a step title/description
 * are skipped; ids are ensured and total steps stay within the model cap.
 */
export function applyFocusSubtopics(
  phases: RoadmapPhase[],
  steps: RoadmapStep[],
  subtopics: string[],
  makeId?: () => string
): FocusSubtopicsResult {
  let nextPhases = phases.map((phase) => ({ ...phase }));
  const phaseIds = new Set(nextPhases.map((phase) => phase.id));
  let nextSteps = ensureStepIds(steps, makeId);
  const seen = new Set<string>();

  for (const raw of subtopics ?? []) {
    const title = String(raw ?? "").trim();
    if (!title) continue;
    const norm = normalizeTitleKey(title);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    if (nextSteps.length >= MAX_ROADMAP_STEPS) break;

    const covered = nextSteps.some((step) => {
      if (normalizeTitleKey(step.title) === norm) return true;
      const hay = normalizeTitleKey(
        [step.title, step.description, ...(step.details ?? [])].join(" ")
      );
      return hay.includes(norm);
    });
    if (covered) continue;

    const words = splitWords(title);
    const topLevel = nextSteps.filter((step) => !step.parentId);
    let parent = topLevel.find((step) => {
      const hay = normalizeTitleKey(
        [step.title, step.description, ...(step.details ?? [])].join(" ")
      );
      if (hay.includes(norm)) return true;
      if (words.length === 0) return false;
      const hayWords = new Set(splitWords(hay));
      return words.every((word) => hayWords.has(word));
    });
    if (!parent) {
      parent = topLevel.find((step) => {
        const stepWords = new Set(splitWords(step.title));
        return words.some((word) => word.length > 1 && stepWords.has(word));
      });
    }

    let phaseId: string;
    let parentId: string | undefined;
    if (parent) {
      phaseId = parent.phaseId && phaseIds.has(parent.phaseId) ? parent.phaseId : nextPhases[0]?.id ?? "plan";
      parentId = parent.id;
    } else {
      let focusPhase = nextPhases.find(
        (phase) => normalizePhaseKey(phase.title) === "your focus" || phase.id === "your-focus"
      );
      if (!focusPhase && nextPhases.length < MAX_ROADMAP_PHASES) {
        focusPhase = { id: "your-focus", title: "Your focus", order: nextPhases.length };
        nextPhases = [...nextPhases, focusPhase];
        phaseIds.add(focusPhase.id);
      }
      phaseId = focusPhase?.id ?? nextPhases[nextPhases.length - 1]?.id ?? "plan";
    }

    const added: RoadmapStep = {
      title,
      description: "",
      order: nextSteps.length,
      phaseId,
      kind: "learn",
    };
    if (parentId) added.parentId = parentId;
    nextSteps = ensureStepIds([...nextSteps, added], makeId);
    if (seen.size >= MAX_FOCUS_SUBTOPICS) break;
  }

  return { phases: nextPhases, steps: nextSteps };
}
