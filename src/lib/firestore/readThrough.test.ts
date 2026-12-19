import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chooseReadStrategy, decideRead } from "./readThrough";
import { isAdminFromProfile } from "@/lib/offline/profileCache";

describe("readThrough helper", () => {
  it("reads from cache immediately when offline or unreachable", async () => {
    let serverCalled = false;
    assert.equal(chooseReadStrategy("offline"), "cache-only");
    assert.equal(chooseReadStrategy("unreachable"), "cache-only");

    const result = await decideRead({
      connectivity: "offline",
      readFromServer: async () => {
        serverCalled = true;
        return "server";
      },
      readFromCache: async () => "cache",
    });

    assert.equal(serverCalled, false);
    assert.deepEqual(result, { data: "cache", fromCache: true });
  });

  it("returns server data when online and succeeds", async () => {
    const result = await decideRead({
      connectivity: "online",
      readFromServer: async () => "server",
      readFromCache: async () => "cache",
    });
    assert.deepEqual(result, { data: "server", fromCache: false });
  });

  it("falls back to cache and reports network error on timeout or unavailable", async () => {
    let reported = 0;
    const result = await decideRead({
      connectivity: "online",
      timeoutMs: 25,
      readFromServer: () => new Promise<string>(() => {}),
      readFromCache: async () => "cached-after-timeout",
      onNetworkError: () => {
        reported++;
      },
    });
    assert.equal(reported, 1);
    assert.deepEqual(result, { data: "cached-after-timeout", fromCache: true });
  });

  it("never swallows permission-denied", async () => {
    const denied = Object.assign(new Error("Missing or insufficient permissions"), {
      code: "permission-denied",
    });
    await assert.rejects(
      () =>
        decideRead({
          connectivity: "online",
          readFromServer: async () => {
            throw denied;
          },
          readFromCache: async () => "should-not-use",
        }),
      (err: unknown) => (err as { code?: string }).code === "permission-denied",
    );
  });

  it("never grants admin access from a cached profile", () => {
    assert.equal(isAdminFromProfile({ profile: { role: "admin" }, profileFromCache: true }), false);
    assert.equal(isAdminFromProfile({ profile: { role: "admin" }, profileFromCache: false }), true);
    assert.equal(isAdminFromProfile({ profile: { role: "student" }, profileFromCache: false }), false);
    assert.equal(isAdminFromProfile({ profile: null, profileFromCache: false }), false);
  });
});
