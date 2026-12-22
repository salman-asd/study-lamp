import assert from "node:assert/strict";
import { describe, it } from "node:test";

import * as drafts from "./drafts";

const { clearAllDrafts, clearDraft, loadDraft, saveDraft } = drafts;

// Node has no IndexedDB; draft writes must fail explicitly instead of claiming
// that an unsaved note was persisted.
describe("note drafts without IndexedDB", () => {
  it("rejects draft writes and safely handles reads and cleanup", async () => {
    await assert.rejects(saveDraft("u1", "p1", { type: "doc" }, 3), /Encrypted offline note storage is unavailable/);
    assert.equal(await loadDraft("u1", "p1"), null);
    await assert.doesNotReject(clearDraft("u1", "p1"));
    await assert.doesNotReject(clearAllDrafts());
    assert.equal(await loadDraft("u1", "p1"), null);
  });

  it("never deletes an unsent draft because of its age", () => {
    assert.equal("clearStaleDraft" in drafts, false);
  });
});
