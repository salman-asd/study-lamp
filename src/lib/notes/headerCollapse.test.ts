import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nextCompactState } from "./headerCollapse";

describe("nextCompactState", () => {
  it("collapses when scrolling down past 64px", () => {
    assert.equal(nextCompactState({ prev: false, scrollTop: 65, delta: 20 }), true);
    assert.equal(nextCompactState({ prev: false, scrollTop: 200, delta: 10 }), true);
  });

  it("stays expanded near the top even while scrolling down", () => {
    assert.equal(nextCompactState({ prev: false, scrollTop: 64, delta: 20 }), false);
    assert.equal(nextCompactState({ prev: true, scrollTop: 10, delta: 20 }), false);
  });

  it("restores when scrolling up", () => {
    assert.equal(nextCompactState({ prev: true, scrollTop: 300, delta: -12 }), false);
  });

  it("ignores tiny scroll deltas inside the hysteresis band", () => {
    assert.equal(nextCompactState({ prev: false, scrollTop: 200, delta: 4 }), false);
    assert.equal(nextCompactState({ prev: true, scrollTop: 200, delta: -4 }), true);
  });

  it("never collapses while pinned, even scrolling down", () => {
    assert.equal(nextCompactState({ prev: false, scrollTop: 500, delta: 50, pinned: true }), false);
    assert.equal(nextCompactState({ prev: true, scrollTop: 500, delta: 50, pinned: true }), false);
  });

  it("keeps the previous state for non-finite values", () => {
    assert.equal(nextCompactState({ prev: true, scrollTop: 200, delta: Number.NaN }), true);
    assert.equal(nextCompactState({ prev: true, scrollTop: Number.NaN, delta: 50 }), false);
  });
});
