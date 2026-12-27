import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clampZoom, fitScale, frameGeometry } from "./fitScale";

describe("fit scale", () => {
  it("shrinks wide content and never enlarges", () => {
    assert.equal(fitScale(410, 820), 0.5);
    assert.equal(fitScale(1200, 820), 1);
    assert.equal(fitScale(0, 820), 1);
  });
  it("sizes a frame so the whole page width is visible at 100%", () => {
    const geometry = frameGeometry({ width: 410, height: 600 }, 820, 100);
    assert.deepEqual(geometry, { scale: 0.5, width: 820, height: 1200 });
  });
  it("fills the box for adaptive content and zooms it", () => {
    assert.deepEqual(frameGeometry({ width: 800, height: 600 }, 0, 200), { scale: 2, width: 400, height: 300 });
  });
  it("clamps zoom", () => {
    assert.equal(clampZoom(10), 50);
    assert.equal(clampZoom(999), 300);
    assert.equal(clampZoom(NaN), 100);
  });
});
