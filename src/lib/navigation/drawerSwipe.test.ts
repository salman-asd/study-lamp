import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clampDrawerSwipeOffset,
  computeDrawerBackdropOpacity,
  shouldCloseDrawerOnSwipe,
} from "./drawerSwipe";

describe("drawerSwipe", () => {
  it("clamps rightwards drags to 0 and keeps leftwards offsets negative", () => {
    assert.equal(clampDrawerSwipeOffset(40), 0);
    assert.equal(clampDrawerSwipeOffset(0), 0);
    assert.equal(clampDrawerSwipeOffset(-120), -120);
  });

  it("scales backdrop opacity linearly across the drawer width", () => {
    assert.equal(computeDrawerBackdropOpacity(0, 288), 1);
    assert.equal(computeDrawerBackdropOpacity(-144, 288), 0.5);
    assert.equal(computeDrawerBackdropOpacity(-288, 288), 0);
    assert.equal(computeDrawerBackdropOpacity(-400, 288), 0);
  });

  it("closes when swiped past 35% of width or flicked left fast", () => {
    assert.equal(
      shouldCloseDrawerOnSwipe({ offsetPx: -110, widthPx: 288, velocityPxPerMs: -0.1 }),
      true,
    );
    assert.equal(
      shouldCloseDrawerOnSwipe({ offsetPx: -40, widthPx: 288, velocityPxPerMs: -0.6 }),
      true,
    );
    assert.equal(
      shouldCloseDrawerOnSwipe({ offsetPx: -40, widthPx: 288, velocityPxPerMs: -0.1 }),
      false,
    );
    assert.equal(
      shouldCloseDrawerOnSwipe({ offsetPx: -4, widthPx: 288, velocityPxPerMs: -0.9 }),
      false,
    );
  });
});
