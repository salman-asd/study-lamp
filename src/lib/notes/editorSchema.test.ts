import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema, type Extension } from "@tiptap/core";
import { EditorState, TextSelection, type Plugin } from "@tiptap/pm/state";
import { DecorationSet } from "@tiptap/pm/view";

import { createNoteExtensions } from "./editorExtensions";
import { decodeBody, encodeBody } from "./crypto";
import { noteToHtmlDocument, noteToJson, noteToMarkdown } from "./exportNote";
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

  it("accepts the v11.3 attributes (tone danger, cell colour, image align)", () => {
    const paragraph = schema.nodes.paragraph.create(null, schema.text("Danger"));
    const callout = schema.nodes.callout.create({ emoji: "🚫", tone: "danger" }, paragraph);
    const cell = schema.nodes.tableCell.create(
      { backgroundColor: "var(--note-h-blue)" },
      schema.nodes.paragraph.create(null, schema.text("Cell"))
    );
    const row = schema.nodes.tableRow.create(null, cell);
    const table = schema.nodes.table.create(null, row);
    const image = schema.nodes.image.create({ src: "https://example.com/a.png", align: "center", width: 400 });
    const doc = schema.nodes.doc.create(null, [callout, table, image]);
    const json = doc.toJSON();
    const parsed = schema.nodeFromJSON(json);
    assert.equal(parsed.firstChild?.attrs.tone, "danger");
    assert.equal(parsed.firstChild?.attrs.emoji, "🚫");
    assert.equal(parsed.child(1).firstChild?.firstChild?.attrs.backgroundColor, "var(--note-h-blue)");
    assert.equal(parsed.child(2).attrs.align, "center");
  });

  it("opens old-note code blocks without new attributes unchanged and round-trips formatted code block attributes", () => {
    const oldDocJson = {
      type: "doc",
      content: [
        { type: "codeBlock", content: [{ type: "text", text: "plain old block" }] },
        { type: "codeBlock", attrs: { language: "sql" }, content: [{ type: "text", text: "SELECT 1;" }] },
      ],
    };
    const oldDoc = schema.nodeFromJSON(oldDocJson);
    assert.equal(oldDoc.firstChild?.attrs.language, null);
    assert.equal(oldDoc.firstChild?.attrs.originalCode, null);
    assert.equal(oldDoc.firstChild?.attrs.formattedHash, null);
    assert.equal(oldDoc.firstChild?.attrs.languageLocked, false);
    assert.equal(oldDoc.firstChild?.attrs.width, null);
    assert.equal(oldDoc.firstChild?.attrs.height, null);
    assert.equal(oldDoc.firstChild?.attrs.wrap, false);
    assert.equal(oldDoc.child(1).attrs.language, "sql");
    assert.equal(oldDoc.child(1).textContent, "SELECT 1;");

    const formattedDoc = schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "codeBlock",
          attrs: {
            language: "javascript",
            originalCode: "const x={a:1}",
            formattedHash: "0123456789abcdef",
            languageLocked: true,
            width: 520,
            height: 220,
            wrap: true,
          },
          content: [{ type: "text", text: "const x = { a: 1 };" }],
        },
      ],
    });
    const roundTripped = schema.nodeFromJSON(formattedDoc.toJSON());
    assert.equal(roundTripped.firstChild?.attrs.language, "javascript");
    assert.equal(roundTripped.firstChild?.attrs.originalCode, "const x={a:1}");
    assert.equal(roundTripped.firstChild?.attrs.formattedHash, "0123456789abcdef");
    assert.equal(roundTripped.firstChild?.attrs.languageLocked, true);
    assert.equal(roundTripped.firstChild?.attrs.width, 520);
    assert.equal(roundTripped.firstChild?.attrs.height, 220);
    assert.equal(roundTripped.firstChild?.attrs.wrap, true);
  });

  it("preserves formatted codeBlock attributes across encodeBody/decodeBody and exports displayed code", async () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "codeBlock",
          attrs: {
            language: "sql",
            originalCode: "select a,b from t",
            formattedHash: "fedcba9876543210",
            languageLocked: true,
            wrap: true,
          },
          content: [{ type: "text", text: "select\n  a,\n  b\nfrom\n  t" }],
        },
      ],
    });
    const json = doc.toJSON();
    const encoded = await encodeBody(json);
    const decoded = await decodeBody(encoded);
    const reparsed = schema.nodeFromJSON(decoded);
    assert.equal(reparsed.firstChild?.attrs.originalCode, "select a,b from t");
    assert.equal(reparsed.firstChild?.attrs.formattedHash, "fedcba9876543210");
    assert.equal(reparsed.firstChild?.attrs.languageLocked, true);
    assert.equal(reparsed.firstChild?.attrs.wrap, true);
    assert.equal(reparsed.firstChild?.textContent, "select\n  a,\n  b\nfrom\n  t");

    assert.match(noteToMarkdown(json), /```sql\nselect\n  a,\n  b\nfrom\n  t\n```/);
    assert.match(noteToHtmlDocument(json), /<pre><code>select\n  a,\n  b\nfrom\n  t<\/code><\/pre>/);
    assert.match(noteToJson(json), /"originalCode": "select a,b from t"/);
  });

  it("applies .is-empty only to the current empty paragraph, including inside nested blocks", () => {
    const extensions = createNoteExtensions();
    const placeholderExt = extensions.find((ext) => ext.name === "placeholder") as
      | Extension<{ showOnlyCurrent: boolean; includeChildren: boolean }>
      | undefined;
    assert.ok(placeholderExt, "missing placeholder extension");
    assert.equal(placeholderExt.options.showOnlyCurrent, true);
    assert.equal(placeholderExt.options.includeChildren, true);

    const addPlugins = placeholderExt.config.addProseMirrorPlugins as
      | ((this: { editor: unknown; options: unknown }) => Plugin[])
      | undefined;
    assert.equal(typeof addPlugins, "function");
    const plugins = addPlugins!.call({
      editor: { isEditable: true, isEmpty: false },
      options: placeholderExt.options,
    });
    assert.equal(plugins.length, 1);
    const decorationsFn = plugins[0].props.decorations;
    assert.equal(typeof decorationsFn, "function");

    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "paragraph" },
        { type: "callout", content: [{ type: "paragraph" }] },
        { type: "paragraph" },
      ],
    });
    // Cursor inside the callout's empty paragraph: doc(0) -> p(0..2) -> callout(2..6, child p at 3..5) -> p(6..8).
    const insideCalloutState = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 4),
      plugins,
    });
    const decos = decorationsFn!.call(plugins[0], insideCalloutState);
    assert.ok(decos instanceof DecorationSet);
    const found = decos.find();
    assert.equal(found.length, 1);
    assert.equal(found[0].from, 3);
    assert.equal(found[0].to, 5);
  });
});
