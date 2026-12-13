import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { HIGHLIGHT_COLORS, TEXT_COLORS, colorFor, colorLabelFor } from "./noteColors";

describe("note colours (N3)", () => {
  it("has unique ids and token values only", () => {
    for (const list of [TEXT_COLORS, HIGHLIGHT_COLORS]) {
      assert.equal(new Set(list.map((color) => color.id)).size, list.length);
      for (const color of list) assert.match(color.value, /^var\(--note-[ch]-[a-z]+\)$/);
    }
  });

  it("recognises tokens and reports old hex values as Custom", () => {
    assert.equal(colorLabelFor("var(--note-c-red)"), "Red");
    assert.equal(colorLabelFor("#111827"), "Custom");
    assert.equal(colorLabelFor(""), "Default");
    assert.equal(colorFor("var(--note-c-blue)")?.label, "Blue");
    assert.equal(colorFor("#fff"), null);
  });
});
