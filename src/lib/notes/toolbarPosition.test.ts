import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  clampFloatingPosition,
  isNoteToolbarPosition,
  resolveToolbarPosition,
} from "./toolbarPosition";

describe("note selection toolbar placement", () => {
  it("auto docks at the bottom on coarse pointers and floats on fine pointers", () => {
    assert.equal(resolveToolbarPosition("auto", true), "bottom");
    assert.equal(resolveToolbarPosition("auto", false), "floating");
  });

  it("explicit positions are respected on both pointer types", () => {
    assert.equal(resolveToolbarPosition("top", true), "top");
    assert.equal(resolveToolbarPosition("floating", true), "floating");
    assert.equal(resolveToolbarPosition("bottom", false), "bottom");
  });

  it("validates stored preference values", () => {
    assert.equal(isNoteToolbarPosition("auto"), true);
    assert.equal(isNoteToolbarPosition("floating"), true);
    assert.equal(isNoteToolbarPosition("sideways"), false);
    assert.equal(isNoteToolbarPosition(null), false);
  });

  it("clamps a dragged toolbar inside the visible viewport", () => {
    const bar = { width: 200, height: 40 };
    const viewport = { left: 0, top: 0, width: 360, height: 640 };
    assert.deepEqual(clampFloatingPosition({ x: -50, y: 900 }, bar, viewport), { x: 8, y: 592 });
    assert.deepEqual(clampFloatingPosition({ x: 400, y: -10 }, bar, viewport), { x: 152, y: 8 });
    assert.deepEqual(clampFloatingPosition({ x: 80, y: 200 }, bar, viewport), { x: 80, y: 200 });
  });

  it("respects visualViewport offset when the keyboard shifts the viewport", () => {
    const bar = { width: 200, height: 40 };
    const viewport = { left: 0, top: 120, width: 360, height: 300 };
    assert.deepEqual(clampFloatingPosition({ x: 100, y: 50 }, bar, viewport), { x: 100, y: 128 });
    assert.deepEqual(clampFloatingPosition({ x: 100, y: 500 }, bar, viewport), { x: 100, y: 372 });
  });
});
