import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { clearAllDrafts, clearDraft, clearStaleDraft, loadDraft, saveDraft } from "./drafts";

// Node has no IndexedDB, so every helper must degrade safely. The browser path
// is exercised by the manual checklist; this guards the "no crash, no leak" part.
describe("note drafts without IndexedDB", () => {
  it("treats every operation as a safe no-op", async () => {
    await assert.doesNotReject(saveDraft("u1", "p1", { type: "doc" }));
    assert.equal(await loadDraft("u1", "p1"), null);
    await assert.doesNotReject(clearDraft("u1", "p1"));
    await assert.doesNotReject(clearAllDrafts());
    assert.equal(await clearStaleDraft("u1", "p1"), false);
    assert.equal(await loadDraft("u1", "p1"), null);
  });
});
