import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildOutline } from "./outline";

const heading = (level: number, text: string) => ({
  type: "heading",
  attrs: { level },
  content: text ? [{ type: "text", text }] : undefined,
});

describe("reading-mode outline (N5)", () => {
  it("skips empty headings and levels outside 1–3", () => {
    const doc = {
      type: "doc",
      content: [heading(1, "Intro"), heading(2, ""), heading(4, "Too deep"), heading(3, "Detail")],
    };
    assert.deepEqual(buildOutline(doc), [
      { level: 1, text: "Intro" },
      { level: 3, text: "Detail" },
    ]);
  });

  it("keeps document order and reads inline text", () => {
    const doc = {
      type: "doc",
      content: [
        heading(2, "First"),
        { type: "paragraph", content: [{ type: "text", text: "body" }] },
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Sec" }, { type: "text", text: "ond" }] },
      ],
    };
    assert.deepEqual(buildOutline(doc), [
      { level: 2, text: "First" },
      { level: 1, text: "Second" },
    ]);
  });

  it("returns nothing for missing or malformed documents", () => {
    assert.deepEqual(buildOutline(null), []);
    assert.deepEqual(buildOutline({}), []);
  });
});
