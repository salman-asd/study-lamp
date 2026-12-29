import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CHROME_HIDE_AFTER,
  CHROME_SHOW_AFTER,
  CHROME_TOP_ZONE,
  initialChromeScrollState,
  isKeyboardHeightDelta,
  nextChromeScrollState,
  type ChromeScrollState,
} from "./chromeVisibility";

const PAGE = { maxScroll: 2000 };

function run(
  points: Array<number | [scrollTop: number, maxScroll?: number]>,
  initial?: ChromeScrollState,
): ChromeScrollState {
  let state = initial ?? initialChromeScrollState(0);
  for (const point of points) {
    const scrollTop = Array.isArray(point) ? point[0] : point;
    const maxScroll = Array.isArray(point) ? (point[1] ?? PAGE.maxScroll) : PAGE.maxScroll;
    state = nextChromeScrollState(state, { scrollTop, maxScroll });
  }
  return state;
}

/** Put the reducer just below the top zone, visible, with no direction history. */
function atRest(scrollTop = 60): ChromeScrollState {
  return { visible: true, lastScrollTop: scrollTop, direction: 0, distance: 0 };
}

describe("nextChromeScrollState", () => {
  it("starts visible and stays visible while scrolling up", () => {
    const state = run([20, 10, 5]);
    assert.equal(state.visible, true);
  });

  it("stays visible within the top zone even on a fast downward jump", () => {
    const state = run([CHROME_TOP_ZONE - 1]);
    assert.equal(state.visible, true);
  });

  it("hides after 24 px of downward movement in one direction", () => {
    const before = run([50 + CHROME_HIDE_AFTER - 1], atRest(50));
    assert.equal(before.visible, true);

    const state = nextChromeScrollState(atRest(50), { scrollTop: 50 + CHROME_HIDE_AFTER, maxScroll: PAGE.maxScroll });
    assert.equal(state.visible, false);
  });

  it("accumulates slow downward-only scrolling across events", () => {
    const state = run([0, 47]);
    assert.equal(state.visible, true);

    let next = nextChromeScrollState(state, { scrollTop: 57, maxScroll: PAGE.maxScroll });
    assert.equal(next.visible, true);
    next = nextChromeScrollState(next, { scrollTop: 67, maxScroll: PAGE.maxScroll });
    assert.equal(next.visible, true);
    next = nextChromeScrollState(next, { scrollTop: 78, maxScroll: PAGE.maxScroll });
    assert.equal(next.visible, false);
  });

  it("does not flicker on back-and-forth jitter", () => {
    const points = [60, 74, 66, 80, 71, 86, 77, 90];
    const state = run(points, atRest(60));
    assert.equal(state.visible, true);
  });

  it("shows after 12 px of upward movement once hidden", () => {
    const hidden = run([90], atRest(60));
    assert.equal(hidden.visible, false);

    let state = nextChromeScrollState(hidden, { scrollTop: 90 - 5, maxScroll: PAGE.maxScroll });
    assert.equal(state.visible, false);

    state = nextChromeScrollState(state, { scrollTop: 90 - CHROME_SHOW_AFTER, maxScroll: PAGE.maxScroll });
    assert.equal(state.visible, true);
  });

  it("ignores an upward reversal that is shorter than the show threshold", () => {
    const hidden = run([90], atRest(60));
    assert.equal(hidden.visible, false);
    const state = run([84, 88, 82], hidden);
    assert.equal(state.visible, false);
  });

  it("leaves state untouched when scrolling stops", () => {
    const state = atRest(100);
    assert.equal(nextChromeScrollState(state, { scrollTop: 100, maxScroll: PAGE.maxScroll }), state);
  });

  it("never hides on short pages with under 180 px of scroll range", () => {
    const state = run(
      [
        [40, 179],
        [80, 179],
        [140, 179],
        [179, 179],
      ],
      initialChromeScrollState(0),
    );
    assert.equal(state.visible, true);
  });

  it("always shows again near the top even if previously hidden", () => {
    const hidden = run([200], atRest(60));
    assert.equal(hidden.visible, false);
    const state = nextChromeScrollState(hidden, { scrollTop: 10, maxScroll: PAGE.maxScroll });
    assert.equal(state.visible, true);
    assert.equal(state.direction, 0);
  });

  it("clamps rubber-band overscroll before comparing", () => {
    // Pulling below zero is the top: stays/show visible.
    assert.equal(run([-40], atRest(20)).visible, true);

    // Pulling past the bottom while hidden is still the same clamped position.
    const hidden = run([2000], atRest(60));
    assert.equal(hidden.visible, false);
    const overscroll = nextChromeScrollState(hidden, { scrollTop: 2075, maxScroll: PAGE.maxScroll });
    assert.equal(overscroll, hidden);
  });

  it("resets to visible on a route change via the initial state", () => {
    const hidden = run([200], atRest(60));
    assert.equal(hidden.visible, false);
    const reset = initialChromeScrollState(150);
    assert.deepEqual(reset, { visible: true, lastScrollTop: 150, direction: 0, distance: 0 });
  });
});

describe("isKeyboardHeightDelta", () => {
  it("treats a visual viewport shrink over 150 px as an open keyboard", () => {
    assert.equal(isKeyboardHeightDelta(800, 650), false);
    assert.equal(isKeyboardHeightDelta(800, 649), true);
  });
});
