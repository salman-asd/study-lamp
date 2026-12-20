import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isInPlaceDropRange, resolveHorizontalImageAlign } from "./imageAlign";

describe("image horizontal drag alignment", () => {
  const rect = { left: 100, width: 600 };

  it("maps left third and clamped negative offsets to left", () => {
    assert.equal(resolveHorizontalImageAlign(50, rect), "left");
    assert.equal(resolveHorizontalImageAlign(100, rect), "left");
    assert.equal(resolveHorizontalImageAlign(300, rect), "left"); // ratio 0.333
  });

  it("maps middle third to center", () => {
    assert.equal(resolveHorizontalImageAlign(304, rect), "center"); // ratio 0.34
    assert.equal(resolveHorizontalImageAlign(400, rect), "center"); // ratio 0.5
    assert.equal(resolveHorizontalImageAlign(496, rect), "center"); // ratio 0.66
  });

  it("maps right third and overflow offsets to right", () => {
    assert.equal(resolveHorizontalImageAlign(497, rect), "right");
    assert.equal(resolveHorizontalImageAlign(700, rect), "right");
    assert.equal(resolveHorizontalImageAlign(850, rect), "right");
  });

  it("falls back to left on degenerate container dimensions", () => {
    assert.equal(resolveHorizontalImageAlign(250, { left: 100, width: 0 }), "left");
    assert.equal(resolveHorizontalImageAlign(Number.NaN, rect), "left");
  });

  it("detects in-place drops vs moves to another document position", () => {
    const source = { from: 12, to: 13 };
    assert.equal(isInPlaceDropRange(12, source), true);
    assert.equal(isInPlaceDropRange(13, source), true);
    assert.equal(isInPlaceDropRange(5, source), false);
    assert.equal(isInPlaceDropRange(14, source), false);
    assert.equal(isInPlaceDropRange(12, null), false);
  });
});
