import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decrementPendingWrite,
  derivePendingState,
  getPendingWriteCount,
  incrementPendingWrite,
  resetPendingWriteCountForTests,
} from "./offlineWrite";

describe("offlineWrite pending counter & state machine", () => {
  it("increments, decrements, and never goes negative", () => {
    resetPendingWriteCountForTests();
    assert.equal(getPendingWriteCount(), 0);
    decrementPendingWrite();
    assert.equal(getPendingWriteCount(), 0);
    incrementPendingWrite();
    incrementPendingWrite();
    assert.equal(getPendingWriteCount(), 2);
    decrementPendingWrite();
    assert.equal(getPendingWriteCount(), 1);
    decrementPendingWrite();
    decrementPendingWrite();
    assert.equal(getPendingWriteCount(), 0);
  });

  it("derives SyncStatusChip state from counter + durable boolean + connectivity", () => {
    assert.deepEqual(
      derivePendingState({ firestoreCount: 0, firestoreBooleanPending: false, outboxCount: 0, failedCount: 0 }, "online"),
      { mode: "idle" },
    );
    assert.deepEqual(
      derivePendingState({ firestoreCount: 0, firestoreBooleanPending: true, outboxCount: 0, failedCount: 0 }, "online"),
      { mode: "syncing", label: "Syncing...", count: null },
    );
    assert.deepEqual(
      derivePendingState({ firestoreCount: 2, firestoreBooleanPending: true, outboxCount: 1, failedCount: 0 }, "online"),
      { mode: "syncing", label: "Syncing 3", count: 3 },
    );
    assert.deepEqual(
      derivePendingState({ firestoreCount: 0, firestoreBooleanPending: true, outboxCount: 0, failedCount: 0 }, "offline"),
      { mode: "offline", label: "Offline · pending", count: null, hasBooleanPending: true },
    );
    assert.deepEqual(
      derivePendingState({ firestoreCount: 1, firestoreBooleanPending: true, outboxCount: 1, failedCount: 0 }, "unreachable"),
      { mode: "offline", label: "Unreachable · 2", count: 2, hasBooleanPending: true },
    );
    assert.deepEqual(
      derivePendingState({ firestoreCount: 2, firestoreBooleanPending: true, outboxCount: 0, failedCount: 2 }, "online"),
      { mode: "failed", label: "Sync failed (2)", count: 2 },
    );
  });
});
