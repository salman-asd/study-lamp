import { addDays, format } from "date-fns";
import { isBengaliText } from "@/lib/bengali";
import type { RoadmapStep } from "@/types";

/** Normalizes a step's optional `details` bullet list: accepts an array of
 *  strings (or a single string, which we split into one bullet), trims each
 *  entry and drops blanks. Returns `undefined` (never `[]` or `undefined`
 *  items) so the field is simply absent when a step has no bullets — the
 *  Admin SDK throws on `undefined`/empty values, same reason as `week`. */
export function sanitizeRoadmapStepDetails(input: unknown): string[] | undefined {
  if (input == null) return undefined;
  const raw = Array.isArray(input) ? input : [input];
  const details = raw
    .map((item) => String(item ?? "").trim())
    .filter((item) => item.length > 0);
  return details.length > 0 ? details : undefined;
}

export function sanitizeRoadmapSteps(input: Array<Partial<RoadmapStep> | null | undefined>): RoadmapStep[] {
  const cleaned = (input ?? [])
    .filter((step): step is Partial<RoadmapStep> => !!step)
    .map((step) => {
      const hasWeek = Number.isFinite(step.week as number);
      const details = sanitizeRoadmapStepDetails(step.details);
      const base = {
        title: String(step.title ?? "").trim(),
        description: String(step.description ?? "").trim(),
        order: Number.isFinite(step.order) ? Number(step.order) : 0,
      };
      const extras: Partial<RoadmapStep> = {};
      const id = typeof step.id === "string" ? step.id.trim() : "";
      if (id) extras.id = id;
      const phaseId = typeof step.phaseId === "string" ? step.phaseId.trim() : "";
      if (phaseId) extras.phaseId = phaseId;
      if (
        step.kind === "learn" ||
        step.kind === "practice" ||
        step.kind === "project" ||
        step.kind === "checkpoint"
      ) {
        extras.kind = step.kind;
      }
      if (typeof step.estHours === "number" && Number.isFinite(step.estHours)) {
        extras.estHours = Math.min(80, Math.max(0.5, step.estHours));
      }
      if (step.optional === true) extras.optional = true;
      const parentId = typeof step.parentId === "string" ? step.parentId.trim() : "";
      if (parentId) extras.parentId = parentId;
      if (typeof step.targetDate === "string" && step.targetDate.trim()) {
        extras.targetDate = step.targetDate.trim();
      } else if (step.targetDate === null) {
        extras.targetDate = null;
      }
      // Only attach `week` when it's a real number. Writing `week:
      // undefined` compiles fine with the client SDK (it silently drops
      // undefined fields) but the Admin SDK throws — "Cannot use
      // 'undefined' as a Firestore value" — since adoptRoadmapTemplateAdmin
      // and the generate route both write with the Admin SDK.
      const withExtras = { ...base, ...extras };
      const withWeek = hasWeek ? { ...withExtras, week: Number(step.week) } : withExtras;
      return details ? { ...withWeek, details } : withWeek;
    })
    .filter((step) => !!step.title && step.title.length > 0)
    .sort((a, b) => {
      const orderDelta = (a.order ?? 0) - (b.order ?? 0);
      if (orderDelta !== 0) return orderDelta;
      return a.title.localeCompare(b.title);
    })
    .map((step, index) => ({
      ...step,
      order: typeof step.order === "number" && Number.isFinite(step.order) ? step.order : index,
      description: step.description || "",
    }));

  return cleaned;
}

/**
 * Re-numbers a step list's `order` field to match its current array
 * position, without re-sorting it. Used by the roadmap editor after a
 * manual add/remove/drag-reorder, where the array order the user just
 * produced IS the intended order.
 */
