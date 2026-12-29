import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CHROME_SHORT_PAGE,
  CHROME_SNAP_DURATION_MS,
  CHROME_TRAVEL_DISTANCE,
  chromeSnapTarget,
  easeChromeSnap,
  initialChromeScrollState,
  interpolateChromeSnap,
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

describe("nextChromeScrollState", () => {
  it("tracks slow scrolling linearly over 96 px", () => {
    let state = initialChromeScrollState(0);

    state = nextChromeScrollState(state, { scrollTop: 24, maxScroll: PAGE.maxScroll });
    assert.equal(state.progress, 0.25);

    state = nextChromeScrollState(state, { scrollTop: 48, maxScroll: PAGE.maxScroll });
    assert.equal(state.progress, 0.5);

    state = nextChromeScrollState(state, { scrollTop: 72, maxScroll: PAGE.maxScroll });
    assert.equal(state.progress, 0.75);

    state = nextChromeScrollState(state, { scrollTop: CHROME_TRAVEL_DISTANCE, maxScroll: PAGE.maxScroll });
    assert.equal(state.progress, 1);

    // Further slow scrolling clamps at 1.
    state = nextChromeScrollState(state, { scrollTop: 140, maxScroll: PAGE.maxScroll });
    assert.equal(state.progress, 1);
  });

  it("clamps fast flings down and up to [0, 1]", () => {
    const flungDown = run([600]);
    assert.equal(flungDown.progress, 1);
    assert.equal(flungDown.lastScrollTop, 600);

    const flungUp = nextChromeScrollState(flungDown, { scrollTop: 200, maxScroll: PAGE.maxScroll });
    assert.equal(flungUp.progress, 0);
    assert.equal(flungUp.lastScrollTop, 200);
  });

  it("reveals immediately on upward reversal anywhere on the page and tracks further reversals", () => {
    const hidden = run([800]);
    assert.equal(hidden.progress, 1);

    // Even a 6 px upward scroll begins revealing immediately.
    let state = nextChromeScrollState(hidden, { scrollTop: 794, maxScroll: PAGE.maxScroll });
    assert.ok(Math.abs(state.progress - 90 / 96) < 1e-9);

    // Continuing up 42 px more reaches 48/96 = 0.5.
    state = nextChromeScrollState(state, { scrollTop: 752, maxScroll: PAGE.maxScroll });
    assert.equal(state.progress, 0.5);

    // Reversing down 24 px immediately increases progress by 0.25.
    state = nextChromeScrollState(state, { scrollTop: 776, maxScroll: PAGE.maxScroll });
    assert.equal(state.progress, 0.75);

    // Reversing up 72 px reaches 0.
    state = nextChromeScrollState(state, { scrollTop: 704, maxScroll: PAGE.maxScroll });
    assert.equal(state.progress, 0);
  });

  it("caps progress at scrollTop / 96 near the top", () => {
    // Even if previously hidden before a jump or scroll-state adjustment near the top,
    // progress can never exceed scrollTop / 96.
    const fromTop = nextChromeScrollState(
      { progress: 1, lastScrollTop: 48 },
      { scrollTop: 48, maxScroll: PAGE.maxScroll },
    );
    assert.equal(fromTop.progress, 0.5);

    const closer = nextChromeScrollState(
      { progress: 0.9, lastScrollTop: 24 },
      { scrollTop: 24, maxScroll: PAGE.maxScroll },
    );
    assert.equal(closer.progress, 0.25);

    const atZero = nextChromeScrollState(
      { progress: 0.5, lastScrollTop: 10 },
      { scrollTop: 0, maxScroll: PAGE.maxScroll },
    );
    assert.equal(atZero.progress, 0);
  });

  it("never hides on short pages with under 180 px of scroll range", () => {
    const shortMax = CHROME_SHORT_PAGE - 1;
    const state = run(
      [
        [40, shortMax],
        [96, shortMax],
        [150, shortMax],
        [shortMax, shortMax],
      ],
      initialChromeScrollState(0),
    );
    assert.equal(state.progress, 0);
  });

  it("clamps rubber-band overscroll at both top and bottom", () => {
    // Negative scrollTop at top clamps to 0.
    const topOverscroll = run([-40], { progress: 0.25, lastScrollTop: 24 });
    assert.equal(topOverscroll.progress, 0);
    assert.equal(topOverscroll.lastScrollTop, 0);

    // Overscrolling past maxScroll keeps progress at 1, and bouncing back does not reveal bars.
    const atBottom = run([2000]);
    assert.equal(atBottom.progress, 1);
    const pastBottom = nextChromeScrollState(atBottom, { scrollTop: 2075, maxScroll: PAGE.maxScroll });
    assert.equal(pastBottom, atBottom);
    const rebound = nextChromeScrollState(pastBottom, { scrollTop: 2000, maxScroll: PAGE.maxScroll });
    assert.equal(rebound.progress, 1);
  });

  it("returns the same state reference when clamped scroll position is unchanged", () => {
    const state = { progress: 0.5, lastScrollTop: 200 };
    assert.equal(nextChromeScrollState(state, { scrollTop: 200, maxScroll: PAGE.maxScroll }), state);
  });

  it("resets to progress 0 on route change via initial state", () => {
    const reset = initialChromeScrollState(150);
    assert.deepEqual(reset, { progress: 0, lastScrollTop: 150 });
  });
});

