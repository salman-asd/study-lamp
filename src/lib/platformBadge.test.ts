import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getPlatformBadge } from "./platformBadge";

describe("getPlatformBadge", () => {
  it("maps each platform to the right badge key and label", () => {
    assert.deepEqual(
      { key: getPlatformBadge("youtube").key, name: getPlatformBadge("youtube").name, actionLabel: getPlatformBadge("youtube").actionLabel },
      { key: "youtube", name: "YouTube", actionLabel: "Watch on YouTube" },
    );
    assert.equal(getPlatformBadge("facebook").key, "facebook");
    assert.equal(getPlatformBadge("facebook").actionLabel, "Watch on Facebook");
    assert.equal(getPlatformBadge("vimeo").key, "vimeo");
    assert.equal(getPlatformBadge("google_drive").key, "drive");
  });

  it("maps youtube-shorts to YouTube", () => {
    const shorts = getPlatformBadge("youtube-shorts");
    const youtube = getPlatformBadge("youtube");
    assert.equal(shorts.key, youtube.key);
    assert.equal(shorts.actionLabel, youtube.actionLabel);
  });

  it("maps unknown and undefined platforms to the generic link badge", () => {
    for (const platform of ["generic", undefined, null] as const) {
      const info = getPlatformBadge(platform);
      assert.equal(info.key, "link");
      assert.equal(info.name, "Original video");
    }
  });

  it("never puts the word undefined in any badge text", () => {
    for (const platform of ["youtube", "youtube-shorts", "facebook", "vimeo", "google_drive", "generic", null, undefined] as const) {
      const info = getPlatformBadge(platform);
      for (const value of [info.name, info.actionLabel, info.toneClass]) {
        assert.ok(!/undefined/i.test(value), `unexpected undefined in "${value}"`);
      }
    }
  });

  it("uses brand tones only on the matching platform", () => {
    assert.match(getPlatformBadge("youtube").toneClass, /bg-red-600/);
    assert.match(getPlatformBadge("facebook").toneClass, /1877F2/);
  });
});
