import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { decideDraft } from "./draftDecision";

describe("decideDraft", () => {
  it("saves when the server is still at the draft base revision", () => {
    assert.equal(decideDraft(4, 4, false, "active"), "save");
    assert.equal(decideDraft(4, 4, false, "archived"), "save");
  });

  it("keeps both copies when the server revision moved on", () => {
    assert.equal(decideDraft(4, 5, false, "active"), "copy");
    // Legacy drafts without a stored base revision are never allowed to overwrite.
    assert.equal(decideDraft(null, 0, false, "active"), "copy");
    assert.equal(decideDraft(undefined, 5, false, "active"), "copy");
  });

  it("discards an identical already-saved draft", () => {
    assert.equal(decideDraft(4, 4, true, "active"), "discard");
    assert.equal(decideDraft(4, 5, true, "active"), "discard");
  });

  it("keeps drafts for trashed or gone pages so they can be restored as a new note", () => {
    assert.equal(decideDraft(4, 5, false, "trashed"), "keep");
    assert.equal(decideDraft(4, 0, false, "gone"), "keep");
  });

  it("ignores metadata-only changes such as a rename (updatedAt is not an input)", () => {
    // Rename bumps notePages.updatedAt but leaves the body revision unchanged.
    assert.equal(decideDraft(7, 7, false, "active"), "save");
  });
});
