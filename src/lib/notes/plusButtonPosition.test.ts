import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  COMPACT_TAP_SIZE,
  COMPACT_VISIBLE_SIZE,
  DESKTOP_BUTTON_SIZE,
  computePlusButtonPosition,
  intersectRects,
  rectsOverlap,
} from "./plusButtonPosition";

describe("plusButtonPosition", () => {
  const desktopArea = { left: 260, top: 96, right: 1200, bottom: 720 };

  it("places the 24px button in the left gutter on desktop without overlapping text or markers", () => {
    const pos = computePlusButtonPosition({
      mode: "desktop",
      line: { top: 200, bottom: 228 },
      blockBounds: { left: 320, right: 1000 },
      visibleArea: desktopArea,
    });
    assert.ok(pos);
    assert.equal(pos.visibleSize, DESKTOP_BUTTON_SIZE);
    assert.equal(pos.tapSize, DESKTOP_BUTTON_SIZE);
    assert.equal(pos.left, 320 - 24 - 8);
    assert.equal(pos.top, 202);
    assert.ok(pos.left + pos.visibleSize <= 320);
    assert.equal(pos.preferUpward, false);
  });

  it("hides instead of clamping when the empty line scrolls above the sticky toolbar or below the status bar/keyboard", () => {
    const aboveToolbar = computePlusButtonPosition({
      mode: "desktop",
      line: { top: 76, bottom: 104 }, // center 90 -> top 78 < 96
      blockBounds: { left: 320, right: 1000 },
      visibleArea: desktopArea,
    });
    assert.equal(aboveToolbar, null);

    const belowStatusBar = computePlusButtonPosition({
      mode: "desktop",
      line: { top: 704, bottom: 732 }, // center 718 -> bottom 730 > 720
      blockBounds: { left: 320, right: 1000 },
      visibleArea: desktopArea,
    });
    assert.equal(belowStatusBar, null);
  });

  it("places a 32px visible / 44px tap button at the right end on compact/touch viewports (320px and 390px)", () => {
    // 320px phone: .note-column padding-inline 16px (1rem); current empty p has margin-right 44px (2.75rem) -> p ends at 260
    const phone320 = computePlusButtonPosition({
      mode: "compact",
      line: { top: 180, bottom: 208 },
      blockBounds: { left: 16, right: 260 },
      visibleArea: { left: 0, top: 88, right: 320, bottom: 560 },
    });
    assert.ok(phone320);
    assert.equal(phone320.visibleSize, COMPACT_VISIBLE_SIZE);
    assert.equal(phone320.tapSize, COMPACT_TAP_SIZE);
    assert.equal(phone320.visibleLeft, 264);
    assert.equal(phone320.left, 258);
    assert.ok(phone320.visibleLeft > 260, "must not cover text or placeholder");
    assert.ok(phone320.visibleLeft + phone320.visibleSize <= 318);
    assert.ok(phone320.left >= 0 && phone320.left + phone320.tapSize <= 320);

    // 390px phone: 390 - 16 - 44 = 330
    const phone390 = computePlusButtonPosition({
      mode: "compact",
      line: { top: 180, bottom: 208 },
      blockBounds: { left: 16, right: 330 },
      visibleArea: { left: 0, top: 88, right: 390, bottom: 700 },
    });
    assert.ok(phone390);
    assert.equal(phone390.visibleLeft, 334);
    assert.ok(phone390.left + phone390.tapSize <= 390);
  });

  it("places the button inside an empty callout line at 320px using the paragraph's own right edge", () => {
    // 320px phone: 16px column padding + 1px border + 16px callout right padding + 44px p.is-empty margin-right -> p ends at 243
    const calloutLine = computePlusButtonPosition({
      mode: "compact",
      line: { top: 180, bottom: 208 },
      blockBounds: { left: 59, right: 243 },
      visibleArea: { left: 0, top: 88, right: 320, bottom: 560 },
    });
    assert.ok(calloutLine);
    assert.equal(calloutLine.visibleLeft, 247);
    assert.equal(calloutLine.left, 241);
    assert.ok(calloutLine.visibleLeft + calloutLine.visibleSize <= 318);
    assert.ok(calloutLine.left >= 0 && calloutLine.left + calloutLine.tapSize <= 320);

    // Widening right to the callout wrapper edge (320 - 16 = 304) would push the button off-screen and hide it.
    const widened = computePlusButtonPosition({
      mode: "compact",
      line: { top: 180, bottom: 208 },
      blockBounds: { left: 16, right: 304 },
      visibleArea: { left: 0, top: 88, right: 320, bottom: 560 },
    });
    assert.equal(widened, null);
  });

  it("hides when overlapping floating toolbars or mobile nav/fab", () => {
    const blocked = computePlusButtonPosition({
      mode: "desktop",
      line: { top: 200, bottom: 228 },
      blockBounds: { left: 320, right: 1000 },
      visibleArea: desktopArea,
      obstacles: [{ left: 280, top: 190, right: 420, bottom: 230 }],
    });
    assert.equal(blocked, null);
  });

  it("opens upward when there is no room below and more room above", () => {
    const nearBottom = computePlusButtonPosition({
      mode: "desktop",
      line: { top: 640, bottom: 668 },
      blockBounds: { left: 320, right: 1000 },
      visibleArea: desktopArea,
    });
    assert.ok(nearBottom);
    assert.equal(nearBottom.preferUpward, true);
  });

  it("computes rect intersections and overlaps accurately", () => {
    const r = intersectRects([
      { left: 0, top: 50, right: 400, bottom: 800 },
      { left: 10, top: 100, right: 390, bottom: 600 },
    ]);
    assert.deepEqual(r, { left: 10, top: 100, right: 390, bottom: 600 });
    assert.equal(
      rectsOverlap({ left: 0, top: 0, right: 20, bottom: 20 }, { left: 20, top: 0, right: 40, bottom: 20 }),
      false,
    );
    assert.equal(
      rectsOverlap({ left: 0, top: 0, right: 21, bottom: 20 }, { left: 20, top: 0, right: 40, bottom: 20 }),
      true,
    );
  });
});
