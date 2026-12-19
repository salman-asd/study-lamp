import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyFocusSubtopics,
  ensureStepIds,
  estimateFinish,
  groupByPhase,
  hoursLeft,
  mergeRegenerated,
  migrateRoadmapToV2,
  phaseProgress,
  stepChildren,
  validateRoadmapV2,
} from "./roadmapModel";
import type { RoadmapPhase, RoadmapStep } from "@/types";

function step(partial: Partial<RoadmapStep> & { title: string; order: number }): RoadmapStep {
  return { description: "", ...partial };
}

function phase(id: string, title: string, order: number): RoadmapPhase {
  return { id, title, order };
}

describe("groupByPhase", () => {
  it("groups v2 steps under their ordered phases", () => {
    const phases = [phase("p2", "Core", 1), phase("p1", "Foundations", 0)];
    const steps = [
      step({ id: "b", title: "B", order: 1, phaseId: "p2" }),
      step({ id: "a", title: "A", order: 0, phaseId: "p1" }),
      step({ id: "c", title: "C", order: 2, phaseId: "p2" }),
    ];
    const groups = groupByPhase({ phases, steps });
    assert.deepEqual(groups.map((g) => g.title), ["Foundations", "Core"]);
    assert.deepEqual(groups[0].steps.map((s) => s.id), ["a"]);
    assert.deepEqual(groups[1].steps.map((s) => s.id), ["b", "c"]);
    assert.equal(groups.every((g) => !g.legacy), true);
  });

  it("keeps steps with unknown phaseIds in a Plan fallback instead of dropping them", () => {
    const groups = groupByPhase({
      phases: [phase("p1", "Foundations", 0)],
      steps: [step({ title: "A", order: 0, phaseId: "p1" }), step({ title: "Lost", order: 1, phaseId: "nope" })],
    });
    assert.equal(groups.length, 2);
    assert.equal(groups[1].title, "Plan");
    assert.equal(groups[1].legacy, true);
    assert.deepEqual(groups[1].steps.map((s) => s.title), ["Lost"]);
  });

  it("puts legacy flat steps into one Plan phase", () => {
    const groups = groupByPhase({ steps: [step({ title: "B", order: 1 }), step({ title: "A", order: 0 })] });
    assert.equal(groups.length, 1);
    assert.equal(groups[0].title, "Plan");
    assert.equal(groups[0].legacy, true);
    assert.deepEqual(groups[0].steps.map((s) => s.title), ["A", "B"]);
  });

  it("groups legacy steps by two-week buckets when weeks exist", () => {
    const groups = groupByPhase({
      steps: [
        step({ title: "Week1", order: 0, week: 1 }),
        step({ title: "Week2", order: 1, week: 2 }),
        step({ title: "Week4", order: 2, week: 4 }),
        step({ title: "Noweek", order: 3 }),
      ],
    });
    assert.deepEqual(groups.map((g) => g.title), ["Weeks 1-2", "Week 4", "Unscheduled"]);
    assert.deepEqual(groups[0].steps.map((s) => s.title), ["Week1", "Week2"]);
    assert.deepEqual(groups[1].steps.map((s) => s.title), ["Week4"]);
    assert.deepEqual(groups[2].steps.map((s) => s.title), ["Noweek"]);
  });

  it("returns a Plan group for an empty legacy roadmap", () => {
    const groups = groupByPhase({ steps: [] });
    assert.deepEqual(groups.map((g) => g.title), ["Plan"]);
    assert.deepEqual(groups[0].steps, []);
  });
});

describe("stepChildren", () => {
  const steps = [
    step({ id: "parent", title: "Parent", order: 0 }),
    step({ id: "c2", title: "Child 2", order: 2, parentId: "parent" }),
    step({ id: "c1", title: "Child 1", order: 1, parentId: "parent" }),
    step({ id: "other", title: "Other", order: 3 }),
  ];
  it("returns direct children ordered by step order", () => {
    assert.deepEqual(stepChildren(steps, "parent").map((s) => s.id), ["c1", "c2"]);
  });
  it("returns empty for unknown or missing parentIds", () => {
    assert.deepEqual(stepChildren(steps, "nope"), []);
    assert.deepEqual(stepChildren(steps, null), []);
  });
});

