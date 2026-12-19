import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { categoryDisplayName, cleanupLinkStepRefs, linkStepPatch, linksForStep, resolveLinkStep, stepRefFor } from "./linkStepRef";
import type { LearningRoadmap } from "@/types";

const roadmap = {
  id: "rm1",
  categoryId: "react",
  level: "basic",
  steps: [
    { id: "step0001", title: "Hooks", description: "", order: 0 },
    { id: "step0002", title: "State", description: "", order: 1 },
  ],
  adoptedFromTemplateAt: null,
  createdAt: null,
  updatedAt: null,
} as LearningRoadmap;

const legacyRoadmap = {
  ...roadmap,
  id: "rm-legacy",
  steps: [{ title: "Old step", description: "", order: 3 }],
} as LearningRoadmap;

describe("linkStepRef: stepRefFor", () => {
  it("prefers the step id and falls back to the legacy order", () => {
    assert.equal(stepRefFor({ id: "step0001", order: 0 }), "step0001");
    assert.equal(stepRefFor({ order: 3 }), "3");
  });
});

describe("linkStepRef: resolveLinkStep", () => {
  it("resolves the step by id and builds a roadmap deep link", () => {
    const ref = resolveLinkStep({ roadmapId: "rm1", stepId: "step0002" }, [roadmap]);
    assert.equal(ref?.step.title, "State");
    assert.equal(ref?.href, "/roadmap?step=step0002");
  });
  it("resolves a legacy step linked by its order", () => {
    const ref = resolveLinkStep({ roadmapId: "rm-legacy", stepId: "3" }, [legacyRoadmap]);
    assert.equal(ref?.step.title, "Old step");
    assert.equal(ref?.href, "/roadmap?step=3");
  });
  it("resolves the roadmap display name from category names, falling back to a humanized id", () => {
    const named = resolveLinkStep({ roadmapId: "rm1", stepId: "step0002" }, [roadmap], { react: "React" });
    assert.equal(named?.roadmapLabel, "React");
    const slug = { ...roadmap, id: "rm2", categoryId: "web-development" } as LearningRoadmap;
    assert.equal(resolveLinkStep({ roadmapId: "rm2", stepId: "step0001" }, [slug])?.roadmapLabel, "Web Development");
    assert.equal(categoryDisplayName("react"), "React");
    assert.equal(categoryDisplayName("react", new Map([["react", "React.js"]])), "React.js");
    assert.equal(categoryDisplayName(""), "Roadmap");
  });
  it("returns null when the roadmap or step no longer exists (chip disappears, no error)", () => {
    assert.equal(resolveLinkStep({ roadmapId: "gone", stepId: "step0001" }, [roadmap]), null);
    assert.equal(resolveLinkStep({ roadmapId: "rm1", stepId: "missing" }, [roadmap]), null);
    assert.equal(resolveLinkStep({ roadmapId: null, stepId: null }, [roadmap]), null);
    assert.equal(resolveLinkStep({ roadmapId: "rm1", stepId: "" }, [roadmap]), null);
  });
});

describe("linkStepRef: linksForStep", () => {
  const links = [
    { id: "a", roadmapId: "rm1", stepId: "step0001" },
    { id: "b", roadmapId: "rm1", stepId: "step0002" },
    { id: "c", roadmapId: "other", stepId: "step0001" },
    { id: "d", roadmapId: null, stepId: null },
  ];
  it("returns only the links attached to that roadmap + step", () => {
    assert.deepEqual(linksForStep(links, "rm1", { id: "step0001", order: 0 }).map((item) => item.id), ["a"]);
    assert.deepEqual(linksForStep(links, "rm1", { id: "step0002", order: 1 }).map((item) => item.id), ["b"]);
  });
  it("matches a legacy link stored as the step order", () => {
    assert.deepEqual(linksForStep([{ id: "x", roadmapId: "rm-legacy", stepId: "3" }], "rm-legacy", { order: 3 }).map((item) => item.id), ["x"]);
  });
  it("is empty for a missing roadmap or step", () => {
    assert.deepEqual(linksForStep(links, null, { id: "step0001", order: 0 }), []);
    assert.deepEqual(linksForStep(links, "rm1", null), []);
  });
});

describe("linkStepRef: linkStepPatch", () => {
  it("builds the update patch stored on the link", () => {
    assert.deepEqual(linkStepPatch("rm1", { id: "step0001", order: 0 }), { roadmapId: "rm1", stepId: "step0001" });
  });
});

describe("linkStepRef: cleanupLinkStepRefs (BK7)", () => {
  it("clears only the dangling stepId and never drops links", () => {
    const links = [
      { id: "ok", roadmapId: "rm1", stepId: "step0001" },
      { id: "missing-step", roadmapId: "rm1", stepId: "gone" },
      { id: "missing-roadmap", roadmapId: "gone-rm", stepId: "step0001" },
      { id: "no-ref", roadmapId: null, stepId: null },
    ];
    const result = cleanupLinkStepRefs(links, [roadmap]);
    assert.equal(result.links.length, 4);
    assert.deepEqual(result.updates, [
      { id: "missing-step", stepId: null },
      { id: "missing-roadmap", stepId: null },
    ]);
    assert.equal(result.links[0].stepId, "step0001");
    assert.equal(result.links[1].stepId, null);
    assert.equal(result.links[1].roadmapId, "rm1");
    assert.equal(result.links[2].stepId, null);
  });

  it("returns no updates when every step still exists", () => {
    const result = cleanupLinkStepRefs([{ id: "ok", roadmapId: "rm1", stepId: "step0002" }], [roadmap]);
    assert.deepEqual(result.updates, []);
    assert.equal(result.links[0].stepId, "step0002");
  });
});
