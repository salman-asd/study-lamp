import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseDynamicRouteFromUrl, resolveRouteParam } from "./offlineRouter";

describe("offlineRouter dynamic route parser", () => {
  it("parses path-style dynamic routes for notes, study-materials, video, and playlists", () => {
    assert.deepEqual(parseDynamicRouteFromUrl("/notes/page-123"), { section: "notes", id: "page-123" });
    assert.deepEqual(parseDynamicRouteFromUrl("/study-materials/doc-42"), { section: "study-materials", id: "doc-42" });
    assert.deepEqual(parseDynamicRouteFromUrl("/video/vid-7"), { section: "video", id: "vid-7" });
    assert.deepEqual(parseDynamicRouteFromUrl("/playlists/pl-9"), { section: "playlists", id: "pl-9" });
    assert.deepEqual(parseDynamicRouteFromUrl("/playlists/pl-9/vid-3"), {
      section: "playlist-video",
      id: "pl-9",
      secondaryId: "vid-3",
    });
  });

  it("supports query-style /notes?p=<id> fallback URLs and ignores __shell and /playlists/import", () => {
    assert.deepEqual(parseDynamicRouteFromUrl("/notes", "?p=note-abc"), { section: "notes", id: "note-abc" });
    assert.equal(parseDynamicRouteFromUrl("/notes/__shell"), null);
    assert.equal(parseDynamicRouteFromUrl("/study-materials/__shell"), null);
    assert.equal(parseDynamicRouteFromUrl("/playlists/import"), null);
    assert.equal(parseDynamicRouteFromUrl("/notes"), null);
  });

  it("prefers parsed client URL param when server param is __shell", () => {
    assert.equal(resolveRouteParam("__shell", "doc-42"), "doc-42");
    assert.equal(resolveRouteParam("doc-99", "doc-42"), "doc-99");
    assert.equal(resolveRouteParam(undefined, "doc-42"), "doc-42");
  });
});
