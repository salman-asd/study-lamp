import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AUTO_CACHE_NOTES_LIMIT,
  dedupeSyncedNoteIds,
  resolveNoteConflict,
  selectNotesToEvict,
} from "./offlineNotes";

describe("offlineNotes helpers", () => {
  it("evicts oldest unpinned notes beyond the last 30 limit", () => {
    const entries = Array.from({ length: 35 }, (_, i) => ({
      pageId: `p${i}`,
      savedAt: i,
      pinned: i === 0,
    }));
    const evicted = selectNotesToEvict(entries, AUTO_CACHE_NOTES_LIMIT);
    assert.equal(evicted.length, 5);
    assert.ok(!evicted.includes("p0"));
    assert.deepEqual(evicted.sort(), ["p1", "p2", "p3", "p4", "p5"]);
  });

  it("detects revision conflicts only when both server rev changed and local edits exist", () => {
    assert.equal(resolveNoteConflict({ localRev: 3, serverRev: 3, hasLocalEdits: true }), "ok");
    assert.equal(resolveNoteConflict({ localRev: 3, serverRev: 2, hasLocalEdits: true }), "ok");
    assert.equal(resolveNoteConflict({ localRev: 3, serverRev: 4, hasLocalEdits: false }), "use-server");
    assert.equal(resolveNoteConflict({ localRev: 3, serverRev: 4, hasLocalEdits: true }), "conflict");
  });

  it("dedupes offline-created note ids so sync produces one note", () => {
    assert.deepEqual(dedupeSyncedNoteIds(["a", "local-1", "b"], "local-1"), ["a", "local-1", "b"]);
    assert.deepEqual(dedupeSyncedNoteIds(["a"], "local-1"), ["a", "local-1"]);
  });
});
