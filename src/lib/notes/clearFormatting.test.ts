import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";

import { createNoteExtensions } from "./editorExtensions";
import { clearAllFormatting, clearBlockFormatting, clearTextFormatting } from "./clearFormatting";

describe("clearFormatting (v11.4 P4)", () => {
  const schema = getSchema(createNoteExtensions());

  it("clears inline marks while keeping links when keepLinks is true", () => {
    const bold = schema.marks.bold.create();
    const color = schema.marks.textStyle.create({ color: "var(--note-c-red)" });
    const link = schema.marks.link.create({ href: "https://example.com" });
    const text = schema.text("Hello", [bold, color, link]);
    const doc = schema.nodes.doc.create(null, schema.nodes.paragraph.create(null, text));
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 1, 6),
    });

    const trKeep = clearTextFormatting(state, { keepLinks: true });
    assert.ok(trKeep);
    const marksAfterKeep = trKeep.doc.nodeAt(1)?.marks ?? [];
    assert.deepEqual(marksAfterKeep.map((m) => m.type.name), ["link"]);

    const trDrop = clearTextFormatting(state, { keepLinks: false });
    assert.ok(trDrop);
    const marksAfterDrop = trDrop.doc.nodeAt(1)?.marks ?? [];
    assert.equal(marksAfterDrop.length, 0);
  });

  it("clears the current block when selection is empty (cursor)", () => {
    const bold = schema.marks.bold.create();
    const doc = schema.nodes.doc.create(
      null,
      schema.nodes.paragraph.create(null, schema.text("Word", [bold]))
    );
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 2),
    });

    const tr = clearTextFormatting(state, { keepLinks: true });
    assert.ok(tr);
    assert.equal(tr.doc.nodeAt(1)?.marks.length, 0);
  });

  it("returns null when there is nothing to clear", () => {
    const doc = schema.nodes.doc.create(
      null,
      schema.nodes.paragraph.create(null, schema.text("Plain text"))
    );
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 1, 6),
    });

    assert.equal(clearTextFormatting(state, { keepLinks: true }), null);
    assert.equal(clearBlockFormatting(state), null);
    assert.equal(clearAllFormatting(state), null);
  });

  it("converts headings and code blocks to paragraphs and clears alignment", () => {
    const heading = schema.nodes.heading.create(
      { level: 2, textAlign: "center" },
      schema.text("Title")
    );
    const para = schema.nodes.paragraph.create({ textAlign: "right" }, schema.text("Body"));
    const doc = schema.nodes.doc.create(null, [heading, para]);
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 1, doc.content.size - 1),
    });

    const tr = clearBlockFormatting(state);
    assert.ok(tr);
    assert.equal(tr.doc.child(0).type.name, "paragraph");
    assert.equal(tr.doc.child(0).attrs.textAlign, null);
    assert.equal(tr.doc.child(1).type.name, "paragraph");
    assert.equal(tr.doc.child(1).attrs.textAlign, null);
  });

  it("never breaks tables or lists when clearing formatting", () => {
    const bold = schema.marks.bold.create();
    const cell1 = schema.nodes.tableCell.create(
      null,
      schema.nodes.heading.create({ level: 3, textAlign: "center" }, schema.text("Cell A", [bold]))
    );
    const cell2 = schema.nodes.tableCell.create(
      null,
      schema.nodes.paragraph.create(null, schema.text("Cell B", [bold]))
    );
    const table = schema.nodes.table.create(null, schema.nodes.tableRow.create(null, [cell1, cell2]));
    const listItem = schema.nodes.listItem.create(
      null,
      schema.nodes.paragraph.create(null, schema.text("Item", [bold]))
    );
    const list = schema.nodes.bulletList.create(null, listItem);
    const doc = schema.nodes.doc.create(null, [table, list]);

    // Inside a table cell selection across both cells.
    const cellSelection = CellSelection.create(doc, 2, 2 + cell1.nodeSize);
    const tableState = EditorState.create({ doc, selection: cellSelection });
    const trTable = clearAllFormatting(tableState);
    assert.ok(trTable);
    assert.equal(trTable.doc.firstChild?.type.name, "table");
    const newCell1 = trTable.doc.firstChild?.firstChild?.firstChild;
    assert.equal(newCell1?.type.name, "tableCell");
    assert.equal(newCell1?.firstChild?.type.name, "paragraph");
    assert.equal(newCell1?.firstChild?.attrs.textAlign, null);
    assert.equal(newCell1?.firstChild?.firstChild?.marks.length, 0);

    // Inside a list item.
    const listPos = table.nodeSize + 3;
    const listState = EditorState.create({
      doc,
      selection: TextSelection.create(doc, listPos, listPos + 4),
    });
    const trList = clearAllFormatting(listState);
    assert.ok(trList);
    assert.equal(trList.doc.child(1).type.name, "bulletList");
    assert.equal(trList.doc.child(1).firstChild?.type.name, "listItem");
    assert.equal(trList.doc.child(1).firstChild?.firstChild?.firstChild?.marks.length, 0);
  });
});
