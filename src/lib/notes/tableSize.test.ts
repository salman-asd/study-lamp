import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DOMParser as ProseMirrorDOMParser, DOMSerializer } from "@tiptap/pm/model";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";

import { createNoteExtensions } from "./editorExtensions";
import {
  buildEqualizeColumnsTr,
  buildResetTableStyleTr,
  buildSetColumnWidthTr,
  buildSetRowHeightTr,
  clampBorderWidth,
  clampColWidth,
  clampRowHeight,
  resetTableStyle,
} from "./tableSize";

describe("tableSize and borders (v11.4 P5)", () => {
  const schema = getSchema(createNoteExtensions());

  it("clamps column width, row height and border width bounds", () => {
    assert.equal(clampColWidth(10), 56);
    assert.equal(clampColWidth(1200), 800);
    assert.equal(clampColWidth(180.6), 181);
    assert.equal(clampColWidth(Number.NaN), 56);

    assert.equal(clampRowHeight(8), 28);
    assert.equal(clampRowHeight(1500), 800);
    assert.equal(clampRowHeight(64.4), 64);
    assert.equal(clampRowHeight(Number.NaN), 28);

    assert.equal(clampBorderWidth(-2), 0);
    assert.equal(clampBorderWidth(9), 4);
    assert.equal(clampBorderWidth(2), 2);
    assert.equal(clampBorderWidth(Number.NaN), 1);
  });

  it("updates every cell of one column including a merged cell", () => {
    const cell = (text: string, attrs?: Record<string, unknown>) =>
      schema.nodes.tableCell.create(attrs ?? null, schema.nodes.paragraph.create(null, schema.text(text)));
    const row1 = schema.nodes.tableRow.create(null, [cell("A1"), cell("B1"), cell("C1")]);
    const row2 = schema.nodes.tableRow.create(null, [
      cell("A2-B2", { colspan: 2 }),
      cell("C2"),
    ]);
    const table = schema.nodes.table.create(null, [row1, row2]);
    const doc = schema.nodes.doc.create(null, table);

    // Put cursor inside B1 (column index 1).
    const b1Pos = 1 + 1 + row1.firstChild!.nodeSize + 2;
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, b1Pos) });

    const tr = buildSetColumnWidthTr(state, 1, 160);
    assert.ok(tr);
    const updatedTable = tr.doc.firstChild!;
    assert.deepEqual(updatedTable.child(0).child(1).attrs.colwidth, [160]);
    assert.deepEqual(updatedTable.child(1).child(0).attrs.colwidth, [0, 160]);
    assert.equal(updatedTable.child(0).child(0).attrs.colwidth, null);

    // Equalize clears colwidth across all cells.
    const nextState = state.apply(tr);
    const eqTr = buildEqualizeColumnsTr(nextState);
    assert.ok(eqTr);
    assert.equal(eqTr.doc.firstChild!.child(0).child(1).attrs.colwidth, null);
    assert.equal(eqTr.doc.firstChild!.child(1).child(0).attrs.colwidth, null);
  });

  it("sets and clears rowHeight on a tableRow", () => {
    const cell = (text: string) =>
      schema.nodes.tableCell.create(null, schema.nodes.paragraph.create(null, schema.text(text)));
    const table = schema.nodes.table.create(null, [
      schema.nodes.tableRow.create(null, [cell("1"), cell("2")]),
      schema.nodes.tableRow.create(null, [cell("3"), cell("4")]),
    ]);
    const doc = schema.nodes.doc.create(null, table);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });

    const tr = buildSetRowHeightTr(state, 1, 120);
    assert.ok(tr);
    assert.equal(tr.doc.firstChild!.child(1).attrs.rowHeight, 120);

    const clearTr = buildSetRowHeightTr(state.apply(tr), 1, null);
    assert.ok(clearTr);
    assert.equal(clearTr.doc.firstChild!.child(1).attrs.rowHeight, null);
  });

  it("resets all table, row and cell styles in resetTableStyle and buildResetTableStyleTr", () => {
    const styledCell = schema.nodes.tableCell.create(
      {
        colwidth: [200],
        backgroundColor: "var(--note-h-blue)",
        cellBorderWidth: 3,
        cellBorderColor: "#dc2626",
      },
      schema.nodes.paragraph.create(null, schema.text("Styled"))
    );
    const styledRow = schema.nodes.tableRow.create({ rowHeight: 90 }, [styledCell]);
    const styledTable = schema.nodes.table.create(
      { borderStyle: "rows", borderWidth: 3, borderColor: "#1d4ed8" },
      [styledRow]
    );

    const cleaned = resetTableStyle(styledTable);
    assert.equal(cleaned.attrs.borderStyle, "grid");
    assert.equal(cleaned.attrs.borderWidth, 1);
    assert.equal(cleaned.attrs.borderColor, null);
    assert.equal(cleaned.firstChild!.attrs.rowHeight, null);
    assert.equal(cleaned.firstChild!.firstChild!.attrs.colwidth, null);
    assert.equal(cleaned.firstChild!.firstChild!.attrs.backgroundColor, null);
    assert.equal(cleaned.firstChild!.firstChild!.attrs.cellBorderWidth, null);
    assert.equal(cleaned.firstChild!.firstChild!.attrs.cellBorderColor, null);

    const doc = schema.nodes.doc.create(null, styledTable);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    const tr = buildResetTableStyleTr(state);
    assert.ok(tr);
    const after = tr.doc.firstChild!;
    assert.equal(after.attrs.borderStyle, "grid");
    assert.equal(after.firstChild!.attrs.rowHeight, null);
    assert.equal(after.firstChild!.firstChild!.attrs.cellBorderColor, null);
    assert.equal(buildResetTableStyleTr(state.apply(tr)), null);
  });

  it("accepts valid table/cell attrs and drops unsafe colours on HTML parse/render", () => {
    const cell = schema.nodes.tableCell.create(
      {
        backgroundColor: "var(--note-h-teal)",
        cellBorderWidth: 2,
        cellBorderColor: "#ff0000",
      },
      schema.nodes.paragraph.create(null, schema.text("Hi"))
    );
    const badCell = schema.nodes.tableCell.create(
      {
        backgroundColor: "red; position:fixed",
        cellBorderColor: "url(x)",
      },
      schema.nodes.paragraph.create(null, schema.text("Bad"))
    );
    const row = schema.nodes.tableRow.create({ rowHeight: 80 }, [cell, badCell]);
    const table = schema.nodes.table.create(
      { borderStyle: "outer", borderWidth: 2, borderColor: "rgb(10 20 30 / 0.8)" },
      [row]
    );
    const json = table.toJSON();
    const parsed = schema.nodeFromJSON(json);
    assert.equal(parsed.attrs.borderStyle, "outer");
    assert.equal(parsed.attrs.borderWidth, 2);
    assert.equal(parsed.attrs.borderColor, "rgb(10 20 30 / 0.8)");
    assert.equal(parsed.firstChild?.attrs.rowHeight, 80);
    assert.equal(parsed.firstChild?.firstChild?.attrs.cellBorderColor, "#ff0000");

    // Verify renderHTML never emits invalid colours.
    assert.ok(DOMSerializer.fromSchema(schema));
    assert.ok(ProseMirrorDOMParser.fromSchema(schema));
    const cellSpec = schema.nodes.tableCell.spec.toDOM!(badCell);
    const serialized = JSON.stringify(cellSpec);
    assert.equal(serialized.includes("position:fixed"), false);
    assert.equal(serialized.includes("url(x)"), false);
  });
});
