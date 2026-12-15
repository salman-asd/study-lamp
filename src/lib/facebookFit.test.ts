import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clampFacebookWidth, computeFacebookScale } from "./facebookFit";

describe("computeFacebookScale", () => {
  it("never upscales above 1 when there is more room than the player width", () => {
    const scale = computeFacebookScale({ available: 900, width: 500, height: 300, viewportHeight: 900 });
    assert.equal(scale, 1);
  });

  it("shrinks when the available width is narrower than the player", () => {
    const scale = computeFacebookScale({ available: 300, width: 600, height: 300, viewportHeight: 900 });
    assert.equal(scale, 0.5);
  });

  it("shrinks when the viewport is short", () => {
    const scale = computeFacebookScale({ available: 600, width: 600, height: 700, viewportHeight: 500 });
    assert.equal(scale, Math.max(200, 500 - 64) / 700);
  });

  it("obeys a page max-height", () => {
    const scale = computeFacebookScale({ available: 600, width: 600, height: 800, maxHeight: 400, viewportHeight: 1200 });
    assert.equal(scale, 0.5);
  });

  it("ignores zero or missing sizes", () => {
    assert.equal(computeFacebookScale({ available: 0, width: 600, height: 400 }), null);
    assert.equal(computeFacebookScale({ available: 600, width: 0, height: 400 }), null);
    assert.equal(computeFacebookScale({ available: 600, width: 600, height: 0 }), null);
    assert.equal(computeFacebookScale({ available: Number.NaN, width: 600, height: 400 }), null);
  });
});

describe("clampFacebookWidth", () => {
  it("clamps the plugin width to Facebook's supported range", () => {
    assert.equal(clampFacebookWidth(100), 220);
    assert.equal(clampFacebookWidth(390.4), 390);
    assert.equal(clampFacebookWidth(1200), 750);
    assert.equal(clampFacebookWidth(Number.NaN), 220);
  });
});
