/**
 * Pure helpers for the Roadmap Timeline view (v13.1 IR12).
 *
 * Weeks are anchored to the current calendar week: the earliest unfinished
 * scheduled step's week number is treated as "this week", so calendar date
 * ranges stay meaningful even for legacy plans that only store week numbers.
 */

import { addDays, format, parseISO, startOfDay, startOfWeek } from "date-fns";
import { stepKey } from "@/lib/roadmapModel";
import type { Goal, RoadmapStep, RoadmapStepStatus } from "@/types";

export const MAX_TIMELINE_WEEK = 60;

export interface TimelineWeekColumn {
  week: number;
  label: string;
  dateRange: string;
  isCurrent: boolean;
  startIso: string;
  endIso: string;
}

export function normalizeWeekNumber(value: unknown): number | null {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 1) return null;
  return Math.min(MAX_TIMELINE_WEEK, Math.floor(number));
}

/**
 * The week highlighted as "this week": the earliest unfinished step's week if
 * any, otherwise the last scheduled week, otherwise week 1.
 */
export function currentTimelineWeek(
  steps: RoadmapStep[],
  statusOf: (step: RoadmapStep) => RoadmapStepStatus
): number {
  const scheduled = (steps ?? [])
    .map((step) => normalizeWeekNumber(step.week))
    .filter((week): week is number => week !== null);
  const unfinished = (steps ?? [])
    .filter((step) => {
      const status = statusOf(step);
      return status !== "done" && status !== "skipped";
    })
    .map((step) => normalizeWeekNumber(step.week))
    .filter((week): week is number => week !== null);
  if (unfinished.length > 0) return Math.min(...unfinished);
  if (scheduled.length > 0) return Math.max(...scheduled);
  return 1;
}

export function weekStartDate(week: number, baseWeek: number, today: Date): Date {
  const monday = startOfWeek(today, { weekStartsOn: 1 });
  return addDays(monday, (week - baseWeek) * 7);
}

export function formatWeekDateRange(week: number, baseWeek: number, today: Date): string {
  const start = weekStartDate(week, baseWeek, today);
  const end = addDays(start, 6);
  const startMonth = format(start, "MMM");
  const endMonth = format(end, "MMM");
  return startMonth === endMonth
    ? `${startMonth} ${format(start, "d")}–${format(end, "d")}`
    : `${startMonth} ${format(start, "d")} – ${endMonth} ${format(end, "d")}`;
}

function dateFromStepOrGoal(
  step: Pick<RoadmapStep, "targetDate">,
  goal: Pick<Goal, "targetDate"> | null | undefined
): Date | null {
  const text = (step.targetDate || goal?.targetDate || "").trim();
  if (!text) return null;
  const parsed = parseISO(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * The week column a step appears in: explicit `week` wins, otherwise the
 * linked goal date (or step targetDate) maps relative to this calendar week.
 * Returns null for unscheduled steps.
 */
export function weekForStep(
  step: Pick<RoadmapStep, "week" | "targetDate">,
  goal: Pick<Goal, "targetDate"> | null | undefined,
  baseWeek: number,
  today: Date
): number | null {
  const explicit = normalizeWeekNumber(step.week);
  if (explicit !== null) return explicit;
  const due = dateFromStepOrGoal(step, goal);
  if (!due) return null;
  const monday = startOfWeek(today, { weekStartsOn: 1 });
  const offset = Math.floor(
    (startOfDay(due).getTime() - monday.getTime()) / (7 * 24 * 60 * 60 * 1000)
  );
  return normalizeWeekNumber(Math.max(1, baseWeek + offset));
}

/** All columns from week 1 to the furthest scheduled week (at least next week). */
export function buildTimelineWeeks(
  stepWeeks: Array<number | null>,
  baseWeek: number,
  today: Date
): TimelineWeekColumn[] {
  const scheduled = stepWeeks.filter((week): week is number => typeof week === "number" && week >= 1);
  const maxWeek = Math.min(
    MAX_TIMELINE_WEEK,
    Math.max(baseWeek + 1, ...scheduled, baseWeek)
  );
  const columns: TimelineWeekColumn[] = [];
  for (let week = 1; week <= maxWeek; week += 1) {
    const start = weekStartDate(week, baseWeek, today);
    const end = addDays(start, 6);
    columns.push({
      week,
      label: `Week ${week}`,
      dateRange: formatWeekDateRange(week, baseWeek, today),
      isCurrent: week === baseWeek,
      startIso: format(start, "yyyy-MM-dd"),
      endIso: format(end, "yyyy-MM-dd"),
    });
  }
  return columns;
}

/** End-of-week ISO date used when offering to move a linked goal to a week. */
export function goalDateForWeek(week: number, baseWeek: number, today: Date): string {
  const start = weekStartDate(week, baseWeek, today);
  return format(addDays(start, 6), "yyyy-MM-dd");
}

/** Returns a new steps array with the step's `week` set (or removed for null). */
export function moveStepToWeek(
  steps: RoadmapStep[],
  targetKey: string,
  week: number | null
): RoadmapStep[] {
  const normalized = week === null ? null : normalizeWeekNumber(week);
  if (week !== null && normalized === null) return steps;
  let changed = false;
  const next = (steps ?? []).map((step) => {
    if (stepKey(step) !== targetKey) return step;
    changed = true;
    if (normalized === null) {
      if (!("week" in step)) return step;
      const { week: _omitted, ...rest } = step;
      return rest;
    }
    return { ...step, week: normalized };
  });
  return changed ? next : steps;
}
