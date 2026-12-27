import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildModuleReadinessRows,
  buildWarmList,
  getInitialWarmChecklist,
  isRouteReady,
  mapWarmChecklistItems,
  shouldAutoWarm,
} from "./warmRoutes";

describe("warmRoutes pure helpers", () => {
  it("dedupes routes, strips hashes, skips /api and //, and respects maxTotal", () => {
    assert.deepEqual(
      buildWarmList(
        ["/dashboard", "/notes#top", "/api/health", "/dashboard"],
        ["/notes", "/goals", "//evil.com", "/__/auth/handler", "/roadmap"],
        4,
      ),
      ["/dashboard", "/notes", "/goals", "/roadmap"],
    );
  });

  it("skips auto warm-up when offline, saveData, metered, or warmed recently", () => {
    const now = 100 * 60 * 60 * 1_000;
    assert.equal(shouldAutoWarm({ online: false, lastWarmAt: null, now, saveData: false, metered: false }), false);
    assert.equal(shouldAutoWarm({ online: true, lastWarmAt: null, now, saveData: true, metered: false }), false);
    assert.equal(shouldAutoWarm({ online: true, lastWarmAt: null, now, saveData: false, metered: true }), false);
    assert.equal(shouldAutoWarm({ online: true, lastWarmAt: now - 1_000, now, saveData: false, metered: false }), false);
    assert.equal(shouldAutoWarm({ online: true, lastWarmAt: now - 25 * 60 * 60 * 1_000, now, saveData: false, metered: false }), true);
    assert.equal(shouldAutoWarm({ online: true, lastWarmAt: null, now, saveData: false, metered: false }), true);
  });

  it("maps readiness honestly from measured HTML and cached chunk counts", () => {
    assert.equal(isRouteReady({ html: true, chunksFound: 5, chunksCached: 5 }), true);
    assert.equal(isRouteReady({ html: true, chunksFound: 5, chunksCached: 4 }), false);
    assert.equal(isRouteReady({ html: false, chunksFound: 5, chunksCached: 5 }), false);
    assert.equal(isRouteReady({ html: true, chunksFound: 0, chunksCached: 0 }), false);
    assert.equal(isRouteReady(undefined), false);

    const items = mapWarmChecklistItems({
      "/dashboard": { html: true, chunksFound: 3, chunksCached: 3 },
      "/bookmarks": { html: true, chunksFound: 2, chunksCached: 2 },
      "/goals": { html: true, chunksFound: 3, chunksCached: 1 },
    });
    const dash = items.find((i) => i.route === "/dashboard");
    const saved = items.find((i) => i.route === "/bookmarks");
    const goals = items.find((i) => i.route === "/goals");
    const notes = items.find((i) => i.route === "/notes");
    assert.equal(dash?.ok, true);
    assert.equal(saved?.ok, true);
    assert.equal(goals?.ok, false);
    assert.equal(notes?.ok, false);
  });

  it("derives honest per-module readiness rows including notes and pinned files counts", () => {
    const baseChecklist = getInitialWarmChecklist().map((item) => ({
      ...item,
      ok: true,
      html: true,
      chunksFound: 4,
      chunksCached: 4,
    }));

    const inactive = buildModuleReadinessRows({
      swActive: false,
      checklist: baseChecklist,
      cachedNoteCount: 5,
      totalNoteCount: 5,
      pinnedCount: 2,
    });
    assert.ok(inactive.every((row) => row.status === "not_ready" && row.statusLabel === "Not ready"));

    const active = buildModuleReadinessRows({
      swActive: true,
      checklist: baseChecklist,
      cachedNoteCount: 3,
      totalNoteCount: 10,
      pinnedCount: 0,
    });
    const notesRow = active.find((r) => r.route === "/notes");
    const materialsRow = active.find((r) => r.route === "/study-materials");
    const savedRow = active.find((r) => r.route === "/bookmarks");
    assert.equal(notesRow?.status, "partly");
    assert.ok(notesRow?.label.includes("3 of 10 on device"));
    assert.equal(materialsRow?.status, "partly");
    assert.ok(materialsRow?.label.includes("0 pinned"));
    assert.equal(savedRow?.status, "ready");
  });
});
