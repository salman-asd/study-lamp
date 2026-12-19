import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildClearDataConfirmText,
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
});
