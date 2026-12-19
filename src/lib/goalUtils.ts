import { differenceInCalendarDays, format, parseISO } from "date-fns";
import type { Goal, GoalChecklistItem } from "@/types";

export type DueStatus = "none" | "overdue" | "today" | "soon" | "upcoming";

export interface DueInfo {
  status: DueStatus;
  label: string;
}

/**
 * Turns a goal's plain "YYYY-MM-DD" targetDate into a human label and a
 * status used to color it (red once overdue, amber within a few days).
 * Completed goals never read as "overdue" — the deadline no longer matters
 * once the goal is done.
 */
export function describeDueDate(
  targetDate: string | null | undefined,
  completed: boolean,
  now: Date = new Date()
): DueInfo {
  if (!targetDate) return { status: "none", label: "" };
  const due = parseISO(targetDate);
  if (Number.isNaN(due.getTime())) return { status: "none", label: "" };

  if (completed) return { status: "none", label: `Was due ${format(due, "MMM d")}` };

  const days = differenceInCalendarDays(due, now);
  if (days < 0) {
    const overdueBy = Math.abs(days);
    return { status: "overdue", label: `Overdue by ${overdueBy} day${overdueBy === 1 ? "" : "s"}` };
  }
  if (days === 0) return { status: "today", label: "Due today" };
  if (days <= 3) return { status: "soon", label: `Due in ${days} day${days === 1 ? "" : "s"}` };
  return { status: "upcoming", label: `Due ${format(due, "MMM d")}` };
}

export function isGoalOverdue(
  goal: { targetDate?: string | null; completed: boolean },
  now: Date = new Date()
): boolean {
  if (goal.completed || !goal.targetDate) return false;
  return describeDueDate(goal.targetDate, false, now).status === "overdue";
}

export const MAX_GOAL_CHECKLIST_ITEMS = 20;
export const MAX_GOAL_CHECKLIST_TEXT_LENGTH = 200;

/** Cleans untrusted checklist input: max 20 items, text <= 200, unique ids. */
export function sanitizeGoalChecklist(input: unknown): GoalChecklistItem[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const result: GoalChecklistItem[] = [];
  for (let index = 0; index < input.length && result.length < MAX_GOAL_CHECKLIST_ITEMS; index += 1) {
    const raw = input[index];
    if (!raw || typeof raw !== "object") continue;
    const record = raw as Record<string, unknown>;
    if (typeof record.text !== "string") continue;
    const text = record.text.trim().slice(0, MAX_GOAL_CHECKLIST_TEXT_LENGTH);
    if (!text) continue;
    let id = typeof record.id === "string" ? record.id.trim().slice(0, 64) : "";
    if (!id || seen.has(id)) id = `check-${index + 1}`;
    while (seen.has(id)) id = `${id}-x`;
    seen.add(id);
    result.push({ id, text, done: record.done === true });
  }
  return result;
}

export function newGoalChecklistItem(text: string): GoalChecklistItem {
  const clean = text.trim().slice(0, MAX_GOAL_CHECKLIST_TEXT_LENGTH);
  return {
    id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    text: clean,
    done: false,
  };
}

/** True when a non-completed goal is due today (calendar day). */
export function isGoalDueToday(
  goal: { targetDate?: string | null; completed: boolean },
  now: Date = new Date()
): boolean {
  if (goal.completed || !goal.targetDate) return false;
  const due = parseISO(goal.targetDate);
  if (Number.isNaN(due.getTime())) return false;
  return differenceInCalendarDays(due, now) === 0;
}

/** True when a non-completed goal is due within the next 7 calendar days (inclusive). */
export function isGoalDueThisWeek(
  goal: { targetDate?: string | null; completed: boolean },
  now: Date = new Date()
): boolean {
  if (goal.completed || !goal.targetDate) return false;
  const due = parseISO(goal.targetDate);
  if (Number.isNaN(due.getTime())) return false;
  const days = differenceInCalendarDays(due, now);
  return days >= 0 && days <= 7;
}

export interface LinkedPlaylistRef {
  id: string;
  title: string;
}

export interface LinkedVideoRef {
  id: string;
  playlistId: string;
  playlistTitle: string;
  title: string;
}

/**
 * A goal can now link multiple playlists (linkedPlaylists), but goals
 * created before that existed only ever had a single linkedPlaylistId/
 * linkedPlaylistTitle pair. Reading through this instead of the raw field
 * means every other piece of code — progress calculation, the goal card,
 * the edit dialog — only has to understand one shape.
 */
export function getGoalLinkedPlaylists(
  goal: Pick<Goal, "linkedPlaylists" | "linkedPlaylistId" | "linkedPlaylistTitle">
): LinkedPlaylistRef[] {
  if (goal.linkedPlaylists && goal.linkedPlaylists.length > 0) return goal.linkedPlaylists;
  if (goal.linkedPlaylistId) return [{ id: goal.linkedPlaylistId, title: goal.linkedPlaylistTitle || "Untitled playlist" }];
  return [];
}

export function getGoalLinkedVideos(goal: Pick<Goal, "linkedVideos">): LinkedVideoRef[] {
  return goal.linkedVideos || [];
}

