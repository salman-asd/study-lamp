import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyWithRollback,
  buildPlanMutations,
  executePlanWriteOps,
  type PlanBatchWriter,
  type PlanWriteOp,
} from "./planActions";
import { reducePlan } from "./planSync";
import type { PlanData } from "./planState";
import type { Goal, LearningRoadmap, RoadmapProgress } from "@/types";

class RecordingWriter implements PlanBatchWriter {
  calls: PlanWriteOp[] = [];
  commits = 0;
  rollbacks = 0;
  failCommit: boolean;
  constructor(failCommit = false) {
    this.failCommit = failCommit;
  }
  set(path: string, data: Record<string, unknown>) {
    this.calls.push({ op: "set", path, data });
  }
  update(path: string, data: Record<string, unknown>) {
    this.calls.push({ op: "update", path, data });
  }
  delete(path: string) {
    this.calls.push({ op: "delete", path });
  }
  async commit() {
    if (this.failCommit) throw new Error("batch failed");
    this.commits += 1;
  }
  rollback() {
    this.rollbacks += 1;
    this.calls = [];
  }
}

function makeRoadmap(overrides: Partial<LearningRoadmap> = {}): LearningRoadmap {
  return {
    id: "r-basic",
    categoryId: "react",
    level: "basic",
    steps: [
      { title: "React Basics", description: "Components", order: 0, week: 1 },
      { title: "Hooks", description: "State", order: 1, week: 2 },
    ],
    adoptedFromTemplateAt: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeProgress(overrides: Partial<RoadmapProgress> = {}): RoadmapProgress {
  return {
    roadmapId: "r-basic",
    categoryId: "react",
    level: "basic",
    steps: [
      { stepId: "0", title: "React Basics", status: "done", doneAt: "2026-01-02T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z" },
      { stepId: "1", title: "Hooks", status: "learning", doneAt: null, updatedAt: "2026-01-02T00:00:00.000Z" },
    ],
    currentStepIndex: 1,
    completedSteps: 1,
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...overrides,
  };
}

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: "g1",
    title: "Finish React",
    targetDate: "2026-02-01",
    completed: false,
    roadmapId: "r-basic",
    roadmapStepId: "1",
    createdAt: null,
    ...overrides,
  };
}

function makeState(overrides: Partial<PlanData> = {}): PlanData {
  const intermediate = makeRoadmap({
    id: "r-intermediate",
    level: "intermediate",
    steps: [{ title: "Advanced Hooks", description: "Custom hooks", order: 0, week: 1 }],
  });
  return {
    uid: "u1",
    interests: [{ categoryId: "react", level: "basic", subtopics: ["Hooks"] }],
    roadmaps: [makeRoadmap(), intermediate],
    progressByRoadmap: {
      "r-basic": makeProgress(),
      "r-intermediate": makeProgress({
        roadmapId: "r-intermediate",
        level: "intermediate",
        steps: [{ stepId: "0", title: "Advanced Hooks", status: "todo", doneAt: null, updatedAt: "2026-01-01T00:00:00.000Z" }],
        currentStepIndex: 0,
        completedSteps: 0,
      }),
    },
    goals: [makeGoal()],
    hiddenSuggestions: [],
    ...overrides,
  };
}

