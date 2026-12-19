import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { getRoadmapReferenceBySlug } from "./developerRoadmap";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubRoadmapFetch() {
  let requested = 0;
  globalThis.fetch = (async () => {
    requested += 1;
    return new Response(
      JSON.stringify({
        title: { page: "Frontend Developer", card: "Frontend" },
        description: "Frontend reference",
        nodes: [
          {
            id: "n-html",
            type: "topic",
            position: { x: 10, y: 20 },
            measured: { width: 180, height: 40 },
            data: { label: "HTML" },
          },
          {
            id: "n-accessibility",
            type: "subtopic",
            position: { x: 10, y: 80 },
            measured: { width: 180, height: 40 },
            data: { label: "Accessibility" },
          },
          {
            id: "n-connector",
            type: "vertical",
            position: { x: 100, y: 100 },
            data: {},
          },
        ],
        edges: [{ id: "e1", source: "n-html", target: "n-accessibility" }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;
  return { requests: () => requested };
}

describe("getRoadmapReferenceBySlug", () => {
  it("resolves an explicit slug and returns the normalized graph and concepts", async () => {
    const spy = stubRoadmapFetch();
    const reference = await getRoadmapReferenceBySlug("frontend");
    assert.ok(reference);
    assert.equal(reference?.match.slug, "frontend");
    assert.equal(reference?.graph.source, "roadmap.sh");
    assert.equal(reference?.graph.title, "Frontend Developer");
    assert.equal(reference?.graph.nodes.length, 3);
    assert.deepEqual(reference?.concepts, ["HTML", "Accessibility"]);
    assert.equal(spy.requests(), 1);

    // Second call is served from the in-memory cache.
    await getRoadmapReferenceBySlug("frontend");
    assert.equal(spy.requests(), 1);
  });

  it("returns null for an unknown slug and never fetches", async () => {
    const spy = stubRoadmapFetch();
    assert.equal(await getRoadmapReferenceBySlug("not-a-real-roadmap"), null);
    assert.equal(await getRoadmapReferenceBySlug(""), null);
    assert.equal(spy.requests(), 0);
  });
});
