import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  KB,
  LIMITS,
  estimateEnvelopeBytes,
  planPageStorage,
  type DriveStatus,
  type LargePref,
} from "./pageStorage";

const plan = (input: {
  storedBytes: number;
  chars: number;
  driveStatus: DriveStatus;
  pref: LargePref;
  current?: "inline" | "drive";
}) =>
  planPageStorage({
    storedBytes: input.storedBytes,
    chars: input.chars,
    driveStatus: input.driveStatus,
    pref: input.pref,
    current: input.current ?? "inline",
  });

describe("note storage planner", () => {
  it("uses stored bytes, not raw JSON, for the inline threshold", () => {
    assert.equal(plan({ storedBytes: LIMITS.inline, chars: 10_000, driveStatus: "connected", pref: "ask" }), "inline");
    assert.equal(plan({ storedBytes: LIMITS.inline + 1, chars: 10_000, driveStatus: "connected", pref: "ask" }), "hint");
    assert.equal(plan({ storedBytes: LIMITS.hint, chars: 10_000, driveStatus: "connected", pref: "ask" }), "hint");
    assert.equal(plan({ storedBytes: LIMITS.hint + 1, chars: 10_000, driveStatus: "connected", pref: "ask" }), "ask");
  });

  it("never flip-flops an existing Drive page back to Firebase silently", () => {
    assert.equal(plan({ storedBytes: 1 * KB, chars: 100, driveStatus: "connected", pref: "ask", current: "drive" }), "drive");
    assert.equal(plan({ storedBytes: 1 * KB, chars: 100, driveStatus: "needs_reconnect", pref: "drive", current: "drive" }), "local-only");
    assert.equal(plan({ storedBytes: 1 * KB, chars: 100, driveStatus: "none", pref: "keep", current: "drive" }), "local-only");
  });

  it("honours the remembered preference and the Firebase limits", () => {
    const largeButFits = { storedBytes: 40 * KB, chars: 55_000, driveStatus: "connected" as const };
    assert.equal(plan({ ...largeButFits, pref: "drive" }), "drive");
    assert.equal(plan({ ...largeButFits, pref: "keep" }), "fallback-inline");
    assert.equal(plan({ storedBytes: 40 * KB, chars: 60_001, driveStatus: "connected", pref: "keep" }), "ask");
    assert.equal(plan({ storedBytes: 50_001, chars: 10_000, driveStatus: "connected", pref: "keep" }), "ask");
    assert.equal(plan({ storedBytes: 50_001, chars: 10_000, driveStatus: "none", pref: "keep" }), "local-only");
  });

  it("rejects files above the hard cap and asks when Drive is unavailable", () => {
    assert.equal(plan({ storedBytes: LIMITS.hard + 1, chars: 10, driveStatus: "connected", pref: "drive" }), "too-large");
    assert.equal(plan({ storedBytes: 30 * KB, chars: 20_000, driveStatus: "none", pref: "drive" }), "ask");
  });

  it("estimates the encrypted envelope size conservatively", () => {
    const small = estimateEnvelopeBytes(0);
    assert.ok(small >= 40);
    assert.ok(estimateEnvelopeBytes(1_000) > 1_000);
    assert.ok(estimateEnvelopeBytes(10_000) > estimateEnvelopeBytes(9_000));
    assert.equal(estimateEnvelopeBytes(1_000, "k1"), estimateEnvelopeBytes(1_000));
  });
});
