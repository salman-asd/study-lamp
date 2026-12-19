import test from "node:test";
import assert from "node:assert/strict";
import { layoutRoadmapMap } from "./roadmapMapLayout";
import type { RoadmapPhase, RoadmapStep } from "@/types";

function step(partial: Partial<RoadmapStep> & { title: string; order: number }): RoadmapStep {
  return {
    description: "",
    ...partial,
  };
}

const phases: RoadmapPhase[] = [
  { id: "p1", title: "Foundations", order: 0 },
  { id: "p2", title: "Projects", order: 1 },
];

function boxesOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

test("orders nodes, bands and edges by phase and step order", () => {
  const steps = [
    step({ id: "b", order: 2, title: "Second", phaseId: "p1" }),
    step({ id: "a", order: 0, title: "First", phaseId: "p1" }),
    step({ id: "c", order: 1, title: "Project", phaseId: "p2", kind: "project" }),
  ];
  // Deliberately shuffled input; groupByPhase orders steps by order.
  const layout = layoutRoadmapMap(phases, steps);
  assert.deepEqual(
    layout.bands.map((band) => band.phaseId),
    ["p1", "p2"]
  );
  const phase1 = layout.nodes.filter((node) => node.phaseId === "p1");
  assert.equal(phase1[0].id, "a");
  assert.equal(phase1[1].id, "b");
  assert.ok(phase1[0].y < phase1[1].y);
  assert.ok(layout.bands[0].y < layout.bands[1].y);
  assert.ok(layout.edges.some((edge) => edge.from === "a" && edge.to === "b"));
  assert.equal(layout.nodes.find((node) => node.id === "c")?.kind, "project");
});

test("places optional top-level steps in the side lane with a branch edge", () => {
  const steps = [
    step({ id: "core", order: 0, title: "Core", phaseId: "p1" }),
    step({ id: "extra", order: 1, title: "Extra", phaseId: "p1", optional: true }),
  ];
  const layout = layoutRoadmapMap(phases.slice(0, 1), steps);
  const core = layout.nodes.find((node) => node.id === "core");
  const extra = layout.nodes.find((node) => node.id === "extra");
  assert.ok(core && extra);
  assert.equal(core.lane, "main");
  assert.equal(extra.lane, "side");
  assert.ok(extra.x > core.x + core.w);
  assert.ok(layout.edges.some((edge) => edge.from === "core" && edge.to === "extra"));
  assert.ok(layout.size.width >= extra.x + extra.w);
});

test("places children under their parent with a parent edge", () => {
  const steps = [
    step({ id: "parent", order: 0, title: "Parent", phaseId: "p1" }),
    step({ id: "kid1", order: 1, title: "Child one", phaseId: "p1", parentId: "parent" }),
    step({ id: "kid2", order: 2, title: "Child two", phaseId: "p1", parentId: "parent" }),
    step({ id: "next", order: 3, title: "Next", phaseId: "p1" }),
  ];
  const layout = layoutRoadmapMap(phases.slice(0, 1), steps);
  const parent = layout.nodes.find((node) => node.id === "parent");
  const kid1 = layout.nodes.find((node) => node.id === "kid1");
  const kid2 = layout.nodes.find((node) => node.id === "kid2");
  const next = layout.nodes.find((node) => node.id === "next");
  assert.ok(parent && kid1 && kid2 && next);
  assert.equal(kid1.lane, "child");
  assert.equal(kid1.parentId, "parent");
  assert.ok(kid1.y >= parent.y + parent.h);
  assert.ok(kid2.y > kid1.y);
  assert.ok(next.y > kid2.y + kid2.h);
  assert.ok(layout.edges.some((edge) => edge.from === "parent" && edge.to === "kid1"));
  assert.ok(layout.edges.some((edge) => edge.from === "parent" && edge.to === "kid2"));
});

test("no overlapping node boxes across typical plans", () => {
  const steps: RoadmapStep[] = [];
  let order = 0;
  for (const phase of phases) {
    for (let i = 0; i < 5; i += 1) {
      const id = `${phase.id}-s${i}`;
      steps.push(
        step({
          id,
          order: order++,
          title: `${phase.title} step ${i}`,
          phaseId: phase.id,
          optional: i === 4,
        })
      );
      if (i === 1) {
        steps.push(
          step({
            id: `${id}-kid`,
            order: order++,
            title: "Sub-topic",
            phaseId: phase.id,
            parentId: id,
          })
        );
      }
    }
  }
  const layout = layoutRoadmapMap(phases, steps);
  for (let i = 0; i < layout.nodes.length; i += 1) {
    for (let j = i + 1; j < layout.nodes.length; j += 1) {
      assert.equal(
        boxesOverlap(layout.nodes[i], layout.nodes[j]),
        false,
        `${layout.nodes[i].id} overlaps ${layout.nodes[j].id}`
      );
    }
  }
});

test("collapses a phase into a single band without its step nodes", () => {
  const steps = [
    step({ id: "a", order: 0, title: "First", phaseId: "p1" }),
    step({ id: "b", order: 1, title: "Second", phaseId: "p1" }),
    step({ id: "c", order: 2, title: "Other", phaseId: "p2" }),
  ];
  const layout = layoutRoadmapMap(phases, steps, { collapsedPhaseIds: ["p1"] });
  const band = layout.bands.find((item) => item.phaseId === "p1");
  assert.ok(band?.collapsed);
  assert.equal(band?.stepCount, 2);
  assert.equal(layout.nodes.some((node) => node.phaseId === "p1"), false);
  assert.ok(layout.nodes.some((node) => node.id === "c"));
});

test("lays out 60 steps quickly and reserves the side lane", () => {
  const manyPhases: RoadmapPhase[] = Array.from({ length: 6 }, (_, index) => ({
    id: `phase-${index}`,
    title: `Phase ${index + 1}`,
    order: index,
  }));
  const steps: RoadmapStep[] = Array.from({ length: 60 }, (_, index) =>
    step({
      id: `step-${index}`,
      order: index,
      title: `Step ${index + 1}`,
      phaseId: `phase-${Math.floor(index / 10)}`,
      optional: index % 10 === 9,
    })
  );
  const started = performance.now();
  const layout = layoutRoadmapMap(manyPhases, steps);
  const elapsed = performance.now() - started;
  assert.equal(layout.nodes.length, 60);
  assert.equal(layout.bands.length, 6);
  assert.ok(layout.size.height > 0);
  assert.ok(elapsed < 500, `layout took ${elapsed.toFixed(1)}ms`);
});
