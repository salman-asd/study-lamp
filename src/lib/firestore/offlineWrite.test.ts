import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decrementPendingWrite,
  getPendingWriteCount,
  incrementPendingWrite,
  resetPendingWriteCountForTests,
} from "./offlineWrite";

describe("offlineWrite pending counter", () => {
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
});