describe("phaseProgress", () => {
  it("counts done over non-optional, non-skipped steps and supports status fallbacks", () => {
    const steps = [
      step({ title: "Done", order: 0, status: "done" }),
      step({ title: "Todo", order: 1 }),
      step({ title: "Optional", order: 2, optional: true, status: "done" }),
      step({ title: "Skipped", order: 3, status: "skipped" }),
    ];
    assert.deepEqual(phaseProgress(steps), { done: 1, total: 2, percent: 50 });
  });

  it("prefers stored progress entries keyed by order or id", () => {
    const steps = [
      step({ id: "a", title: "A", order: 0, status: "todo" }),
      step({ id: "b", title: "B", order: 1, status: "todo" }),
    ];
    const progress = {
      roadmapId: "r",
      categoryId: "c",
      level: "basic" as const,
      steps: [
        { stepId: "0", status: "done" as const, doneAt: "x", updatedAt: "x" },
        { stepId: "b", status: "done" as const, doneAt: "x", updatedAt: "x" },
      ],
      currentStepIndex: 0,
      completedSteps: 2,
      updatedAt: "x",
    };
    assert.deepEqual(phaseProgress(steps, progress), { done: 2, total: 2, percent: 100 });
  });

  it("returns zero percent for empty or all-optional sets", () => {
    assert.deepEqual(phaseProgress([]), { done: 0, total: 0, percent: 0 });
    assert.deepEqual(phaseProgress([step({ title: "Opt", order: 0, optional: true })]), {
      done: 0,
      total: 0,
      percent: 0,
    });
  });
});

describe("hoursLeft and estimateFinish", () => {
  const steps = [
    step({ title: "Done", order: 0, estHours: 4, status: "done" }),
    step({ title: "Left 1", order: 1, estHours: 5 }),
    step({ title: "Left 2", order: 2, estHours: 3, status: "learning" }),
    step({ title: "Skipped", order: 3, estHours: 10, status: "skipped" }),
    step({ title: "Optional", order: 4, estHours: 10, optional: true }),
  ];
  it("sums remaining estimated hours and week pace", () => {
    const summary = hoursLeft(steps, 4);
    assert.equal(summary.hours, 8);
    assert.equal(summary.totalHours, 12);
    assert.equal(summary.doneHours, 4);
    assert.equal(summary.weeks, 2);
  });

  it("returns null week pace when weekly hours are unset", () => {
    assert.equal(hoursLeft(steps, 0).weeks, null);
    assert.equal(hoursLeft(steps, -3).weeks, null);
  });

  it("uses default hours for legacy steps without estHours", () => {
    assert.equal(hoursLeft([step({ title: "Legacy", order: 0 })], 2).hours, 1);
  });

  it("estimates the finish date from remaining hours and pace", () => {
    assert.equal(estimateFinish(steps, 4, new Date("2026-06-15T12:00:00Z")), "2026-06-29");
    assert.equal(estimateFinish(steps, 0, new Date("2026-06-15T12:00:00Z")), null);
    assert.equal(
      estimateFinish([step({ title: "Done", order: 0, estHours: 2, status: "done" })], 5, new Date("2026-06-15T12:00:00Z")),
      null
    );
  });
});

describe("ensureStepIds", () => {
  it("keeps existing unique ids and fills missing or duplicate ones", () => {
    let n = 0;
    const ids = ensureStepIds(
      [
        step({ id: "keepme12", title: "A", order: 0 }),
        step({ title: "B", order: 1 }),
        step({ id: "keepme12", title: "C", order: 2 }),
      ],
      () => `newid00${++n}`
    );
    assert.equal(ids[0].id, "keepme12");
    assert.equal(ids[1].id, "newid001");
    assert.equal(ids[2].id, "newid002");
    assert.equal(new Set(ids.map((s) => s.id)).size, 3);
  });
});

