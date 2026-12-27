import assert from "node:assert/strict";
import test from "node:test";
import { markHistoryNavigation, rememberScroll, takeRestoreTarget } from "./scrollMemory";

test("restores only after Back/Forward to the same path, and only once", () => {
  rememberScroll("/library", 640);
  assert.equal(takeRestoreTarget("/library", 1000), null);

  markHistoryNavigation("/library", 1000);
  assert.equal(takeRestoreTarget("/bookmarks", 1001), null);
  assert.equal(takeRestoreTarget("/library", 1002), 640);
  assert.equal(takeRestoreTarget("/library", 1003), null);
});

test("ignores an old Back/Forward and a page left at the top", () => {
  rememberScroll("/library", 640);
  markHistoryNavigation("/library", 0);
  assert.equal(takeRestoreTarget("/library", 60_000), null);

  rememberScroll("/goals", 0);
  markHistoryNavigation("/goals", 0);
  assert.equal(takeRestoreTarget("/goals", 1), null);
});
