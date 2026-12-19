import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_TIMELINE_WEEK,
  buildTimelineWeeks,
  currentTimelineWeek,
  formatWeekDateRange,
  goalDateForWeek,
  moveStepToWeek,
  normalizeWeekNumber,
  weekForStep,
} from "./roadmapTimeline";
import type { RoadmapStep, RoadmapStepStatus } from "@/types";

const TODAY = new Date(2026, 11, 16, 12); // Wednesday, 2026-12-16 (Mon 2026-12-14)

function step(overrides: Partial<RoadmapStep> & { order: number; title: string }): RoadmapStep {
  return { id: `s${overrides.order}`, description: "", ...overrides };
}

const statusTodo = (_step: RoadmapStep): RoadmapStepStatus => "todo";

describe("roadmapTimeline: weeks", () => {
  it("normalizes week numbers with a hard cap", () => {
    assert.equal(normalizeWeekNumber(3.9), 3);
    assert.equal(normalizeWeekNumber("2"), 2);
    assert.equal(normalizeWeekNumber(0), null);
    assert.equal(normalizeWeekNumber(-1), null);
    assert.equal(normalizeWeekNumber(Number.NaN), null);
    assert.equal(normalizeWeekNumber(9999), MAX_TIMELINE_WEEK);
  });

  it("highlights the earliest unfinished scheduled week", () => {
    const steps = [
      step({ order: 0, title: "Done week 1", week: 1 }),
      step({ order: 1, title: "Active week 2", week: 2 }),
      step({ order: 2, title: "Future week 4", week: 4 }),
    ];
    const statusOf = (item: RoadmapStep): RoadmapStepStatus => (item.order === 0 ? "done" : "todo");
    assert.equal(currentTimelineWeek(steps, statusOf), 2);
    assert.equal(currentTimelineWeek(steps, statusTodo), 1);
    assert.equal(
      currentTimelineWeek(
        [step({ order: 0, title: "Done", week: 1 }), step({ order: 1, title: "Done 3", week: 3 })],
        () => "done"
      ),
      3
    );
    assert.equal(currentTimelineWeek([step({ order: 0, title: "No week" })], statusTodo), 1);
  });

  it("formats week date ranges relative to the anchor week", () => {
    assert.equal(formatWeekDateRange(2, 2, TODAY), "Dec 14–20");
    assert.equal(formatWeekDateRange(3, 2, TODAY), "Dec 21–27");
    assert.equal(formatWeekDateRange(1, 2, TODAY), "Dec 7–13");
    assert.equal(goalDateForWeek(3, 2, TODAY), "2026-12-27");
    assert.equal(goalDateForWeek(2, 2, TODAY), "2026-12-20");
  });

  it("maps explicit weeks first, then goal/step target dates", () => {
    assert.equal(weekForStep({ week: 4 }, null, 2, TODAY), 4);
    assert.equal(weekForStep({}, { targetDate: "2026-12-16" }, 2, TODAY), 2);
    assert.equal(weekForStep({}, { targetDate: "2026-12-28" }, 2, TODAY), 4);
    assert.equal(weekForStep({ targetDate: "2026-12-01" }, null, 2, TODAY), 1);
    assert.equal(weekForStep({}, { targetDate: "not-a-date" }, 2, TODAY), null);
    assert.equal(weekForStep({}, null, 2, TODAY), null);
  });

  it("builds contiguous columns from week 1 through the furthest step", () => {
    const columns = buildTimelineWeeks([2, 4, null], 2, TODAY);
    assert.equal(columns.length, 4);
    assert.deepEqual(
      columns.map((column) => column.week),
      [1, 2, 3, 4]
    );
    assert.equal(columns[1].isCurrent, true);
    assert.equal(columns[1].label, "Week 2");
    assert.equal(columns[1].dateRange, "Dec 14–20");
    assert.equal(columns[0].isCurrent, false);
    // At least next week is always offered as a drop target.
    const single = buildTimelineWeeks([2], 2, TODAY);
    assert.deepEqual(
      single.map((column) => column.week),
      [1, 2, 3]
    );
  });

  it("moves a step between weeks and clears week for unscheduled", () => {
    const original = [
      step({ order: 0, title: "A", week: 1 }),
      step({ order: 1, title: "B" }),
    ];
    const moved = moveStepToWeek(original, "s1", 3);
    assert.equal(moved[1].week, 3);
    assert.equal(original[1].week, undefined);
    const cleared = moveStepToWeek(moved, "s1", null);
    assert.equal("week" in cleared[1], false);
    // Unknown key / invalid week return the same reference.
    assert.equal(moveStepToWeek(original, "missing", 2), original);
    assert.equal(moveStepToWeek(original, "s1", 0), original);
    // Legacy steps match by order string too.
    const legacy: RoadmapStep[] = [{ title: "Legacy", description: "", order: 0 }];
    assert.equal(moveStepToWeek(legacy, "0", 2)[0].week, 2);
  });
});
