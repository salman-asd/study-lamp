import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chooseReadStrategy, decideLocalFirst, decideRead } from "./readThrough";
import { shouldShowOfflineCopyBadge } from "@/lib/offline/connectivity";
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

  it("readLocalFirst: cache hit + fresh ok returns cache immediately then delivers fresh", async () => {
    let freshSeen: string | null = null;
    const result = await decideLocalFirst({
      connectivity: "online",
      readFromCache: async () => "cached-v1",
      readFromServer: async () => {
        await new Promise((r) => setTimeout(r, 10));
        return "server-v2";
      },
      hasCachedData: (v) => Boolean(v),
      onFresh: (v) => {
        freshSeen = v;
      },
    });
    assert.equal(result.data, "cached-v1");
    assert.equal(result.fromCache, true);
    assert.ok(result.refreshPromise);
    await result.refreshPromise;
    assert.equal(freshSeen, "server-v2");
  });

  it("readLocalFirst: cache miss + server ok awaits server", async () => {
    const result = await decideLocalFirst({
      connectivity: "online",
      readFromCache: async () => {
        throw new Error("miss");
      },
      readFromServer: async () => "server-v1",
      hasCachedData: (v) => Boolean(v),
    });
    assert.deepEqual(result, { data: "server-v1", fromCache: false });
  });

  it("readLocalFirst: cache hit + server timeout returns cache and reports network error", async () => {
    let reported = 0;
    let freshCalled = false;
    const result = await decideLocalFirst({
      connectivity: "online",
      timeoutMs: 20,
      readFromCache: async () => "cached-v1",
      readFromServer: () => new Promise<string>(() => {}),
      hasCachedData: (v) => Boolean(v),
      onFresh: () => {
        freshCalled = true;
      },
      onNetworkError: () => {
        reported++;
      },
    });
    assert.equal(result.data, "cached-v1");
    assert.equal(result.fromCache, true);
    await result.refreshPromise;
    assert.equal(freshCalled, false);
    assert.equal(reported, 1);
  });

  it("readLocalFirst: offline uses cache only without calling server", async () => {
    let serverCalled = false;
    const result = await decideLocalFirst({
      connectivity: "offline",
      readFromCache: async () => "cached-offline",
      readFromServer: async () => {
        serverCalled = true;
        return "server";
      },
      hasCachedData: (v) => Boolean(v),
    });
    assert.equal(serverCalled, false);
    assert.deepEqual(result, { data: "cached-offline", fromCache: true });
  });

  it("times out a hanging cache read instead of blocking forever", async () => {
    await assert.rejects(
      () =>
        decideRead({
          connectivity: "offline",
          timeoutMs: 20,
          readFromServer: async () => "server",
          readFromCache: () => new Promise<string>(() => {}),
        }),
      /read-timeout/,
    );
  });

  it("never shows Offline copy badge when online", () => {
    assert.equal(shouldShowOfflineCopyBadge(true, "online"), false);
    assert.equal(shouldShowOfflineCopyBadge(false, "online"), false);
    assert.equal(shouldShowOfflineCopyBadge(true, "offline"), true);
    assert.equal(shouldShowOfflineCopyBadge(true, "unreachable"), true);
    assert.equal(shouldShowOfflineCopyBadge(false, "offline"), false);
  });
});
