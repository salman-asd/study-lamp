import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seekPlayerTo } from "./bookmarkSeek";
import type { PlayerController } from "./playerControl";

type FakeOptions = {
  /** When false, the controller has no seekTo method. */
  withSeekTo?: boolean;
  /** When defined, the controller returns this from getCurrentTime (undefined = no method). */
  current?: number | null;
  /** Makes seekTo return false instead of true. */
  seekToFails?: boolean;
  /** Makes seekTo throw (simulates a player mid-teardown). */
  seekToThrows?: boolean;
};

function fakeController(options: FakeOptions = {}): { controller: PlayerController; seeks: number[]; deltas: number[] } {
  const seeks: number[] = [];
  const deltas: number[] = [];
  const controller: PlayerController = {
    togglePlay() { },
    seekBy(delta) { deltas.push(delta); },
    seekToFraction() { },
    changeVolume() { },
    toggleMute() { },
    toggleFullscreen() { },
    changeSpeed() { },
  };
  if (options.withSeekTo !== false) {
    controller.seekTo = (seconds) => {
      if (options.seekToThrows) throw new Error("Player is mid-teardown");
      if (options.seekToFails) return false;
      seeks.push(seconds);
      return true;
    };
  }
  if (options.current !== undefined) controller.getCurrentTime = () => options.current ?? null;
  return { controller, seeks, deltas };
}

describe("bookmarkSeek: seekPlayerTo", () => {
  it("uses seekTo when the controller supports it and records the exact second", () => {
    const { controller, seeks } = fakeController({});
    const outcome = seekPlayerTo(controller, 754.4);
    assert.deepEqual(outcome, { ok: true, fallback: false });
    assert.deepEqual(seeks, [754]);
  });
  it("falls back to seekBy(target - current) for a controller without seekTo", () => {
    const { controller, deltas } = fakeController({ current: 100, withSeekTo: false });
    const outcome = seekPlayerTo(controller, 130);
    assert.deepEqual(outcome, { ok: true, fallback: false });
    assert.deepEqual(deltas, [30]);
  });
  it("reports fallback when seekTo returns false and there is no current time", () => {
    const { controller } = fakeController({ current: null, seekToFails: true });
    assert.deepEqual(seekPlayerTo(controller, 60), { ok: false, fallback: true });
  });
  it("reports fallback for an embed player with no seek methods (Facebook / Vimeo)", () => {
    const embed: PlayerController = {
      togglePlay() { }, seekBy() { }, seekToFraction() { }, changeVolume() { }, toggleMute() { }, toggleFullscreen() { }, changeSpeed() { },
    };
    assert.deepEqual(seekPlayerTo(embed, 60), { ok: false, fallback: true });
  });
  it("reports fallback when no player is mounted or the time is invalid", () => {
    assert.deepEqual(seekPlayerTo(null, 60), { ok: false, fallback: true });
    const { controller } = fakeController({});
    assert.deepEqual(seekPlayerTo(controller, Number.NaN), { ok: false, fallback: true });
    assert.deepEqual(seekPlayerTo(controller, -5), { ok: false, fallback: true });
  });
  it("swallows a throwing controller and falls back instead of crashing the click", () => {
    const { controller } = fakeController({ seekToThrows: true, current: null });
    assert.deepEqual(seekPlayerTo(controller, 60), { ok: false, fallback: true });
  });
});
