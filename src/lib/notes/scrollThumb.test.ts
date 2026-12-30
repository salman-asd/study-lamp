import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_MIN_SCROLL_THUMB,
  computeScrollThumb,
  computeScrollTopFromThumbDelta,
} from "./scrollThumb";

describe("computeScrollThumb", () => {
  it("returns null when the note fits without scrolling", () => {
    assert.equal(
      computeScrollThumb({
        scrollTop: 0,
        scrollHeight: 600,
        clientHeight: 600,
        topInset: 96,
      }),
      null,
    );
    assert.equal(
      computeScrollThumb({
        scrollTop: 0,
        scrollHeight: 420,
        clientHeight: 600,
        topInset: 96,
      }),
      null,
    );
  });

  it("starts the track at topInset and reaches clientHeight at the bottom", () => {
    const topPos = computeScrollThumb({
      scrollTop: 0,
      scrollHeight: 2000,
      clientHeight: 600,
      topInset: 100,
    });
    assert.ok(topPos);
    assert.equal(topPos.top, 100);
    // track = 500; 500 * 600 / 2000 = 150
    assert.equal(topPos.height, 150);

    const bottomPos = computeScrollThumb({
      scrollTop: 1400,
      scrollHeight: 2000,
      clientHeight: 600,
      topInset: 100,
    });
    assert.ok(bottomPos);
    assert.equal(bottomPos.height, 150);
    assert.equal(bottomPos.top, 450);
    assert.equal(bottomPos.top + bottomPos.height, 600);
  });

  it("enforces minThumb for very long notes while keeping bottom alignment", () => {
    const pos = computeScrollThumb({
      scrollTop: 19400,
      scrollHeight: 20000,
      clientHeight: 600,
      topInset: 48,
    });
    assert.ok(pos);
    assert.equal(pos.height, DEFAULT_MIN_SCROLL_THUMB);
    assert.equal(pos.top + pos.height, 600);
  });

  it("clamps negative and past-end scrollTop for iOS overscroll bounce", () => {
    const bouncedTop = computeScrollThumb({
      scrollTop: -64,
      scrollHeight: 2000,
      clientHeight: 600,
      topInset: 88,
    });
    assert.ok(bouncedTop);
    assert.equal(bouncedTop.top, 88);

    const bouncedBottom = computeScrollThumb({
      scrollTop: 1520,
      scrollHeight: 2000,
      clientHeight: 600,
      topInset: 88,
    });
    assert.ok(bouncedBottom);
    assert.equal(bouncedBottom.top + bouncedBottom.height, 600);
  });

  it("clamps thumb height to track when track is smaller than minThumb, and returns null if track <= 0", () => {
    const tinyTrack = computeScrollThumb({
      scrollTop: 500,
      scrollHeight: 2000,
      clientHeight: 120,
      topInset: 100,
      minThumb: 32,
    });
    assert.ok(tinyTrack);
    assert.equal(tinyTrack.height, 20);
    assert.equal(tinyTrack.top, 100);

    const zeroTrack = computeScrollThumb({
      scrollTop: 0,
      scrollHeight: 2000,
      clientHeight: 100,
      topInset: 100,
    });
    assert.equal(zeroTrack, null);
  });

  it("maps pointer drag delta to scrollTop reaching both ends", () => {
    const toBottom = computeScrollTopFromThumbDelta({
      startScrollTop: 0,
      deltaY: 400,
      scrollHeight: 2000,
      clientHeight: 600,
      topInset: 100,
    });
    assert.equal(toBottom, 1400);

    const toTop = computeScrollTopFromThumbDelta({
      startScrollTop: 1400,
      deltaY: -400,
      scrollHeight: 2000,
      clientHeight: 600,
      topInset: 100,
    });
    assert.equal(toTop, 0);
  });
});
