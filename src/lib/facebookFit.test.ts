import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FACEBOOK_MAX_DISPLAY_HEIGHT,
  FACEBOOK_MAX_DISPLAY_WIDTH,
  computeFacebookScale,
  facebookDisplayBox,
} from "./facebookFit";

describe("facebookDisplayBox", () => {
  it("caps the width on wide columns and follows narrow ones", () => {
    assert.equal(facebookDisplayBox({ available: 1200 }).width, FACEBOOK_MAX_DISPLAY_WIDTH);
    assert.equal(facebookDisplayBox({ available: 390 }).width, 390);
  });

  it("takes the smallest of the absolute cap, the viewport and the page max-height", () => {
    assert.equal(facebookDisplayBox({ available: 800, viewportHeight: 2000 }).height, FACEBOOK_MAX_DISPLAY_HEIGHT);
    assert.equal(facebookDisplayBox({ available: 800, viewportHeight: 500 }).height, 436);
    assert.equal(facebookDisplayBox({ available: 800, viewportHeight: 2000, maxHeight: 600 }).height, 600);
    assert.equal(facebookDisplayBox({ available: 800, viewportHeight: 100 }).height, 200);
  });
});

describe("computeFacebookScale", () => {
  it("shrinks a wide landscape drawing so its controls stay moderate", () => {
    // Drawn 850x478 in an 850px column: shown at 640 wide.
    const scale = computeFacebookScale({ available: 850, width: 850, height: 478, viewportHeight: 1000 });
    assert.equal(scale, 640 / 850);
  });

  it("fits a tall 9:16 Reel by height", () => {
    // Drawn 850x1511: height is the limit.
    const scale = computeFacebookScale({ available: 850, width: 850, height: 1511, viewportHeight: 1200 });
    assert.equal(scale, 720 / 1511);
  });

  it("leaves a phone-width video at 1:1", () => {
    assert.equal(computeFacebookScale({ available: 390, width: 390, height: 220, viewportHeight: 800 }), 1);
    assert.equal(computeFacebookScale({ available: 390, width: 390, height: 693, viewportHeight: 800 }), 1);
  });

  it("fits square and 4:5 videos in both directions", () => {
    assert.equal(computeFacebookScale({ available: 900, width: 900, height: 900, viewportHeight: 1200 }), 640 / 900);
    const portrait45 = computeFacebookScale({ available: 900, width: 900, height: 1125, viewportHeight: 1200 })!;
    assert.ok(900 * portrait45 <= 640 && 1125 * portrait45 <= 720);
  });

  it("can scale up when the column grew after the player was drawn", () => {
    assert.equal(computeFacebookScale({ available: 900, width: 400, height: 225, viewportHeight: 1000 }), 640 / 400);
  });

  it("obeys a short viewport and a page max-height", () => {
    assert.equal(computeFacebookScale({ available: 800, width: 800, height: 450, viewportHeight: 300 }), 236 / 450);
    assert.equal(computeFacebookScale({ available: 800, width: 800, height: 450, maxHeight: 300, viewportHeight: 1000 }), 300 / 450);
  });

  it("ignores zero or missing sizes", () => {
    assert.equal(computeFacebookScale({ available: 0, width: 600, height: 400 }), null);
    assert.equal(computeFacebookScale({ available: 600, width: 0, height: 400 }), null);
    assert.equal(computeFacebookScale({ available: 600, width: 600, height: 0 }), null);
    assert.equal(computeFacebookScale({ available: Number.NaN, width: 600, height: 400 }), null);
  });
});
