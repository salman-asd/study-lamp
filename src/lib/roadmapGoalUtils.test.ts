import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  parseOnboardingRoadmapOffer,
  buildOnboardingRoadmapOffer,
  defaultGoalTargetDateForStep,
  spreadGoalTargetDates,
  currentRoadmapStepIndex,
  isTargetDatePast,
  createInitialRoadmapProgress,
  applyRoadmapStepStatus,
  reconcileRoadmapProgress,
  getStepStatus,
  resolveCurrentStepWithProgress,
} from "./roadmapGoalUtils";

describe("parseOnboardingRoadmapOffer", () => {
  it("round-trips through the URL encoding", () => {
    const offer = { categoryId: "cat-1", categoryName: "React & Friends", level: "basic" as const };
    const parsed = parseOnboardingRoadmapOffer(buildOnboardingRoadmapOffer(offer));
    assert.deepEqual(parsed, offer);
  });

  it("returns null for missing, empty, or malformed input rather than throwing", () => {
    assert.equal(parseOnboardingRoadmapOffer(null), null);
    assert.equal(parseOnboardingRoadmapOffer(""), null);
    assert.equal(parseOnboardingRoadmapOffer("not-json"), null);
    assert.equal(parseOnboardingRoadmapOffer("[1,2,3]"), null);
    assert.equal(parseOnboardingRoadmapOffer(JSON.stringify("a string")), null);
  });

  it("rejects an offer with an unknown level", () => {
    const raw = encodeURIComponent(JSON.stringify({ categoryId: "c", categoryName: "N", level: "expert" }));
    assert.equal(parseOnboardingRoadmapOffer(raw), null);
  });

  it("rejects an offer missing a category id or name", () => {
    const noId = encodeURIComponent(JSON.stringify({ categoryName: "N", level: "basic" }));
    const noName = encodeURIComponent(JSON.stringify({ categoryId: "c", level: "basic" }));
    assert.equal(parseOnboardingRoadmapOffer(noId), null);
    assert.equal(parseOnboardingRoadmapOffer(noName), null);
  });
});

describe("defaultGoalTargetDateForStep", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");

  it("anchors on the step's week", () => {
    assert.equal(defaultGoalTargetDateForStep({ week: 4 }, now), "2026-07-13");
  });

  it("defaults to two weeks when the step has no week", () => {
    assert.equal(defaultGoalTargetDateForStep({}, now), "2026-06-29");
  });

  it("clamps a nonsensical week instead of producing a past or far-future date", () => {
    assert.equal(defaultGoalTargetDateForStep({ week: -5 }, now), "2026-06-29");
    assert.equal(defaultGoalTargetDateForStep({ week: 99999 }, now), "2027-06-15");
  });
});

describe("spreadGoalTargetDates", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");

  it("uses each step's week when set, so goals don't stack on one date", () => {
    const dates = spreadGoalTargetDates([{ week: 1 }, { week: 3 }], now);
    assert.deepEqual(dates, ["2026-06-22", "2026-07-06"]);
    assert.notEqual(dates[0], dates[1]);
  });

  it("spaces week-less steps by the fallback spacing", () => {
    assert.deepEqual(spreadGoalTargetDates([{}, {}, {}], now, 7), ["2026-06-22", "2026-06-29", "2026-07-06"]);
  });

  it("returns an empty array for no steps", () => {
    assert.deepEqual(spreadGoalTargetDates([], now), []);
  });
});

describe("currentRoadmapStepIndex", () => {
  const steps = Array.from({ length: 4 }, (_, i) => ({ title: `s${i}`, description: "", order: i }));

  it("returns 0 for an empty roadmap", () => {
    assert.equal(currentRoadmapStepIndex([], 5), 0);
  });

  it("advances one step per completed video", () => {
    assert.equal(currentRoadmapStepIndex(steps, 0), 0);
    assert.equal(currentRoadmapStepIndex(steps, 2), 2);
  });

  it("caps at the last step so it never runs off the end", () => {
    assert.equal(currentRoadmapStepIndex(steps, 99), 3);
  });

  it("treats a negative or non-finite completed count as zero", () => {
    assert.equal(currentRoadmapStepIndex(steps, -3), 0);
    assert.equal(currentRoadmapStepIndex(steps, Number.NaN), 0);
  });
});

