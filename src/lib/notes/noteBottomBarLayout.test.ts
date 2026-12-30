import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeNewMenuCenterX, getNoteBottomBarItems } from "./noteBottomBarLayout";

describe("noteBottomBarLayout", () => {
  it("orders items as Notes, Replace, New, Read, Menu and omits Replace when absent", () => {
    const withReplace = getNoteBottomBarItems(true);
    assert.deepEqual(withReplace, ["notes", "replace", "new", "read", "menu"]);
    assert.equal(withReplace.length, 5);

    const withoutReplace = getNoteBottomBarItems(false);
    assert.deepEqual(withoutReplace, ["notes", "new", "read", "menu"]);
    assert.equal(withoutReplace.length, 4);
  });

  it("anchors the New popup above New rather than the screen center, clamping to viewport edges", () => {
    // 4-column bar at 360px: New is in column 2 (centered around ~139px, not 180px).
    const center4 = computeNewMenuCenterX({
      buttonLeft: 98,
      buttonWidth: 82,
      menuWidth: 160,
      viewportWidth: 360,
    });
    assert.equal(center4, 139);

    // 5-column bar at 430px: New is in column 3 (centered around 215px).
    const center5 = computeNewMenuCenterX({
      buttonLeft: 175,
      buttonWidth: 80,
      menuWidth: 160,
      viewportWidth: 430,
    });
    assert.equal(center5, 215);

    // Narrow 320px viewport with wide menu: clamped so left edge >= 16px.
    const clampedLeft = computeNewMenuCenterX({
      buttonLeft: 60,
      buttonWidth: 60,
      menuWidth: 240,
      viewportWidth: 320,
    });
    assert.equal(clampedLeft, 136); // 16 + 240 / 2
  });
});
