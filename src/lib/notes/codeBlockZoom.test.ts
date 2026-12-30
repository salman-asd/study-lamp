import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CODE_ZOOM_STEPS,
  DEFAULT_CODE_FONT_SIZE,
  countLongestLineChars,
  doesCodeSizeFit,
  fitSize,
  nextSize,
  previousSize,
  zoomPercent,
} from "./codeBlockZoom";

describe("codeBlockZoom", () => {
  it("steps up and down through [8, 9, 10, 11, 12, 14, 16, 18] and clamps at bounds", () => {
    assert.deepEqual([...CODE_ZOOM_STEPS], [8, 9, 10, 11, 12, 14, 16, 18]);
    assert.equal(DEFAULT_CODE_FONT_SIZE, 14);

    let size: number = CODE_ZOOM_STEPS[0];
    const ascending = [size];
    for (let i = 0; i < CODE_ZOOM_STEPS.length; i += 1) {
      size = nextSize(size);
      ascending.push(size);
    }
    assert.deepEqual(ascending, [8, 9, 10, 11, 12, 14, 16, 18, 18]);

    let down: number = CODE_ZOOM_STEPS[CODE_ZOOM_STEPS.length - 1];
    const descending = [down];
    for (let i = 0; i < CODE_ZOOM_STEPS.length; i += 1) {
      down = previousSize(down);
      descending.push(down);
    }
    assert.deepEqual(descending, [18, 16, 14, 12, 11, 10, 9, 8, 8]);
  });

  it("formats percentages relative to the 14px default", () => {
    assert.equal(zoomPercent(14), 100);
    assert.equal(zoomPercent(8), 57);
    assert.equal(zoomPercent(18), 129);
  });

  it("counts tabs according to the rendered tab width", () => {
    assert.equal(countLongestLineChars("short\n\tindented", 8), 16);
    assert.equal(countLongestLineChars("ab\tcd", 8), 10);
    assert.equal(countLongestLineChars("\t\tx", 4), 9);
    assert.equal(countLongestLineChars(""), 0);
  });

  it("chooses the largest fitting step clamped to 8..14", () => {
    // 50 chars * 0.6 px/em = 30px per font-px. In 280px: 9px = 270px (fits), 10px = 300px (overflows).
    assert.equal(
      fitSize({ longestLineChars: 50, charWidthPerPx: 0.6, availableWidth: 280 }),
      9,
    );

    // Very short line stays capped at 14px (never zooms past default when fitting).
    assert.equal(
      fitSize({ longestLineChars: 10, charWidthPerPx: 0.6, availableWidth: 500 }),
      14,
    );

    // Very long line clamps at 8px and reports that 8px still overflows.
    assert.equal(
      fitSize({ longestLineChars: 80, charWidthPerPx: 0.6, availableWidth: 280 }),
      8,
    );
    assert.equal(
      doesCodeSizeFit({
        longestLineChars: 80,
        charWidthPerPx: 0.6,
        availableWidth: 280,
        fontSize: 8,
      }),
      false,
    );

    // Empty code defaults to 14px.
    assert.equal(
      fitSize({ longestLineChars: 0, charWidthPerPx: 0.6, availableWidth: 280 }),
      14,
    );
  });
});