describe("chromeSnapTarget and interpolateChromeSnap", () => {
  it("snaps both ways around 0.5 once clear of the top", () => {
    assert.equal(chromeSnapTarget({ progress: 0.49, lastScrollTop: 300 }, { scrollTop: 300, maxScroll: PAGE.maxScroll }), 0);
    assert.equal(chromeSnapTarget({ progress: 0.5, lastScrollTop: 300 }, { scrollTop: 300, maxScroll: PAGE.maxScroll }), 1);
    assert.equal(chromeSnapTarget({ progress: 0.85, lastScrollTop: 300 }, { scrollTop: 300, maxScroll: PAGE.maxScroll }), 1);
  });

  it("always snaps to 0 near the top or on short pages", () => {
    // Near the top (scrollTop < 96), even progress >= 0.5 snaps back to 0.
    assert.equal(
      chromeSnapTarget({ progress: 0.75, lastScrollTop: 72 }, { scrollTop: 72, maxScroll: PAGE.maxScroll }),
      0,
    );
    assert.equal(
      chromeSnapTarget({ progress: 0.99, lastScrollTop: 95 }, { scrollTop: 95, maxScroll: PAGE.maxScroll }),
      0,
    );
    assert.equal(
      chromeSnapTarget({ progress: 0.99, lastScrollTop: 96 }, { scrollTop: 96, maxScroll: PAGE.maxScroll }),
      1,
    );
    // Short page always snaps to 0.
    assert.equal(
      chromeSnapTarget({ progress: 0.8, lastScrollTop: 150 }, { scrollTop: 150, maxScroll: CHROME_SHORT_PAGE - 1 }),
      0,
    );
  });

  it("interpolates snap smoothly with cubic-bezier(0.22, 1, 0.36, 1) over 240 ms", () => {
    assert.equal(easeChromeSnap(0), 0);
    assert.equal(easeChromeSnap(1), 1);
    // Fast ease-out curve reaches well past 0.5 by t = 0.5.
    assert.ok(easeChromeSnap(0.5) > 0.8);

    // Snapping to 1
    assert.equal(interpolateChromeSnap(0.5, 1, 0), 0.5);
    const midToOne = interpolateChromeSnap(0.5, 1, CHROME_SNAP_DURATION_MS / 2);
    assert.ok(midToOne > 0.9 && midToOne < 1);
    assert.equal(interpolateChromeSnap(0.5, 1, CHROME_SNAP_DURATION_MS), 1);

    // Snapping to 0
    assert.equal(interpolateChromeSnap(0.4, 0, 0), 0.4);
    const midToZero = interpolateChromeSnap(0.4, 0, CHROME_SNAP_DURATION_MS / 2);
    assert.ok(midToZero > 0 && midToZero < 0.1);
    assert.equal(interpolateChromeSnap(0.4, 0, CHROME_SNAP_DURATION_MS), 0);

    // Reduced motion / zero duration switches immediately.
    assert.equal(interpolateChromeSnap(0.4, 1, 0, 0), 1);
    assert.equal(interpolateChromeSnap(0.6, 0, 0, 0), 0);
  });
});

describe("isKeyboardHeightDelta", () => {
  it("treats a visual viewport shrink over 150 px as an open keyboard", () => {
    assert.equal(isKeyboardHeightDelta(800, 650), false);
    assert.equal(isKeyboardHeightDelta(800, 649), true);
  });
});
