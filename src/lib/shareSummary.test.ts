import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { summarizeShareBadge } from "@/lib/shareSummary";

const now = new Date("2026-01-01T00:00:00Z").getTime();
const future = new Date(now + 60_000);
const past = new Date(now - 60_000);

describe("summarizeShareBadge", () => {
  it("is not shared when there is no share or no live access", () => {
    assert.deepEqual(summarizeShareBadge(null, now), { shared: false, linkLive: false, people: 0, label: "Shared" });
    assert.equal(summarizeShareBadge({ linkEnabled: false, linkExpiresAt: null, peopleCount: 0 }, now).shared, false);
  });

  it("labels a live link only", () => {
    const result = summarizeShareBadge({ linkEnabled: true, linkExpiresAt: null, peopleCount: 0 }, now);
    assert.equal(result.shared, true);
    assert.equal(result.label, "Shared · Link");
  });

  it("labels one person", () => {
    const result = summarizeShareBadge({ linkEnabled: false, linkExpiresAt: null, peopleCount: 1 }, now);
    assert.equal(result.shared, true);
    assert.equal(result.label, "Shared · 1 person");
  });

  it("labels several people", () => {
    const result = summarizeShareBadge({ linkEnabled: false, linkExpiresAt: null, peopleCount: 3 }, now);
    assert.equal(result.label, "Shared · 3 people");
  });

  it("labels a live link plus people", () => {
    const result = summarizeShareBadge({ linkEnabled: true, linkExpiresAt: future, peopleCount: 3 }, now);
    assert.equal(result.linkLive, true);
    assert.equal(result.label, "Shared · Link + 3 people");
  });

  it("hides an expired link with no people", () => {
    const result = summarizeShareBadge({ linkEnabled: true, linkExpiresAt: past, peopleCount: 0 }, now);
    assert.equal(result.shared, false);
    assert.equal(result.label, "Shared");
  });

  it("still shows people when the link is expired", () => {
    const result = summarizeShareBadge({ linkEnabled: true, linkExpiresAt: past, peopleCount: 2 }, now);
    assert.equal(result.shared, true);
    assert.equal(result.linkLive, false);
    assert.equal(result.label, "Shared · 2 people");
  });
});
