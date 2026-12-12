import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema } from "@tiptap/core";

import { createNoteExtensions } from "./editorExtensions";
import { NOTE_TEMPLATES } from "./templates";

describe("note editor schema (B3)", () => {
  const schema = getSchema(createNoteExtensions());

  it("registers the nodes the editor uses", () => {
    for (const name of ["details", "detailsSummary", "detailsContent", "taskItem", "table", "callout", "image"]) {
      assert.ok(schema.nodes[name], `missing node ${name}`);
    }
    assert.ok(schema.marks.link);
    assert.ok(schema.marks.bold);
    assert.ok(schema.marks.highlight);
  });

  it("loads every built-in template without an invalid-content error (B4)", () => {
    for (const template of NOTE_TEMPLATES) {
      const json = template.build(new Date(2026, 4, 4, 10, 0));
      const doc = schema.nodeFromJSON(json);
      assert.equal(doc.type.name, "doc");
      assert.ok(doc.childCount > 0, `${template.id} is empty`);
    }
  });

  it("round-trips a callout block", () => {
    const paragraph = schema.nodes.paragraph.create(null, schema.text("Tip"));
    const callout = schema.nodes.callout.create({ emoji: "💡", tone: "info" }, paragraph);
    const doc = schema.nodes.doc.create(null, callout);
    const json = doc.toJSON() as { content?: Array<{ type?: string }> };
    assert.equal(json.content?.[0]?.type, "callout");
    const parsed = schema.nodeFromJSON(json);
    assert.equal(parsed.firstChild?.type.name, "callout");
  });
});