describe("validateRoadmapV2", () => {
  function valid(): { phases: Array<Record<string, unknown>>; steps: Array<Record<string, unknown>> } {
    return {
      phases: [
        { id: "p1", title: "Foundations", order: 0, summary: "Start here" },
        { id: "p2", title: "Core", order: 1 },
      ],
      steps: [
        { id: "s1", title: "HTML", description: "Basics", order: 0, phaseId: "p1", kind: "learn", estHours: 2 },
        { id: "s2", title: "Build a page", description: "", order: 1, phaseId: "p2", kind: "project", estHours: 8 },
        { id: "s3", title: "Flexbox", description: "", order: 2, phaseId: "p1", parentId: "s1", optional: true },
      ],
    };
  }

  it("accepts a well-formed v2 roadmap and normalizes orders", () => {
    const result = validateRoadmapV2(valid());
    assert.equal(result.ok, true, result.errors.join(" | "));
    assert.equal(result.phases.length, 2);
    assert.deepEqual(result.steps.map((s) => s.id), ["s1", "s2", "s3"]);
    assert.equal(result.steps[2].parentId, "s1");
    assert.equal(result.steps[2].optional, true);
  });

  it("rejects non-objects and missing lists", () => {
    assert.equal(validateRoadmapV2(null).ok, false);
    assert.equal(validateRoadmapV2({ phases: [] }).ok, false);
  });

  it("enforces caps on phases and steps", () => {
    const manyPhases = valid();
    manyPhases.phases = Array.from({ length: 7 }, (_, i) => ({ id: `p${i}`, title: `P${i}`, order: i }));
    assert.equal(validateRoadmapV2(manyPhases).ok, false);

    const manySteps = valid();
    manySteps.steps = Array.from({ length: 61 }, (_, i) => ({
      id: `s${i}`,
      title: `Step ${i}`,
      description: "",
      order: i,
      phaseId: "p1",
    }));
    assert.equal(validateRoadmapV2(manySteps).ok, false);
  });

  it("enforces enums, hours range, unique ids and existing phases", () => {
    const bad = valid();
    bad.steps[0].kind = "lecture";
    bad.steps[0].estHours = 100;
    bad.steps[1].phaseId = "missing";
    bad.steps[2].id = "s1";
    const result = validateRoadmapV2(bad);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => /unknown kind/.test(e)));
    assert.ok(result.errors.some((e) => /estHours/.test(e)));
    assert.ok(result.errors.some((e) => /unknown phase/.test(e)));
    assert.ok(result.errors.some((e) => /Duplicate step id/.test(e)));
  });

  it("checks parents exist, are not self, and only one level deep", () => {
    const missing = valid();
    missing.steps[2].parentId = "ghost";
    assert.ok(validateRoadmapV2(missing).errors.some((e) => /unknown parent/.test(e)));

    const self = valid();
    self.steps[0].parentId = "s1";
    assert.ok(validateRoadmapV2(self).errors.some((e) => /own parent/.test(e)));

    const nested = valid();
    nested.steps.push({
      id: "s4",
      title: "Grandchild",
      description: "",
      order: 3,
      phaseId: "p1",
      parentId: "s3",
    });
    assert.ok(validateRoadmapV2(nested).errors.some((e) => /nested more than one level/.test(e)));
  });

  it("accepts the 0.5..80 hour bounds and rejects out-of-range values", () => {
    const min = valid();
    min.steps[0].estHours = 0.5;
    assert.equal(validateRoadmapV2(min).ok, true);
    const max = valid();
    max.steps[0].estHours = 80;
    assert.equal(validateRoadmapV2(max).ok, true);
    const tooSmall = valid();
    tooSmall.steps[0].estHours = 0.4;
    assert.equal(validateRoadmapV2(tooSmall).ok, false);
  });
});

describe("mergeRegenerated", () => {
  const oldSteps = [
    step({ id: "old-a", title: "HTML", order: 0, status: "done", doneAt: "2026-01-01T00:00:00Z" }),
    step({ id: "old-b", title: "CSS", order: 1, status: "learning", targetDate: "2026-02-01" }),
    step({ id: "old-c", title: "Old topic", order: 2, status: "done" }),
    step({ id: "old-child", title: "Flexbox", order: 3, parentId: "new-b", status: "done" }),
  ];
  const nextSteps = [
    step({ id: "same-a", title: "Html", order: 0 }),
    step({ id: "new-b", title: "CSS Layout", order: 1 }),
    step({ id: "new-b2", title: "CSS", order: 2 }),
    step({ id: "new-c", title: "JS", order: 3 }),
  ];

  it("matches by id, then title, keeps work and preserves old ids", () => {
    const result = mergeRegenerated({ steps: oldSteps }, { steps: nextSteps });
    // same-a does not match old-a by id; "Html" matches old-a by title.
    assert.equal(result.steps[0].id, "old-a");
    assert.equal(result.steps[0].status, "done");
    assert.equal(result.steps[0].doneAt, "2026-01-01T00:00:00Z");
    // new-b title "CSS Layout" doesn't match; old-b title "CSS" matches new-b2.
    assert.equal(result.steps[1].status, undefined);
    assert.equal(result.steps[2].id, "old-b");
    assert.equal(result.steps[2].status, "learning");
    assert.equal(result.steps[2].targetDate, "2026-02-01");
    // new-c is new.
    assert.equal(result.steps[3].id, "new-c");
    assert.equal(result.steps[3].status, undefined);
  });

  it("matches by reused id even when the title changed", () => {
    const next = [step({ id: "old-a", title: "HTML 5", order: 0 })];
    const result = mergeRegenerated({ steps: oldSteps }, { steps: next });
    assert.equal(result.steps[0].id, "old-a");
    assert.equal(result.steps[0].title, "HTML 5");
    assert.equal(result.steps[0].status, "done");
  });

  it("reports unmatched old steps in removed and never mutates input", () => {
    const oldCopy = structuredClone(oldSteps);
    const nextCopy = structuredClone(nextSteps);
    const result = mergeRegenerated({ steps: oldSteps }, { steps: nextSteps });
    assert.deepEqual(result.removed.map((s) => s.id).sort(), ["old-c", "old-child"]);
    assert.deepEqual(oldSteps, oldCopy);
    assert.deepEqual(nextSteps, nextCopy);
  });

  it("remaps a child's parentId when its parent was matched by title to an old id", () => {
    const old = [step({ id: "old-parent", title: "React", order: 0, status: "done" })];
    const next = [
      step({ id: "new-parent", title: "React", order: 0 }),
      step({ id: "child", title: "Hooks", order: 1, parentId: "new-parent" }),
    ];
    const result = mergeRegenerated({ steps: old }, { steps: next });
    assert.equal(result.steps[0].id, "old-parent");
    assert.equal(result.steps[1].parentId, "old-parent");
  });
});

