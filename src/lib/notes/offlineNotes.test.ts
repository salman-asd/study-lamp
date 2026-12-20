import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AUTO_CACHE_NOTES_LIMIT,
  conflictCopyTitle,
  dedupeSyncedNoteIds,
  filterActiveNotesForSearch,
  resolveNoteConflict,
  selectNotesToEvict,
  shouldCreateNewNoteFromQuery,
} from "./offlineNotes";

describe("offlineNotes helpers", () => {
  it("evicts oldest unpinned notes beyond the last 30 limit while preserving pinned notes", () => {
    const entries = Array.from({ length: 35 }, (_, i) => ({
      pageId: `p${i}`,
      savedAt: i,
      pinned: i === 0 || i === 1,
    }));
    const evicted = selectNotesToEvict(entries, AUTO_CACHE_NOTES_LIMIT);
    assert.equal(evicted.length, 5);
    assert.ok(!evicted.includes("p0"));
    assert.ok(!evicted.includes("p1"));
    assert.deepEqual(evicted.sort(), ["p2", "p3", "p4", "p5", "p6"]);
  });

  it("detects revision conflicts only when both server rev changed and local edits exist", () => {
    assert.equal(resolveNoteConflict({ localRev: 3, serverRev: 3, hasLocalEdits: true }), "ok");
    assert.equal(resolveNoteConflict({ localRev: 3, serverRev: 2, hasLocalEdits: true }), "ok");
    assert.equal(resolveNoteConflict({ localRev: 3, serverRev: 4, hasLocalEdits: false }), "use-server");
    assert.equal(resolveNoteConflict({ localRev: 3, serverRev: 4, hasLocalEdits: true }), "conflict");
    assert.equal(conflictCopyTitle("Physics"), "Physics (offline copy)");
    assert.equal(conflictCopyTitle("  "), "Untitled (offline copy)");
  });

  it("dedupes offline-created note ids so sync produces one note", () => {
    assert.deepEqual(dedupeSyncedNoteIds(["a", "local-1", "b"], "local-1"), ["a", "local-1", "b"]);
    assert.deepEqual(dedupeSyncedNoteIds(["a"], "local-1"), ["a", "local-1"]);
  });

  it("runs ?new=1 creation only once after pages finish loading", () => {
    assert.equal(shouldCreateNewNoteFromQuery({ newParam: null, alreadyHandled: false, loading: false }), false);
    assert.equal(shouldCreateNewNoteFromQuery({ newParam: "1", alreadyHandled: false, loading: true }), false);
    assert.equal(shouldCreateNewNoteFromQuery({ newParam: "1", alreadyHandled: false, loading: false }), true);
    assert.equal(shouldCreateNewNoteFromQuery({ newParam: "1", alreadyHandled: true, loading: false }), false);
  });

  it("matches offline search across decrypted titles, excerpts, and tags on active notes only", () => {
    const pages = [
      { id: "1", status: "active" },
      { id: "2", status: "trashed" },
      { id: "3", status: "active" },
    ];
    const meta = new Map([
      ["1", { title: "Thermodynamics", tags: ["physics"], excerpt: "Entropy and heat" }],
      ["2", { title: "Trashed Physics", tags: ["physics"], excerpt: "deleted" }],
      ["3", { title: "Calculus", tags: ["math"], excerpt: "Derivatives" }],
    ]);
    const hits = filterActiveNotesForSearch(pages, meta, "physics");
    assert.deepEqual(hits.map((h) => h.pageId), ["1"]);
    const excerptHits = filterActiveNotesForSearch(pages, meta, "deriv");
    assert.deepEqual(excerptHits.map((h) => h.pageId), ["3"]);
  });
});
