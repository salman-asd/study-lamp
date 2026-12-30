import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_CODE_HEIGHT,
  MIN_CODE_HEIGHT,
  MIN_CODE_WIDTH,
  clampCodeHeight,
  clampCodeWidth,
  isPointInScrollbarTrack,
  parseCodeBlockDimension,
} from "./codeBlockLayout";

describe("codeBlockLayout", () => {
  it("parses and clamps stored dimensions while ignoring invalid or empty values", () => {
    assert.equal(parseCodeBlockDimension(null, MIN_CODE_WIDTH, 1600), null);
    assert.equal(parseCodeBlockDimension("", MIN_CODE_HEIGHT, MAX_CODE_HEIGHT), null);
    assert.equal(parseCodeBlockDimension("0", MIN_CODE_HEIGHT, MAX_CODE_HEIGHT), null);
    assert.equal(parseCodeBlockDimension("-10", MIN_CODE_HEIGHT, MAX_CODE_HEIGHT), null);
    assert.equal(parseCodeBlockDimension("480.6", MIN_CODE_WIDTH, 1600), 481);
    assert.equal(parseCodeBlockDimension("40", MIN_CODE_HEIGHT, MAX_CODE_HEIGHT), MIN_CODE_HEIGHT);
    assert.equal(parseCodeBlockDimension("9999", MIN_CODE_HEIGHT, MAX_CODE_HEIGHT), MAX_CODE_HEIGHT);
  });

  it("clamps width to container bounds and height to valid bounds", () => {
    assert.equal(clampCodeWidth(100, 700), MIN_CODE_WIDTH);
    assert.equal(clampCodeWidth(900, 700), 700);
    assert.equal(clampCodeWidth(450, 700), 450);

    assert.equal(clampCodeHeight(20), MIN_CODE_HEIGHT);
    assert.equal(clampCodeHeight(5000), MAX_CODE_HEIGHT);
    assert.equal(clampCodeHeight(240.4), 240);
  });

  it("detects pointer hits inside horizontal or vertical code-block scrollbars", () => {
    const metrics = {
      rectLeft: 100,
      rectTop: 200,
      rectRight: 500,
      rectBottom: 380,
      clientLeft: 0,
      clientTop: 0,
      clientWidth: 400,
      clientHeight: 170,
      scrollWidth: 720,
      scrollHeight: 170,
    };
    // Inside bottom 10px horizontal scrollbar track
    assert.equal(isPointInScrollbarTrack(220, 374, metrics), true);
    // Inside code body
    assert.equal(isPointInScrollbarTrack(220, 300, metrics), false);
    // Outside rect
    assert.equal(isPointInScrollbarTrack(220, 390, metrics), false);
    // Not horizontally scrollable -> bottom region is content, not scrollbar
    assert.equal(isPointInScrollbarTrack(220, 374, { ...metrics, scrollWidth: 400 }), false);
    // Vertical scrollbar on right edge
    assert.equal(
      isPointInScrollbarTrack(495, 250, { ...metrics, clientWidth: 390, scrollHeight: 400 }),
      true,
    );
  });
});
