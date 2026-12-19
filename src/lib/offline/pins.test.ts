import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPinCacheKey,
  canFitUnderCap,
  isQuotaExceededError,
  resolveSourceDecision,
  selectRecentToTrim,
  type PinRecord,
} from "./pins";

function makePin(overrides: Partial<PinRecord> & { docId: string }): PinRecord {
  return {
    uid: "u1",
    title: overrides.docId,
    fileType: "pdf",
    size: 100,
    rev: "r1",
    pinnedAt: 1,
    lastOpenedAt: 1,
    source: "recent",
    ...overrides,
  };
}

describe("offline pins pure helpers", () => {
  it("builds cache keys without signed URLs", () => {
    const key = buildPinCacheKey("https://app.example", "doc 1", "rev/2");
    assert.equal(key, "https://app.example/__pin/doc%201/rev%2F2");
    assert.ok(!key.includes("token"));
    assert.ok(!key.includes("signature"));
    assert.ok(!key.includes("drive"));
  });

  it("trims oldest recent pins first and never trims manual pins", () => {
    const records: PinRecord[] = [
      makePin({ docId: "manual-1", source: "manual", lastOpenedAt: 1, size: 300 }),
      makePin({ docId: "r-old", source: "recent", lastOpenedAt: 2, size: 100 }),
      makePin({ docId: "r-mid", source: "recent", lastOpenedAt: 3, size: 100 }),
      makePin({ docId: "r-new", source: "recent", lastOpenedAt: 4, size: 100 }),
    ];
    const trim = selectRecentToTrim(records, 550, 100);
    assert.deepEqual(trim.map((r) => r.docId), ["r-old", "r-mid"]);

    const manualOnly: PinRecord[] = [
      makePin({ docId: "manual-1", source: "manual", size: 500 }),
    ];
    const fit = canFitUnderCap({ records: manualOnly, incomingBytes: 100, capBytes: 550 });
    assert.equal(fit.fits, false);
    assert.equal(fit.wouldTrim.length, 0);
  });

  it("resolves source preference for offline, unchanged rev, and newer rev", () => {
    const pin = makePin({ docId: "d1", rev: "r1" });
    assert.deepEqual(resolveSourceDecision({ pin: null, online: false, currentRev: "r1" }), {
      source: "network",
      updateAvailable: false,
    });
    assert.deepEqual(resolveSourceDecision({ pin, online: false, currentRev: "r2" }), {
      source: "pin",
      updateAvailable: false,
    });
    assert.deepEqual(resolveSourceDecision({ pin, online: true, currentRev: "r1" }), {
      source: "pin",
      updateAvailable: false,
    });
    assert.deepEqual(resolveSourceDecision({ pin, online: true, currentRev: "r2" }), {
      source: "network",
      updateAvailable: true,
    });
  });

  it("detects QuotaExceededError cleanly", () => {
    assert.equal(isQuotaExceededError(Object.assign(new Error("full"), { name: "QuotaExceededError" })), true);
    assert.equal(isQuotaExceededError(new Error("other")), false);
    assert.equal(isQuotaExceededError(null), false);
  });
});
