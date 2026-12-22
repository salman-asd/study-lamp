import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isNoteShareActive, normalizeShareEmails, shareKeyFromHash } from "./noteShareRules";

describe("note share rules", () => {
  it("normalizes, de-duplicates and caps invited emails", () => {
    assert.deepEqual(normalizeShareEmails([" A@x.com ", "a@x.com", "not-an-email", ""]), ["a@x.com"]);
    assert.equal(normalizeShareEmails(Array.from({ length: 30 }, (_, i) => `u${i}@x.com`)).length, 20);
  });

  it("treats stopped and expired shares as inactive", () => {
    const at = (ms: number) => ({ toMillis: () => ms });
    assert.equal(isNoteShareActive({ revokedAt: null, expiresAt: null }, 10), true);
    assert.equal(isNoteShareActive({ revokedAt: at(1), expiresAt: null }, 10), false);
    assert.equal(isNoteShareActive({ revokedAt: null, expiresAt: at(10) }, 10), false);
    assert.equal(isNoteShareActive({ revokedAt: null, expiresAt: at(11) }, 10), true);
  });

  it("reads the key from the link fragment", () => {
    const key = "A".repeat(43);
    assert.equal(shareKeyFromHash(`#k=${key}`), key);
    assert.equal(shareKeyFromHash("#k=short"), null);
    assert.equal(shareKeyFromHash(""), null);
  });
});
