import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { activeAlignment, activeBlockLabel, type ActiveChecker } from "./editorLabel";

const fake = (matches: (name: string | Record<string, unknown>, attrs?: Record<string, unknown>) => boolean): ActiveChecker => ({
  isActive: (name, attrs) => matches(name, attrs),
});

describe("editor toolbar labels (N3)", () => {
  it("names the active block", () => {
    assert.equal(activeBlockLabel(fake(() => false)), "Normal text");
    assert.equal(activeBlockLabel(fake((name, attrs) => name === "heading" && attrs?.level === 2)), "Heading 2");
    assert.equal(activeBlockLabel(fake((name) => name === "blockquote")), "Quote");
    assert.equal(activeBlockLabel(fake((name) => name === "codeBlock")), "Code block");
  });

  it("names the active alignment, defaulting to left", () => {
    assert.equal(activeAlignment(fake(() => false)), "left");
    assert.equal(activeAlignment(fake((name) => typeof name === "object" && name.textAlign === "center")), "center");
    assert.equal(activeAlignment(fake((name) => typeof name === "object" && name.textAlign === "justify")), "justify");
  });
});