/**
 * Aggregate watched/total progress across every playlist and individual
 * video linked to a goal. `allVideos` should be every personal video the
 * user owns (across all playlists) — each video appears in it exactly
 * once, so filtering it by "belongs to a linked playlist OR was linked
 * individually" naturally avoids double-counting a video that's both
 * (no separate de-dup step needed, since a single video object can only
 * ever match the filter once regardless of how many of its criteria are true).
 */
export function calculateGoalProgress(
  goal: Pick<Goal, "linkedPlaylists" | "linkedPlaylistId" | "linkedPlaylistTitle" | "linkedVideos">,
  allVideos: Array<{ id: string; playlistId?: string | null; status?: string | null }> 
): { watched: number; total: number } {
  const playlistIds = new Set(getGoalLinkedPlaylists(goal).map((p) => p.id));
  const videoIds = new Set(getGoalLinkedVideos(goal).map((v) => v.id));
  if (playlistIds.size === 0 && videoIds.size === 0) return { watched: 0, total: 0 };

  const matched = allVideos.filter((v) => !!v.playlistId && (playlistIds.has(v.playlistId) || videoIds.has(v.id)) || videoIds.has(v.id));
  return { watched: matched.filter((v) => (v.status ?? "not_started") === "completed").length, total: matched.length };
}

export interface GoalProgressSummary {
  /** Linked video/playlist progress only. */
  videosWatched: number;
  videosTotal: number;
  /** Checklist progress only. */
  checklistDone: number;
  checklistTotal: number;
  /** Combined progress used by the goal card and the 100% completion hint. */
  watched: number;
  total: number;
  percent: number;
}

/** Combined progress = linked videos + checklist items. */
export function goalProgress(
  goal: Pick<Goal, "linkedPlaylists" | "linkedPlaylistId" | "linkedPlaylistTitle" | "linkedVideos" | "checklist">,
  allVideos: Array<{ id: string; playlistId?: string | null; status?: string | null }>
): GoalProgressSummary {
  const videos = calculateGoalProgress(goal, allVideos);
  const checklist = Array.isArray(goal.checklist) ? goal.checklist : [];
  const checklistDone = checklist.filter((item) => item.done).length;
  const watched = videos.watched + checklistDone;
  const total = videos.total + checklist.length;
  return {
    videosWatched: videos.watched,
    videosTotal: videos.total,
    checklistDone,
    checklistTotal: checklist.length,
    watched,
    total,
    percent: total > 0 ? Math.round((watched / total) * 100) : 0,
  };
}

export interface DailyPaceSummary {
  videosRemaining: number;
  daysRemaining: number;
  videosPerDayNeeded: number;
  status: "ahead" | "on-track" | "behind" | "overdue";
}

export function computeDailyPace(
  goal: Pick<Goal, "targetDate" | "completed" | "linkedPlaylists" | "linkedPlaylistId" | "linkedPlaylistTitle" | "linkedVideos">,
  allVideos: Array<{ id: string; playlistId?: string | null; status?: string | null }> ,
  now: Date = new Date()
): DailyPaceSummary {
  const hasExplicitLinks = !!(
    (goal.linkedPlaylists && goal.linkedPlaylists.length > 0) ||
    (goal.linkedVideos && goal.linkedVideos.length > 0) ||
    goal.linkedPlaylistId
  );

  const progress = hasExplicitLinks ? calculateGoalProgress(goal, allVideos) : {
    watched: allVideos.filter((video) => (video.status ?? "not_started") === "completed").length,
    total: allVideos.length,
  };
  const remaining = Math.max(0, progress.total - progress.watched);

  if (goal.completed) {
    return { videosRemaining: 0, daysRemaining: 0, videosPerDayNeeded: 0, status: "ahead" };
  }

  if (!goal.targetDate) {
    return {
      videosRemaining: remaining,
      daysRemaining: 0,
      videosPerDayNeeded: 0,
      status: remaining === 0 ? "ahead" : "on-track",
    };
  }

  const due = parseISO(goal.targetDate);
  if (Number.isNaN(due.getTime())) {
    return {
      videosRemaining: remaining,
      daysRemaining: 0,
      videosPerDayNeeded: 0,
      status: remaining === 0 ? "ahead" : "on-track",
    };
  }

  if (remaining === 0) {
    return { videosRemaining: 0, daysRemaining: Math.max(0, differenceInCalendarDays(due, now)), videosPerDayNeeded: 0, status: "ahead" };
  }

  if (due.getTime() < now.getTime()) {
    return { videosRemaining: remaining, daysRemaining: 0, videosPerDayNeeded: remaining, status: "overdue" };
  }

  const daysRemaining = Math.max(1, differenceInCalendarDays(due, now));
  const pace = remaining / daysRemaining;
  const videosPerDayNeeded = Math.ceil(pace);
  const status: DailyPaceSummary["status"] = pace < 0.5 ? "ahead" : pace <= 1 ? "on-track" : "behind";

  return {
    videosRemaining: remaining,
    daysRemaining,
    videosPerDayNeeded,
    status,
  };
}