describe("isTargetDatePast", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");

  it("is true only for dates before today", () => {
    assert.equal(isTargetDatePast("2026-06-14", now), true);
    assert.equal(isTargetDatePast("2026-06-15", now), false);
    assert.equal(isTargetDatePast("2026-06-16", now), false);
  });

  it("is false for a missing or unparseable date", () => {
    assert.equal(isTargetDatePast(null, now), false);
    assert.equal(isTargetDatePast("not-a-date", now), false);
  });
});

describe("createInitialRoadmapProgress", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");
  const roadmap = {
    id: "r1",
    categoryId: "cat-1",
    level: "basic" as const,
    steps: [
      { title: "A", description: "", order: 0 },
      { title: "B", description: "", order: 1 },
      { title: "C", description: "", order: 2 },
    ],
  };

  it("creates one todo entry per step and starts on step 0", () => {
    const progress = createInitialRoadmapProgress(roadmap, now);
    assert.equal(progress.roadmapId, "r1");
    assert.equal(progress.steps.length, 3);
    assert.ok(progress.steps.every((s) => s.status === "todo" && s.doneAt === null));
    assert.equal(progress.currentStepIndex, 0);
    assert.equal(progress.completedSteps, 0);
    assert.equal(progress.updatedAt, now.toISOString());
  });

  it("handles an empty roadmap", () => {
    const progress = createInitialRoadmapProgress({ ...roadmap, steps: [] }, now);
    assert.deepEqual(progress.steps, []);
    assert.equal(progress.currentStepIndex, 0);
    assert.equal(progress.completedSteps, 0);
  });
});

describe("applyRoadmapStepStatus", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");
  const roadmap = {
    id: "r1",
    categoryId: "cat-1",
    level: "basic" as const,
    steps: [
      { title: "A", description: "", order: 0 },
      { title: "B", description: "", order: 1 },
      { title: "C", description: "", order: 2 },
    ],
  };

  function initial() {
    return createInitialRoadmapProgress(roadmap, now);
  }

  it("moves step 0 to done, records doneAt, and advances the current step", () => {
    const next = applyRoadmapStepStatus(initial(), 0, "done", new Date("2026-06-16T08:00:00.000Z"));
    assert.equal(getStepStatus(next, 0), "done");
    assert.equal(next.steps[0].doneAt, "2026-06-16T08:00:00.000Z");
    assert.equal(next.completedSteps, 1);
    assert.equal(next.currentStepIndex, 1);
  });

  it("keeps the current step while a step is learning", () => {
    const next = applyRoadmapStepStatus(initial(), 0, "learning", now);
    assert.equal(getStepStatus(next, 0), "learning");
    assert.equal(next.steps[0].doneAt, null);
    assert.equal(next.completedSteps, 0);
    assert.equal(next.currentStepIndex, 0);
  });

  it("does not count skipped steps as completed and advances past them", () => {
    let progress = applyRoadmapStepStatus(initial(), 0, "skipped", now);
    assert.equal(progress.completedSteps, 0);
    assert.equal(progress.currentStepIndex, 1);
    progress = applyRoadmapStepStatus(progress, 0, "done", now);
    progress = applyRoadmapStepStatus(progress, 1, "skipped", now);
    assert.equal(progress.completedSteps, 1);
    assert.equal(progress.currentStepIndex, 2);
  });

  it("reopening a done step clears doneAt and moves the current step back", () => {
    let progress = applyRoadmapStepStatus(initial(), 0, "done", now);
    progress = applyRoadmapStepStatus(progress, 1, "done", now);
    progress = applyRoadmapStepStatus(progress, 0, "todo", now);
    assert.equal(progress.steps[0].doneAt, null);
    assert.equal(progress.completedSteps, 1);
    assert.equal(progress.currentStepIndex, 0);
  });

  it("clamps current index to the last step when everything is done", () => {
    let progress = initial();
    for (const order of [0, 1, 2]) progress = applyRoadmapStepStatus(progress, order, "done", now);
    assert.equal(progress.completedSteps, 3);
    assert.equal(progress.currentStepIndex, 2);
  });

  it("ignores an unknown step order", () => {
    const progress = initial();
    const next = applyRoadmapStepStatus(progress, 99, "done", now);
    assert.equal(next, progress);
  });
});

