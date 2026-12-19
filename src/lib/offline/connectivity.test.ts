import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PROBE_MIN_INTERVAL_MS,
  initialConnectivity,
  reduceConnectivity,
  shouldProbeHealth,
} from "./connectivity";

describe("connectivity state machine", () => {
  it("transitions cleanly between online, offline, and unreachable", () => {
    const start = initialConnectivity(true);
    assert.equal(start.state, "online");

    const unreachable = reduceConnectivity(start, { type: "NETWORK_ERROR", now: 1_000 });
    assert.equal(unreachable.state, "unreachable");

    const recovered = reduceConnectivity(unreachable, { type: "PROBE_OK", now: 2_000 });
    assert.equal(recovered.state, "online");
    assert.equal(recovered.lastProbeAt, 2_000);

    const offline = reduceConnectivity(recovered, { type: "BROWSER_OFFLINE", now: 3_000 });
    assert.equal(offline.state, "offline");

    // A network error while already offline stays offline.
    const stillOffline = reduceConnectivity(offline, { type: "NETWORK_ERROR", now: 4_000 });
    assert.equal(stillOffline.state, "offline");

    // A failed probe while offline keeps offline.
    const failedProbe = reduceConnectivity(offline, { type: "PROBE_FAIL", now: 5_000 });
    assert.equal(failedProbe.state, "offline");

    // Browser online returns to online.
    const back = reduceConnectivity(failedProbe, { type: "BROWSER_ONLINE", now: 6_000 });
    assert.equal(back.state, "online");
  });

  it("throttles health probes to once per 30s while visible and navigator reports online", () => {
    const base = { state: "unreachable" as const, lastCheckedAt: 1000, lastProbeAt: 10_000 };
    assert.equal(
      shouldProbeHealth({ snapshot: base, navigatorOnline: false, visible: true, now: 60_000, triggeredByError: true }),
      false,
    );
    assert.equal(
      shouldProbeHealth({ snapshot: base, navigatorOnline: true, visible: false, now: 60_000, triggeredByError: true }),
      false,
    );
    assert.equal(
      shouldProbeHealth({ snapshot: base, navigatorOnline: true, visible: true, now: 10_000 + PROBE_MIN_INTERVAL_MS - 1, triggeredByError: true }),
      false,
    );
    assert.equal(
      shouldProbeHealth({ snapshot: base, navigatorOnline: true, visible: true, now: 10_000 + PROBE_MIN_INTERVAL_MS, triggeredByError: true }),
      true,
    );
    assert.equal(
      shouldProbeHealth({ snapshot: { state: "online", lastCheckedAt: 0, lastProbeAt: null }, navigatorOnline: true, visible: true, now: 5_000, triggeredByError: false }),
      false,
    );
  });
});
