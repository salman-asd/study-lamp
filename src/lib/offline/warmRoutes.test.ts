import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildWarmList,
  shouldAutoWarm,
} from "./warmRoutes";

describe("warmRoutes pure helpers", () => {
  it("dedupes routes, strips hashes, skips /api and //, and respects maxTotal", () => {
    assert.deepEqual(
      buildWarmList(
        ["/dashboard", "/notes#top", "/api/health", "/dashboard"],
        ["/notes", "/goals", "//evil.com", "/__\/auth/handler", "/roadmap"],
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
});
