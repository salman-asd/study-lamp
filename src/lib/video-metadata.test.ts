import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fallbackTitleFromVideoUrl, summarizeVideoMetadata } from "./video-metadata";

describe("video-metadata helpers", () => {
  it("falls back to clean hostname when offline or metadata unavailable", () => {
    assert.equal(fallbackTitleFromVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "youtube.com");
    assert.equal(fallbackTitleFromVideoUrl("https://vimeo.com/123456"), "vimeo.com");
    assert.equal(fallbackTitleFromVideoUrl("not a url"), "Untitled video");
    assert.equal(fallbackTitleFromVideoUrl("   "), "Untitled video");
  });

  it("summarizes video metadata with sensible defaults", () => {
    const empty = summarizeVideoMetadata("https://www.youtube.com/watch?v=dQw4w9WgXcQ", null);
    assert.equal(empty.title, "Untitled video");
    assert.equal(empty.externalVideoId, "dQw4w9WgXcQ");
    assert.equal(empty.platform, "youtube");
  });
});