export function renumberSteps(steps: RoadmapStep[]): RoadmapStep[] {
  return steps.map((step, index) => {
    const details = sanitizeRoadmapStepDetails(step.details);
    const base = {
      title: step.title,
      description: step.description || "",
      order: index,
    };
    const extras: Partial<RoadmapStep> = {};
    if (step.id) extras.id = step.id;
    if (step.phaseId) extras.phaseId = step.phaseId;
    if (step.kind) extras.kind = step.kind;
    if (typeof step.estHours === "number" && Number.isFinite(step.estHours)) extras.estHours = step.estHours;
    if (step.optional === true) extras.optional = true;
    if (step.parentId) extras.parentId = step.parentId;
    if (typeof step.targetDate === "string" && step.targetDate.trim()) {
      extras.targetDate = step.targetDate.trim();
    } else if (step.targetDate === null) {
      extras.targetDate = null;
    }
    // Same rule as sanitizeRoadmapSteps: never emit `week: undefined` (or an
    // empty/undefined `details` array) — the Admin SDK rejects them.
    const withExtras = { ...base, ...extras };
    const withWeek = Number.isFinite(step.week as number) ? { ...withExtras, week: Number(step.week) } : withExtras;
    return details ? { ...withWeek, details } : withWeek;
  });
}

/** Builds a short YouTube search query. Bengali searches use only one concise
 *  topic phrase to avoid narrowing results with multiple generated fields. */
export function buildPlaylistSearchQuery(stepTitle: string, categoryName: string, stepDescription = ""): string {
  const step = (stepTitle || "").trim();
  const category = (categoryName || "").trim();
  const description = (stepDescription || "").trim();
  const bengaliTopics = [step, description, category].filter(isBengaliText);
  if (bengaliTopics.length > 0) {
    const topic = bengaliTopics.sort((a, b) => b.split(/\s+/).length - a.split(/\s+/).length)[0];
    return topic.split(/\s+/).slice(0, 5).join(" ");
  }

  // The endpoint already searches playlists, so adding the English word
  // "playlist" is redundant and can suppress results for Bengali topics.
  return [step, category].filter(Boolean).join(" ");
}

export interface GoalDraft {
  title: string;
  notes: string;
  daysFromNow: number;
}

/** Turns an AI-suggested goal draft's relative offset into an absolute
 *  "YYYY-MM-DD" target date the Goals page already knows how to render
 *  (see goalUtils.describeDueDate). Clamped to a sane 1-365 day window so a
 *  malformed AI response can't produce a target date in the past or
 *  decades away. */
export function goalDraftTargetDate(daysFromNow: number, now: Date = new Date()): string {
  const clamped = Math.min(365, Math.max(1, Math.round(Number.isFinite(daysFromNow) ? daysFromNow : 14)));
  return format(addDays(now, clamped), "yyyy-MM-dd");
}

/** Best-effort parse of a roadmap a user pastes in — from another AI tool,
 *  or written by hand. Accepts a JSON array of {title, description, week?}
 *  or a plain numbered/markdown list, one step per line. */
export function parseImportedRoadmapText(text: string): RoadmapStep[] {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return [];

  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return renumberSteps(
        parsed
          .map((item: any, index: number) => ({
            title: String(item?.title ?? "").trim(),
            description: String(item?.description ?? "").trim(),
            details: sanitizeRoadmapStepDetails(item?.details),
            order: index,
            week: Number.isFinite(item?.week) ? Number(item.week) : undefined,
          }))
          .filter((s) => !!s.title)
      );
    }
  } catch {
    // not JSON — fall through to line parsing
  }

  const lines = trimmed.split("\n").map((l) => l.trim()).filter(Boolean);
  const steps: RoadmapStep[] = [];
  for (const line of lines) {
    const weekMatch = line.match(/week\s*(\d+)/i);
    const stripped = line.replace(/^\s*(\d+[.)]|[-*]|week\s*\d+[:.]?)\s*/i, "").trim();
    const [titlePart, ...rest] = stripped.split(/\s[—-]\s|:\s/);
    const title = (titlePart || stripped).trim();
    if (!title) continue;
    steps.push({ title, description: rest.join(" - ").trim(), order: steps.length, week: weekMatch ? Number(weekMatch[1]) : undefined });
  }
  return renumberSteps(steps);
}