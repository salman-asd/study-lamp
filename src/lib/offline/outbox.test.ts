import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  OUTBOX_BACKOFF_MS,
  backoffDelayMs,
  capFailedEntries,
  classifyOutboxResult,
  enqueueOutbox,
  flushOutbox,
  clearOutbox,
  getOutboxCountsSnapshot,
  isPermanentHttpFailure,
  listOutbox,
  sortOutboxEntries,
  type OutboxEntry,
  type FailedEntry,
} from "./outbox";
import { withWebLock } from "./locks";

describe("outbox pure helpers", () => {
  it("orders entries oldest-first", () => {
    const a: OutboxEntry = {
      id: "1", uid: "u", method: "POST", path: "/api/quiz-attempts", idempotencyKey: "k1",
      attempts: 0, createdAt: 200, nextAttemptAt: 200,
    };
    const b: OutboxEntry = { ...a, id: "2", idempotencyKey: "k2", createdAt: 100, nextAttemptAt: 100 };
    assert.deepEqual(sortOutboxEntries([a, b]).map((e) => e.id), ["2", "1"]);
  });

  it("computes 5/15/60 s backoff capped at 60 s", () => {
    assert.equal(backoffDelayMs(1), OUTBOX_BACKOFF_MS[0]);
    assert.equal(backoffDelayMs(2), OUTBOX_BACKOFF_MS[1]);
    assert.equal(backoffDelayMs(3), OUTBOX_BACKOFF_MS[2]);
    assert.equal(backoffDelayMs(9), OUTBOX_BACKOFF_MS[2]);
  });

  it("treats 4xx (except 408/429) as permanent failures", () => {
    assert.equal(isPermanentHttpFailure(400), true);
    assert.equal(isPermanentHttpFailure(404), true);
    assert.equal(isPermanentHttpFailure(422), true);
    assert.equal(isPermanentHttpFailure(408), false);
    assert.equal(isPermanentHttpFailure(429), false);
    assert.equal(isPermanentHttpFailure(500), false);
    assert.equal(classifyOutboxResult({ status: 400, attemptsAfterTry: 1 }), "failed");
    assert.equal(classifyOutboxResult({ status: 503, attemptsAfterTry: 1 }), "retry");
    assert.equal(classifyOutboxResult({ status: 503, attemptsAfterTry: 8 }), "failed");
    assert.equal(classifyOutboxResult({ status: 200, attemptsAfterTry: 1 }), "done");
  });

  it("caps failed entries at the newest N items", () => {
    const entries: FailedEntry[] = Array.from({ length: 60 }, (_, i) => ({
      id: String(i),
      uid: "u",
      kind: "outbox",
      label: `item-${i}`,
      message: "err",
      createdAt: i,
      failedAt: i,
    }));
    const capped = capFailedEntries(entries, 50);
    assert.equal(capped.length, 50);
    assert.equal(capped[0].id, "59");
    assert.equal(capped[49].id, "10");
  });

  it("deduplicates concurrent flushes so each entry is sent once", async () => {
    await clearOutbox();
    await enqueueOutbox({
      uid: "u1",
      method: "PUT",
      path: "/api/preferences/general",
      body: { studyViewMode: "list" },
      idempotencyKey: "same-key-1",
    });

    const sentKeys: string[] = [];
    const fakeFetch: typeof fetch = async (_url, init) => {
      const headers = init?.headers as Record<string, string>;
      sentKeys.push(headers["Idempotency-Key"]);
      await new Promise((r) => setTimeout(r, 20));
      return new Response("{}", { status: 200 });
    };

    const [r1, r2] = await Promise.all([
      flushOutbox({ getToken: async () => "tok", force: true, fetchImpl: fakeFetch }),
      flushOutbox({ getToken: async () => "tok", force: true, fetchImpl: fakeFetch }),
    ]);

    assert.equal(sentKeys.length, 1);
    assert.equal(sentKeys[0], "same-key-1");
    assert.equal(r1.sent, 1);
    assert.equal(r2.sent, 1);
    assert.equal((await listOutbox()).length, 0);
  });

  it("refuses to enqueue AI or Google write routes", async () => {
    await assert.rejects(() =>
      enqueueOutbox({ uid: "u1", method: "POST", path: "/api/ai/summary", body: {} }),
    );
    await assert.rejects(() =>
      enqueueOutbox({ uid: "u1", method: "POST", path: "/api/google/calendar/apply", body: {} }),
    );
  });

  it("returns a referentially stable snapshot for useSyncExternalStore", async () => {
    await clearOutbox();
    const s1 = getOutboxCountsSnapshot();
    const s2 = getOutboxCountsSnapshot();
    assert.strictEqual(s1, s2);
    await enqueueOutbox({ uid: "u1", method: "PUT", path: "/api/preferences/general", body: {} });
    const s3 = getOutboxCountsSnapshot();
    assert.notStrictEqual(s1, s3);
    assert.equal(s3.queued, 1);
    assert.strictEqual(s3, getOutboxCountsSnapshot());
    await clearOutbox();
  });

  it("uses Web Locks when available, skips when busy, and falls back when absent", async () => {
    let ran = 0;
    const fallback = await withWebLock("sl-flush", async () => {
      ran++;
      return "ok";
    }, null);
    assert.deepEqual(fallback, { acquired: true, result: "ok" });
    assert.equal(ran, 1);

    const busy = await withWebLock(
      "sl-flush",
      async () => {
        ran++;
        return "should-not-run";
      },
      { request: async (_name, _opts, cb) => cb(null) },
    );
    assert.deepEqual(busy, { acquired: false });
    assert.equal(ran, 1);

    const granted = await withWebLock(
      "sl-flush",
      async () => {
        ran++;
        return "locked-ok";
      },
      { request: async (_name, _opts, cb) => cb({ name: "sl-flush" }) },
    );
    assert.deepEqual(granted, { acquired: true, result: "locked-ok" });
    assert.equal(ran, 2);
  });
});