describe("reconcileRoadmapProgress", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");
  const roadmap = {
    id: "r1",
    categoryId: "cat-1",
    level: "basic" as const,
    steps: [
      { title: "A", description: "", order: 0 },
      { title: "B", description: "", order: 1 },
    ],
  };

  it("returns an all-todo plan when there is no stored progress", () => {
    const reconciled = reconcileRoadmapProgress(roadmap, null, now);
    assert.equal(reconciled.steps.length, 2);
    assert.ok(reconciled.steps.every((step) => step.status === "todo"));
  });

  it("keeps statuses for steps that still exist and adds new steps as todo", () => {
    const stored = createInitialRoadmapProgress(roadmap, now);
    const done = applyRoadmapStepStatus(stored, 1, "done", now);
    const withExtraStep = {
      ...roadmap,
      steps: [...roadmap.steps, { title: "C", description: "", order: 2 }],
    };
    const reconciled = reconcileRoadmapProgress(withExtraStep, done, now);
    assert.equal(getStepStatus(reconciled, 0), "todo");
    assert.equal(getStepStatus(reconciled, 1), "done");
    assert.equal(getStepStatus(reconciled, 2), "todo");
    assert.equal(reconciled.completedSteps, 1);
  });

  it("drops entries for steps that no longer exist", () => {
    const stored = createInitialRoadmapProgress(roadmap, now);
    const shorter = { ...roadmap, steps: [roadmap.steps[0]] };
    const reconciled = reconcileRoadmapProgress(shorter, stored, now);
    assert.equal(reconciled.steps.length, 1);
    assert.equal(reconciled.steps[0].stepId, "0");
  });

  it("keeps a status by title when regeneration reorders or renames step ids", () => {
    const stored = createInitialRoadmapProgress(roadmap, now);
    const withDone = applyRoadmapStepStatus(stored, 1, "done", now); // B is done
    const regenerated = {
      ...roadmap,
      steps: [
        { title: "b", description: "", order: 0 }, // same title, new order
        { title: "C", description: "", order: 1 }, // new step
      ],
    };
    const reconciled = reconcileRoadmapProgress(regenerated, withDone, now);
    assert.equal(getStepStatus(reconciled, 0), "done");
    assert.equal(getStepStatus(reconciled, 1), "todo");
    assert.equal(reconciled.completedSteps, 1);
    assert.equal(reconciled.steps[0].title, "b");
  });
});

describe("resolveCurrentStepWithProgress", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");
  const roadmap = {
    steps: [
      { title: "A", description: "", order: 0 },
      { title: "B", description: "", order: 1 },
    ],
  };

  it("uses the first step when there is no progress yet", () => {
    const result = resolveCurrentStepWithProgress(roadmap, null);
    assert.equal(result.step?.title, "A");
    assert.equal(result.index, 0);
    assert.equal(result.completedSteps, 0);
  });

  it("reads the current step and completed count from progress", () => {
    const progress = {
      roadmapId: "r1",
      categoryId: "cat-1",
      level: "basic" as const,
      steps: [
        { stepId: "0", status: "done" as const, doneAt: now.toISOString(), updatedAt: now.toISOString() },
        { stepId: "1", status: "learning" as const, doneAt: null, updatedAt: now.toISOString() },
      ],
      currentStepIndex: 1,
      completedSteps: 1,
      updatedAt: now.toISOString(),
    };
    const result = resolveCurrentStepWithProgress(roadmap, progress);
    assert.equal(result.step?.title, "B");
    assert.equal(result.index, 1);
    assert.equal(result.completedSteps, 1);
  });
});

describe("reconcileRoadmapProgress: node statuses (IR4)", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");
  const roadmap = {
    id: "r1",
    categoryId: "c1",
    level: "basic" as const,
    steps: [{ id: "s1", title: "A", description: "", order: 0 }],
  };
  it("preserves valid diagram node statuses across reconcile", () => {
    const stored = {
      ...createInitialRoadmapProgress(roadmap, now),
      nodes: { nodeA: "done" as const, bad: "nope" as unknown as "done", nodeB: "learning" as const },
    };
    const reconciled = reconcileRoadmapProgress(roadmap, stored, now);
    assert.deepEqual(reconciled.nodes, { nodeA: "done", nodeB: "learning" });
  });
});
