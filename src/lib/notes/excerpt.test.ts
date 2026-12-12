import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { plainTextOf } from "./excerpt";

const doc = (content: unknown[]) => ({ type: "doc", content });

describe("plainTextOf", () => {
  it("joins paragraphs, headings, lists and tables with spaces", () => {
    const text = plainTextOf(
      doc([
        { type: "heading", content: [{ type: "text", text: "Title" }] },
        { type: "paragraph", content: [{ type: "text", text: "Body" }] },
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "One" }] }] },
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Two" }] }] },
          ],
        },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }] },
                { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "B" }] }] },
              ],
            },
          ],
        },
      ])
    );
    assert.equal(text, "Title Body One Two A B");
  });

  it("trims to the character budget", () => {
    const text = plainTextOf(doc([{ type: "paragraph", content: [{ type: "text", text: "x".repeat(50) }] }]), 20);
    assert.equal(text.length, 20);
  });

  it("survives empty and malformed nodes", () => {
    assert.equal(plainTextOf(null), "");
    assert.equal(plainTextOf({ type: "doc", content: [] }), "");
    assert.equal(plainTextOf({ type: "paragraph" }), "");
  });
});
