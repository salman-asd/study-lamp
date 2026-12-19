import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyNodeStatus,
  diagramNodeProgress,
  MAX_NODE_STATUSES,
  normalizeNodeStatuses,
  pruneNodeStatuses,
} from "./roadmapNodes";

describe("roadmapNodes: normalizeNodeStatuses", () => {
  it("keeps only valid statuses and non-empty ids", () => {
    assert.deepEqual(
      normalizeNodeStatuses({ a: "done", b: "bogus", "": "done", c: "learning" }),
      { a: "done", c: "learning" },
    );
    assert.deepEqual(normalizeNodeStatuses(null), {});
  });

  it("caps stored ids at 200", () => {
    const input: Record<string, string> = {};
    for (let i = 0; i < 220; i += 1) input[`n${i}`] = "todo";
    assert.equal(Object.keys(normalizeNodeStatuses(input)).length, MAX_NODE_STATUSES);
  });
});

describe("roadmapNodes: applyNodeStatus", () => {
  it("updates an existing node and adds a new one", () => {
    const start = { a: "todo" as const };
    assert.deepEqual(applyNodeStatus(start, "a", "done"), { a: "done" });
    assert.deepEqual(applyNodeStatus(start, "b", "learning"), { a: "todo", b: "learning" });
  });

  it("never mutates its input", () => {
    const start = { a: "todo" as const };
    applyNodeStatus(start, "a", "done");
    assert.equal(start.a, "todo");
  });

  it("evicts the oldest entry when adding past the cap", () => {
    const start: Record<string, "todo"> = {};
    for (let i = 0; i < MAX_NODE_STATUSES; i += 1) start[`n${i}`] = "todo";
    const next = applyNodeStatus(start, "new", "done");
    assert.equal(Object.keys(next).length, MAX_NODE_STATUSES);
    assert.equal(next.new, "done");
    assert.equal(next.n0, undefined);
    assert.equal(next.n1, "todo");
  });
});

describe("roadmapNodes: pruneNodeStatuses", () => {
  it("drops ids missing from a changed reference graph", () => {
    const result = pruneNodeStatuses({ a: "done", gone: "learning", b: "skipped" }, ["a", "b"]);
    assert.deepEqual(result, { a: "done", b: "skipped" });
  });
});

describe("roadmapNodes: diagramNodeProgress", () => {
  it("computes whole-diagram done percent", () => {
    assert.deepEqual(diagramNodeProgress(["a", "b", "c", "d"], { a: "done", b: "done", c: "learning" }), {
      done: 2,
      total: 4,
      percent: 50,
    });
    assert.equal(diagramNodeProgress([], {}).percent, 0);
  });
});