describe("migrateRoadmapToV2", () => {
  it("turns a legacy flat roadmap into one Plan phase with ids and kinds", () => {
    const legacy = {
      steps: [
        step({ title: "HTML", order: 0 }),
        step({ title: "CSS", order: 1, parentId: "missing" }),
      ],
    };
    const result = migrateRoadmapToV2(legacy, () => "id-fixed");
    assert.deepEqual(result.phases.map((p) => ({ id: p.id, title: p.title, order: p.order })), [
      { id: "plan", title: "Plan", order: 0 },
    ]);
    assert.equal(result.steps.length, 2);
    assert.ok(result.steps.every((s) => s.phaseId === "plan" && s.kind === "learn"));
    assert.ok(result.steps.every((s) => typeof s.id === "string" && s.id.length > 0));
    assert.equal(result.steps[1].parentId, undefined, "invalid parent link is dropped");
  });

  it("keeps valid phases and parents, and moves a child into its parent's phase", () => {
    const roadmap = {
      phases: [
        phase("p1", "Foundations", 0),
        phase("p2", "Core", 1),
      ],
      steps: [
        step({ id: "parent", title: "React", order: 0, phaseId: "p1", kind: "learn" }),
        step({ id: "child", title: "Hooks", order: 1, phaseId: "p2", parentId: "parent" }),
        step({ id: "orphan", title: "Other", order: 2, phaseId: "unknown" }),
        step({ id: "nested", title: "Deep", order: 3, phaseId: "p1", parentId: "child" }),
      ],
    };
    const result = migrateRoadmapToV2(roadmap);
    assert.deepEqual(result.phases.map((p) => p.id), ["p1", "p2"]);
    const child = result.steps.find((s) => s.id === "child");
    const orphan = result.steps.find((s) => s.id === "orphan");
    const nested = result.steps.find((s) => s.id === "nested");
    assert.equal(child?.phaseId, "p1");
    assert.equal(child?.parentId, "parent");
    assert.equal(orphan?.phaseId, "p1");
    assert.equal(nested?.parentId, undefined, "only one level of nesting is kept");
  });
});

describe("applyFocusSubtopics", () => {
  const phases = [phase("p1", "Foundations", 0)];
  const baseSteps = [
    step({ id: "react", title: "React", description: "Components", order: 0, phaseId: "p1" }),
    step({ id: "css", title: "CSS", description: "Layout", order: 1, phaseId: "p1" }),
  ];

  it("attaches a matching subtopic under the step that covers it", () => {
    const result = applyFocusSubtopics(phases, baseSteps, ["React Hooks", "React"], () => "new-id");
    assert.deepEqual(result.phases.map((p) => p.id), ["p1"]);
    const added = result.steps.find((s) => s.title === "React Hooks");
    assert.equal(added?.parentId, "react");
    assert.equal(added?.phaseId, "p1");
    assert.ok(result.steps.every((s) => typeof s.id === "string" && s.id.length > 0));
  });

  it("adds a Your focus phase when no step matches and skips covered subtopics", () => {
    const result = applyFocusSubtopics(phases, baseSteps, ["Design systems", "CSS", "Design systems"], () => "new-id");
    const focus = result.phases.find((p) => p.title === "Your focus");
    assert.ok(focus, "creates a Your focus phase");
    const ds = result.steps.filter((s) => s.title === "Design systems");
    assert.equal(ds.length, 1, "duplicate subtopics are ignored");
    assert.equal(ds[0].phaseId, focus?.id);
    assert.equal(ds[0].parentId, undefined);
  });

  it("respects the 60-step cap", () => {
    const many = Array.from({ length: 59 }, (_, i) =>
      step({ title: `Topic ${i}`, order: i, phaseId: "p1" })
    );
    const result = applyFocusSubtopics(phases, many, ["One", "Two", "Three"]);
    assert.equal(result.steps.length, 60);
  });
});
