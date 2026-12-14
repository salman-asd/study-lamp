import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildWatchLink, detectMobileOS } from "./youtubeLink";

const fallbackHref = "https://vimeo.com/1";

describe("detectMobileOS", () => {
  it("recognises Android, iPhone, iPad-as-Mac and desktop", () => {
    assert.equal(detectMobileOS("Mozilla/5.0 (Linux; Android 14)"), "android");
    assert.equal(detectMobileOS("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)"), "ios");
    assert.equal(detectMobileOS("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 5), "ios");
    assert.equal(detectMobileOS("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 0), "other");
  });
});

describe("buildWatchLink", () => {
  it("keeps the original link for non-YouTube videos", () => {
    assert.deepEqual(buildWatchLink({ fallbackHref, os: "android" }), { href: fallbackHref, newTab: true });
  });
  it("uses an intent URL with a web fallback on Android", () => {
    const link = buildWatchLink({ fallbackHref, youtubeVideoId: "dQw4w9WgXcQ", startSeconds: 61.7, os: "android" });
    assert.equal(link.newTab, false);
    assert.ok(link.href.startsWith("intent://www.youtube.com/watch?v=dQw4w9WgXcQ&t=61s#Intent;"));
    assert.ok(link.href.includes("S.browser_fallback_url=https%3A%2F%2F"));
  });
  it("uses the https link on iOS and desktop", () => {
    for (const os of ["ios", "other"] as const) {
      assert.equal(
        buildWatchLink({ fallbackHref, youtubeVideoId: "dQw4w9WgXcQ", os }).href,
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      );
    }
  });
  it("ignores a malformed id", () => {
    assert.equal(buildWatchLink({ fallbackHref, youtubeVideoId: "a;end", os: "android" }).href, fallbackHref);
  });
});
