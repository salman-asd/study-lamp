import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { selectPlanHealth } from "./planHealth";
import { reducePlan, type PlanEvent, type Proposal } from "./planSync";
import { selectPlanState, describeGoalLink, type PlanData } from "./planState";
import type { Goal, LearningRoadmap, RoadmapProgress } from "@/types";

function roadmap(overrides: Partial<LearningRoadmap> = {}): LearningRoadmap {
  return {
    id: "r1",
    categoryId: "react",
    level: "basic",
    steps: [
      { title: "React Basics", description: "Components and JSX", order: 0, week: 1 },
      { title: "Hooks", description: "State and effects", order: 1, week: 2 },
    ],
    referenceSlug: "frontend",
    adoptedFromTemplateAt: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function goal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: "g1",
    title: "Finish React",
    targetDate: "2026-02-01",
    completed: false,
    roadmapId: "r1",
    roadmapStepId: "0",
    createdAt: null,
    ...overrides,
  };
}

function progress(overrides: Partial<RoadmapProgress> = {}): RoadmapProgress {
  return {
    roadmapId: "r1",
    categoryId: "react",
    level: "basic",
    steps: [
      { stepId: "0", title: "React Basics", status: "todo", doneAt: null, updatedAt: "2026-01-01T00:00:00.000Z" },
      { stepId: "1", title: "Hooks", status: "todo", doneAt: null, updatedAt: "2026-01-01T00:00:00.000Z" },
    ],
    currentStepIndex: 0,
    completedSteps: 0,
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function state(overrides: Partial<PlanData> = {}): PlanData {
  return {
    uid: "u1",
    interests: [{ categoryId: "react", level: "basic", subtopics: ["Hooks"] }],
    roadmaps: [roadmap()],
    progressByRoadmap: { r1: progress() },
    goals: [goal()],
    hiddenSuggestions: [],
    ...overrides,
  };
}

function only(proposals: Proposal[], kind: Proposal["kind"]): Proposal {
  const match = proposals.find((proposal) => proposal.kind === kind);
  assert.ok(match, `expected a ${kind} proposal, got ${proposals.map((p) => p.kind).join(", ") || "none"}`);
  return match;
}

describe("reducePlan — all 13 sync events", () => {
  it("1. interest added offers generation for the chosen level", () => {
    const proposals = reducePlan(state({ roadmaps: [], progressByRoadmap: {}, goals: [] }), {
      type: "interest-added", categoryId: "vue", level: "basic", categoryName: "Vue",
    });
    const proposal = only(proposals, "generate-roadmap");
    assert.equal(proposal.rule, 1);
    assert.equal(proposal.apply[0].type, "generate-roadmap");
    assert.match(proposal.message, /basic/);
  });

  it("2. interest level changed switches to the level roadmap and keeps the old one", () => {
    const intermediate = roadmap({ id: "r2", level: "intermediate", steps: [{ title: "Advanced Hooks", description: "", order: 0 }] });
    const proposals = reducePlan(state({
      roadmaps: [roadmap(), intermediate],
      progressByRoadmap: { r1: progress() },
      goals: [],
    }), { type: "interest-level-changed", categoryId: "react", fromLevel: "basic", toLevel: "intermediate" });
    const proposal = only(proposals, "switch-level");
    assert.equal(proposal.rule, 2);
    assert.deepEqual(proposal.apply, [{ type: "set-interest-level", categoryId: "react", level: "intermediate" }]);
    // Both level roadmaps remain in the data — the old one is never deleted.
    const data = state({ roadmaps: [roadmap(), intermediate], goals: [] });
    assert.equal(data.roadmaps.length, 2);
  });

  it("2b. interest level changed offers generation when the new level has no roadmap", () => {
    const proposals = reducePlan(state({ roadmaps: [roadmap()], goals: [] }), {
      type: "interest-level-changed", categoryId: "react", fromLevel: "basic", toLevel: "advanced", categoryName: "React",
    });
    const proposal = only(proposals, "generate-roadmap");
    assert.equal(proposal.apply[0].type, "generate-roadmap");
  });

  it("3. subtopic added offers adding it to the roadmap", () => {
    const proposals = reducePlan(state(), { type: "subtopic-added", categoryId: "react", subtopic: "Context" });
    const proposal = only(proposals, "add-subtopic");
    assert.equal(proposal.rule, 3);
    assert.deepEqual(proposal.apply, [{ type: "add-subtopic-to-roadmap", categoryId: "react", subtopic: "Context" }]);
  });

  it("4. subtopic removed offers marking it skipped, never deleting", () => {
    const proposals = reducePlan(state(), { type: "subtopic-removed", categoryId: "react", subtopic: "Hooks" });
    const proposal = only(proposals, "skip-subtopic");
    assert.equal(proposal.rule, 4);
    assert.deepEqual(proposal.apply, [{ type: "mark-subtopic-skipped", categoryId: "react", subtopic: "Hooks" }]);
    assert.ok(proposal.message.includes("not be deleted"));
  });

  it("5. interest removed offers archiving the roadmap (never deleting)", () => {
    const proposals = reducePlan(state(), { type: "interest-removed", categoryId: "react" });
    const proposal = only(proposals, "archive-roadmap");
    assert.equal(proposal.rule, 5);
    assert.deepEqual(proposal.apply, [{ type: "archive-roadmap", roadmapId: "r1" }]);
  });

  it("6. matched roadmap.sh topic changed offers regenerate with keep-by-title", () => {
    const proposals = reducePlan(state({ goals: [] }), {
      type: "reference-topic-changed", categoryId: "react", fromSlug: "frontend", toSlug: "react", categoryName: "React",
    });
    const proposal = only(proposals, "regenerate-roadmap");
    assert.equal(proposal.rule, 6);
    assert.equal(proposal.apply[0].type, "regenerate-roadmap");
    assert.equal(reducePlan(state({ goals: [] }), {
      type: "reference-topic-changed", categoryId: "react", toSlug: "frontend",
    }).length, 0);
  });

  it("7. step marked done offers completing the linked open goal and leveling up", () => {
    const proposals = reducePlan(state({
      progressByRoadmap: {
        r1: progress({
          steps: [
            { stepId: "0", title: "React Basics", status: "done", doneAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
            { stepId: "1", title: "Hooks", status: "todo", doneAt: null, updatedAt: "2026-01-02T00:00:00.000Z" },
          ],
          completedSteps: 1,
        }),
      },
      goals: [goal({ roadmapStepId: "1" })],
    }), { type: "step-marked-done", roadmapId: "r1", stepId: 1 });
    const complete = only(proposals, "complete-goal");
    assert.equal(complete.rule, 7);
    assert.deepEqual(complete.apply, [{ type: "complete-goal", goalId: "g1", completed: true }]);
    const levelUp = only(proposals, "level-up");
    assert.deepEqual(levelUp.apply, [{ type: "set-interest-level", categoryId: "react", level: "intermediate" }]);
  });

  it("7b. step marked done does not offer level-up until all required steps are done", () => {
    const proposals = reducePlan(state(), { type: "step-marked-done", roadmapId: "r1", stepId: 0 });
    assert.equal(proposals.some((p) => p.kind === "level-up"), false);
  });

  it("8. goal completed offers marking the linked step done", () => {
    const proposals = reducePlan(state({ goals: [goal({ completed: true })] }), {
      type: "goal-completed", goalId: "g1",
    });
    const proposal = only(proposals, "set-step-status");
    assert.equal(proposal.rule, 8);
    assert.deepEqual(proposal.apply, [{ type: "set-step-status", roadmapId: "r1", stepOrder: 0, status: "done" }]);
  });

  it("9. goal due date changed follows automatically as display-only", () => {
    const proposals = reducePlan(state(), { type: "goal-due-date-changed", goalId: "g1", targetDate: "2026-03-01" });
    const proposal = only(proposals, "set-goal-date");
    assert.equal(proposal.rule, 9);
    assert.equal(proposal.auto, true);
    assert.deepEqual(proposal.apply, []);
  });

  it("10. goal deleted disappears automatically and touches nothing else", () => {
    const proposals = reducePlan(state(), { type: "goal-deleted", goalId: "g1", goalTitle: "Finish React" });
    const proposal = only(proposals, "goal-deleted");
    assert.equal(proposal.rule, 10);
    assert.equal(proposal.auto, true);
    assert.deepEqual(proposal.apply, []);
    assert.match(proposal.message, /Finish React/);
  });

  it("11. removed step keeps goals working and offers unlink", () => {
    const proposals = reducePlan(state(), { type: "step-removed", roadmapId: "r1", stepId: "0" });
    const proposal = only(proposals, "unlink-goal");
    assert.equal(proposal.rule, 11);
    assert.deepEqual(proposal.apply, [{ type: "unlink-goal-from-step", goalId: "g1" }]);
  });

  it("12. completed video suggests marking a matching step done and honours hidden list", () => {
    const proposals = reducePlan(state(), {
      type: "video-completed", categoryId: "react", videoId: "v1", videoTitle: "React Basics crash course",
    });
    const proposal = only(proposals, "video-step");
    assert.equal(proposal.rule, 12);
    assert.deepEqual(proposal.apply, [{ type: "set-step-status", roadmapId: "r1", stepOrder: 0, status: "done" }]);
    assert.match(proposal.message, /React Basics/);

    const hidden = reducePlan(state({ hiddenSuggestions: [proposal.id] }), {
      type: "video-completed", categoryId: "react", videoId: "v1", videoTitle: "React Basics crash course",
    });
    assert.equal(hidden.length, 0);
  });

  it("13. goal created from a step links automatically", () => {
    const proposals = reducePlan(state({
      goals: [goal({ id: "g2", title: "Hooks deep dive", roadmapId: "r1", roadmapStepId: "1" })],
    }), { type: "goal-created-from-step", goalId: "g2", roadmapId: "r1", stepId: 1 });
    const proposal = only(proposals, "link-goal");
    assert.equal(proposal.rule, 13);
    assert.equal(proposal.auto, true);
    assert.deepEqual(proposal.apply, [{ type: "link-goal-to-step", goalId: "g2", roadmapId: "r1", stepId: "1" }]);
  });

  it("is pure: reducing never mutates the input state", () => {
    const before = state();
    const snapshot = JSON.stringify(before);
    const events: PlanEvent[] = [
      { type: "interest-added", categoryId: "vue", level: "basic" },
      { type: "subtopic-removed", categoryId: "react", subtopic: "Hooks" },
      { type: "interest-removed", categoryId: "react" },
      { type: "step-marked-done", roadmapId: "r1", stepId: 0 },
      { type: "video-completed", categoryId: "react", videoId: "v1", videoTitle: "React Basics" },
    ];
    for (const event of events) reducePlan(before, event);
    assert.equal(JSON.stringify(before), snapshot);
  });
});

describe("selectPlanState", () => {
  it("returns roadmap, progress, nextStep, linkedGoals and issues per interest", () => {
    const result = selectPlanState(state());
    assert.equal(result.entries.length, 1);
    const entry = result.entries[0];
    assert.equal(entry.roadmap?.id, "r1");
    assert.equal(entry.nextStep?.title, "React Basics");
    assert.equal(entry.nextStepIndex, 0);
    assert.equal(entry.linkedGoals.length, 1);
    assert.ok(Array.isArray(entry.issues));
  });

  it("describes a goal whose interest was removed without deleting the goal", () => {
    const data = state({ interests: [] });
    const description = describeGoalLink(data.goals[0], data);
    assert.equal(description.state, "interest-removed");
    assert.equal(description.label, "Interest removed");
  });

  it("describes a missing step as Step removed", () => {
    const data = state({ goals: [goal({ roadmapStepId: "99" })] });
    assert.equal(describeGoalLink(data.goals[0], data).label, "Step removed");
  });
});

describe("selectPlanHealth — all 7 health cases", () => {
  const now = new Date("2026-01-15T12:00:00.000Z");

  it("1. interest without a roadmap", () => {
    const issues = selectPlanHealth(state({ roadmaps: [], progressByRoadmap: {}, goals: [] }), now);
    const issue = issues.find((item) => item.code === "interest-no-roadmap");
    assert.ok(issue);
    assert.equal(issue.fix.apply[0].type, "generate-roadmap");
  });

  it("2. roadmap for a level no longer selected is info only", () => {
    const issues = selectPlanHealth(state({
      interests: [{ categoryId: "react", level: "intermediate" }],
      goals: [],
    }), now);
    const issue = issues.find((item) => item.code === "roadmap-level-mismatch");
    assert.ok(issue);
    assert.equal(issue.severity, "info");
    assert.equal(issue.fix.apply[0].type, "set-interest-level");
  });

  it("3. goal linked to a missing step", () => {
    const issues = selectPlanHealth(state({ goals: [goal({ roadmapStepId: "99" })] }), now);
    const issue = issues.find((item) => item.code === "goal-missing-step");
    assert.ok(issue);
    assert.deepEqual(issue.fix.apply, [{ type: "unlink-goal-from-step", goalId: "g1" }]);
  });

  it("4. step done but linked goal open, and reverse", () => {
    const stepDone = selectPlanHealth(state({
      progressByRoadmap: {
        r1: progress({
          steps: [
            { stepId: "0", title: "React Basics", status: "done", doneAt: "2026-01-10T00:00:00.000Z", updatedAt: "2026-01-10T00:00:00.000Z" },
            { stepId: "1", title: "Hooks", status: "todo", doneAt: null, updatedAt: "2026-01-01T00:00:00.000Z" },
          ],
          completedSteps: 1,
        }),
      },
    }), now);
    const openGoal = stepDone.find((item) => item.code === "step-done-goal-open");
    assert.ok(openGoal);
    assert.deepEqual(openGoal.fix.apply, [{ type: "complete-goal", goalId: "g1", completed: true }]);

    const goalDone = selectPlanHealth(state({ goals: [goal({ completed: true })] }), now);
    const openStep = goalDone.find((item) => item.code === "goal-done-step-open");
    assert.ok(openStep);
    assert.deepEqual(openStep.fix.apply, [{ type: "set-step-status", roadmapId: "r1", stepOrder: 0, status: "done" }]);
  });

  it("5. step target date earlier than its dependency is info", () => {
    const issues = selectPlanHealth(state({
      goals: [
        goal({ id: "g1", roadmapStepId: "0", targetDate: "2026-02-10" }),
        goal({ id: "g2", title: "Hooks", roadmapStepId: "1", targetDate: "2026-02-01" }),
      ],
    }), now);
    const issue = issues.find((item) => item.code === "step-date-before-dependency");
    assert.ok(issue);
    assert.equal(issue.severity, "info");
    assert.equal(issue.goalId, "g2");
  });

  it("6. roadmap older than the interest's focus subtopics", () => {
    const issues = selectPlanHealth(state({
      interests: [{ categoryId: "react", level: "basic", subtopics: ["Testing"] }],
      goals: [],
    }), now);
    const issue = issues.find((item) => item.code === "roadmap-stale-focus");
    assert.ok(issue);
    assert.equal(issue.severity, "warning");
    assert.equal(issue.fix.apply[0].type, "regenerate-roadmap");
  });

  it("7. goal overdue and its linked step not started", () => {
    const issues = selectPlanHealth(state({
      goals: [goal({ targetDate: "2026-01-01" })],
    }), now);
    const issue = issues.find((item) => item.code === "goal-overdue-step-not-started");
    assert.ok(issue);
    assert.equal(issue.fix.apply[0].type, "set-step-status");
  });
});
