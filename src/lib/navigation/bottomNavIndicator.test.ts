import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bottomNavItems } from "./navConfig";
import {
  getIndicatorDirection,
  isPlainLeftClick,
  resolveVisualIndex,
  shouldAnimateIndicator,
} from "./bottomNavIndicator";

describe("bottomNavIndicator", () => {
  it("resolves visual index from pendingHref first, then pathname, else -1", () => {
    assert.equal(
      resolveVisualIndex({
        pathname: "/dashboard",
        pendingHref: "/bookmarks",
        items: bottomNavItems,
      }),
      5,
    );
    assert.equal(
      resolveVisualIndex({
        pathname: "/playlists/pl-1",
        pendingHref: null,
        items: bottomNavItems,
      }),
      1,
    );
    assert.equal(
      resolveVisualIndex({
        pathname: "/settings",
        pendingHref: null,
        items: bottomNavItems,
      }),
      -1,
    );
    // Ignores unknown pendingHref and falls back to pathname.
    assert.equal(
      resolveVisualIndex({
        pathname: "/notes",
        pendingHref: "/settings",
        items: bottomNavItems,
      }),
      4,
    );
  });

  it("computes indicator direction (left, right, none)", () => {
    assert.equal(getIndicatorDirection(0, 3), "right");
    assert.equal(getIndicatorDirection(4, 1), "left");
    assert.equal(getIndicatorDirection(2, 2), "none");
    assert.equal(getIndicatorDirection(-1, 2), "none");
    assert.equal(getIndicatorDirection(2, -1), "none");
  });

  it("animates only when switching between two valid bar items without reduced motion or resize", () => {
    assert.equal(
      shouldAnimateIndicator({ prevIndex: 0, nextIndex: 2, reducedMotion: false }),
      true,
    );
    // First load or returning from a route outside the bar.
    assert.equal(
      shouldAnimateIndicator({ prevIndex: -1, nextIndex: 2, reducedMotion: false }),
      false,
    );
    // Navigating to a route outside the bar fades out in place.
    assert.equal(
      shouldAnimateIndicator({ prevIndex: 2, nextIndex: -1, reducedMotion: false }),
      false,
    );
    // Same tab.
    assert.equal(
      shouldAnimateIndicator({ prevIndex: 2, nextIndex: 2, reducedMotion: false }),
      false,
    );
    // Reduced motion and resize suppress sliding.
    assert.equal(
      shouldAnimateIndicator({ prevIndex: 0, nextIndex: 2, reducedMotion: true }),
      false,
    );
    assert.equal(
      shouldAnimateIndicator({
        prevIndex: 0,
        nextIndex: 2,
        reducedMotion: false,
        isResize: true,
      }),
      false,
    );
  });

  it("detects plain unmodified left clicks only", () => {
    assert.equal(
      isPlainLeftClick({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }),
      true,
    );
    assert.equal(
      isPlainLeftClick({ button: 1, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }),
      false,
    );
    assert.equal(
      isPlainLeftClick({ button: 0, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }),
      false,
    );
    assert.equal(
      isPlainLeftClick({ button: 0, metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }),
      false,
    );
    assert.equal(
      isPlainLeftClick({ button: 0, metaKey: false, ctrlKey: false, shiftKey: true, altKey: false }),
      false,
    );
  });
});
