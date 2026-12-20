import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildClearDataConfirmText,
  evaluateWipeGuard,
  runWipeSequence,
  shouldBlockSignOutForPending,
  shouldWipeOnAccountSwitch,
} from "./wipe";

describe("offline wipe helpers", () => {
  it("runs wipe steps in order and isolates failures", async () => {
    const order: string[] = [];
    const errors = await runWipeSequence(
      { keepPins: false, keepDrafts: false, clearFirestore: true },
      {
        clearOutbox: async () => {
          order.push("outbox");
        },
        clearNoteKey: () => {
          order.push("noteKey");
          throw new Error("boom");
        },
        clearLocalBlobs: async () => {
          order.push("blobs");
        },
        deleteNoteDrafts: async () => {
          order.push("drafts");
        },
        deletePins: async () => {
          order.push("pins");
        },
        clearServiceWorkerUserCaches: async () => {
          order.push("swCaches");
        },
        clearProfilesAndMeta: () => {
          order.push("profiles");
        },
        clearFirestorePersistence: async () => {
          order.push("firestore");
        },
      },
    );

    assert.deepEqual(order, [
      "outbox",
      "noteKey",
      "blobs",
      "drafts",
      "pins",
      "swCaches",
      "profiles",
      "firestore",
    ]);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes("noteKey"));
  });

  it("skips drafts and pins only when requested", async () => {
    const order: string[] = [];
    await runWipeSequence(
      { keepPins: true, keepDrafts: true, clearFirestore: false },
      {
        clearOutbox: async () => { order.push("outbox"); },
        clearNoteKey: () => { order.push("noteKey"); },
        clearLocalBlobs: async () => { order.push("blobs"); },
        deleteNoteDrafts: async () => { order.push("drafts"); },
        deletePins: async () => { order.push("pins"); },
        clearServiceWorkerUserCaches: async () => { order.push("swCaches"); },
        clearProfilesAndMeta: () => { order.push("profiles"); },
        clearFirestorePersistence: async () => { order.push("firestore"); },
      },
    );
    assert.deepEqual(order, ["outbox", "noteKey", "blobs", "swCaches", "profiles"]);
  });

  it("detects account mismatch and guards unsent entries on sign-out", () => {
    assert.equal(shouldWipeOnAccountSwitch(null, "u1"), false);
    assert.equal(shouldWipeOnAccountSwitch("u1", "u1"), false);
    assert.equal(shouldWipeOnAccountSwitch("u1", "u2"), true);
    assert.equal(shouldBlockSignOutForPending(0, false), false);
    assert.equal(shouldBlockSignOutForPending(3, false), true);
    assert.equal(shouldBlockSignOutForPending(3, true), false);
  });

  it("includes pending count in clear-data confirmation text", () => {
    assert.ok(buildClearDataConfirmText(4).includes("4 unsent changes"));
    assert.ok(buildClearDataConfirmText(1).includes("1 unsent change"));
    assert.ok(!buildClearDataConfirmText(0).includes("unsent"));
  });

  it("evaluates wipe guard decision table across pending stores and connectivity", () => {
    const clean = {
      firestorePendingCount: 0,
      firestoreBooleanPending: false,
      outboxCount: 0,
      dirtyBlobCount: 0,
      noteDraftCount: 0,
    };
    assert.deepEqual(evaluateWipeGuard(clean, { isOnline: true, waitedAlready: false }), { action: "proceed" });
    assert.deepEqual(evaluateWipeGuard(clean, { isOnline: false, waitedAlready: false }), { action: "proceed" });

    // Online with durable boolean pending: wait up to 10 s first.
    const boolOnly = { ...clean, firestoreBooleanPending: true };
    assert.deepEqual(
      evaluateWipeGuard(boolOnly, { isOnline: true, waitedAlready: false }),
      { action: "wait_then_recheck" },
    );

    // Still pending after wait -> confirm.
    const afterWait = evaluateWipeGuard(boolOnly, { isOnline: true, waitedAlready: true, actionLabel: "sign_out" });
    assert.equal(afterWait.action, "confirm");
    if (afterWait.action === "confirm") {
      assert.equal(afterWait.hasUnknownFirestoreCount, true);
      assert.ok(afterWait.message.includes("not reached your account"));
    }

    // Offline with known counts (outbox + dirty blobs + drafts) -> confirm immediately without waiting.
    const offlineMulti = { ...clean, outboxCount: 1, dirtyBlobCount: 2, noteDraftCount: 1 };
    const offDecision = evaluateWipeGuard(offlineMulti, { isOnline: false, waitedAlready: false });
    assert.equal(offDecision.action, "confirm");
    if (offDecision.action === "confirm") {
      assert.equal(offDecision.totalCount, 4);
      assert.ok(offDecision.message.includes("4 changes have not reached your account"));
    }
  });
});