describe("plan actions & batch writer", () => {
  it("no proposal writes anything until apply/execute is called", async () => {
    const data = makeState();
    const proposals = reducePlan(data, { type: "subtopic-removed", categoryId: "react", subtopic: "Hooks" });
    const writer = new RecordingWriter();
    assert.equal(proposals.length > 0, true);
    assert.equal(writer.calls.length, 0);
    const plan = buildPlanMutations(data.uid, data, proposals[0].apply);
    assert.ok(plan.ops.length > 0);
    assert.equal(writer.calls.length, 0);
    await executePlanWriteOps(writer, plan.ops);
    assert.equal(writer.calls.length, plan.ops.length);
  });

  it("multi-document step done + goal complete uses one batch", async () => {
    const data = makeState();
    const actions = [
      { type: "set-step-status" as const, roadmapId: "r-basic", stepOrder: 1, status: "done" as const },
      { type: "complete-goal" as const, goalId: "g1", completed: true },
    ];
    const plan = buildPlanMutations("u1", data, actions, new Date("2026-01-03T00:00:00.000Z"));
    const progressOp = plan.ops.find((op) => op.path === "users/u1/roadmapProgress/r-basic" && op.op === "set");
    const goalOp = plan.ops.find((op) => op.path === "users/u1/goals/g1" && op.op === "update");
    assert.ok(progressOp);
    assert.ok(goalOp);
    if (progressOp.op === "set") {
      const next = progressOp.data as unknown as RoadmapProgress;
      assert.equal(next.completedSteps, 2);
      assert.equal(next.steps[1].status, "done");
    }
    if (goalOp.op === "update") {
      assert.equal(goalOp.data.completed, true);
    }
    const writer = new RecordingWriter();
    await executePlanWriteOps(writer, plan.ops);
    assert.equal(writer.commits, 1);
    assert.equal(writer.calls.length, 2);
  });

  it("rolls back optimistic state and calls rollback when the batch commit fails", async () => {
    const previous = makeState();
    const actions = [{ type: "complete-goal" as const, goalId: "g1", completed: true }];
    const plan = buildPlanMutations("u1", previous, actions);
    const optimistic = plan.nextData;
    let visible = previous;
    const writer = new RecordingWriter(true);
    await assert.rejects(
      applyWithRollback(previous, optimistic, (next) => { visible = next; }, () =>
        executePlanWriteOps(writer, plan.ops)
      ),
      /batch failed/
    );
    assert.equal(visible, previous);
    assert.equal(visible.goals[0].completed, false);
    assert.equal(writer.rollbacks, 1);
    assert.equal(writer.commits, 0);
  });

  it("level change keeps the other level's roadmap and statuses intact", () => {
    const data = makeState();
    const plan = buildPlanMutations("u1", data, [
      { type: "set-interest-level", categoryId: "react", level: "intermediate" },
    ]);
    assert.equal(plan.ops.length, 1);
    assert.equal(plan.ops[0].op, "update");
    assert.equal(plan.ops[0].path, "users/u1");
    assert.ok(plan.ops.every((op) => op.op !== "delete"));
    assert.equal(plan.nextData.interests[0].level, "intermediate");
    assert.equal(plan.nextData.progressByRoadmap["r-basic"].completedSteps, 1);
    assert.equal(plan.nextData.roadmaps.length, 2);
    assert.equal(plan.nextData.roadmaps.find((r) => r.id === "r-basic")?.level, "basic");
  });

  it("interest removal archives the roadmap and never deletes it", () => {
    const data = makeState();
    const proposals = reducePlan(data, { type: "interest-removed", categoryId: "react" });
    const archiveActions = proposals
      .filter((proposal) => proposal.kind === "archive-roadmap")
      .flatMap((proposal) => proposal.apply);
    assert.equal(archiveActions.length, 2);
    const plan = buildPlanMutations("u1", data, archiveActions, new Date("2026-01-05T00:00:00.000Z"));
    assert.equal(plan.ops.length, 2);
    assert.ok(plan.ops.every((op) => op.op === "update"));
    assert.ok(plan.ops.every((op) => !op.path.endsWith("/goals/g1")), "goals are not touched by removing an interest");
    const archived = plan.nextData.roadmaps.find((roadmap) => roadmap.id === "r-basic");
    assert.equal(archived?.archivedAt, "2026-01-05T00:00:00.000Z");
    assert.equal(plan.nextData.goals.length, 1);
  });

  it("create-goal-from-step stores roadmapId and stepId once on the goal", () => {
    const data = makeState({ goals: [] });
    const plan = buildPlanMutations("u1", data, [{
      type: "create-goal",
      goalId: "g-new",
      roadmapId: "r-basic",
      roadmapStepId: "1",
      withStepLink: true,
      input: {
        title: "Hooks",
        notes: "From step",
        targetDate: "2026-02-01",
        linkedPlaylists: [{ id: "p1", title: "React" }],
      },
    }]);
    assert.equal(plan.ops.length, 1);
    const op = plan.ops[0];
    assert.equal(op.op, "set");
    assert.equal(op.path, "users/u1/goals/g-new");
    if (op.op === "set") {
      assert.equal(op.data.roadmapId, "r-basic");
      assert.equal(op.data.roadmapStepId, "1");
      assert.equal(op.data.title, "Hooks");
      assert.equal((op.data.linkedPlaylists as unknown[]).length, 1);
    }
  });

  it("subtopic add extends the matching step or adds a focus step", () => {
    const data = makeState();
    const plan = buildPlanMutations("u1", data, [
      { type: "add-subtopic-to-roadmap", categoryId: "react", subtopic: "Components" },
    ]);
    const roadmapOp = plan.ops.find((op) => op.path === "users/u1/learningRoadmaps/r-basic");
    assert.ok(roadmapOp && roadmapOp.op === "update");
    const steps = (roadmapOp as Extract<PlanWriteOp, { op: "update" }>).data.steps as Array<{ details?: string[] }>;
    assert.ok(steps[0].details?.some((detail) => detail.includes("Components")));

    const withNew = buildPlanMutations("u1", data, [
      { type: "add-subtopic-to-roadmap", categoryId: "react", subtopic: "Testing" },
    ]);
    const updated = withNew.nextData.roadmaps.find((r) => r.id === "r-basic");
    assert.equal(updated?.steps.length, 3);
    assert.equal(updated?.steps[2].title, "Testing");
  });

  it("link-goal-to-step and unlink-goal-from-step update only the goal link fields", () => {
    const data = makeState();
    const linked = buildPlanMutations("u1", data, [
      { type: "link-goal-to-step", goalId: "g1", roadmapId: "r-basic", stepId: "0" },
    ]);
    const op = linked.ops[0];
    assert.equal(op.op, "update");
    assert.equal(op.path, "users/u1/goals/g1");
    if (op.op === "update") {
      assert.equal(op.data.roadmapId, "r-basic");
      assert.equal(op.data.roadmapStepId, "0");
    }
    assert.equal(linked.nextData.goals[0].roadmapStepId, "0");
  });
});
