import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";

import { createNoteExtensions } from "./editorExtensions";
import { applyStyle, captureStyle, describeStyle, isSnapshotEmpty } from "./formatPainter";

describe("formatPainter (v11.4 P6)", () => {
  const schema = getSchema(createNoteExtensions());

  it("captures marks (except link) and applies them while preserving target links and text", () => {
    const bold = schema.marks.bold.create();
    const color = schema.marks.textStyle.create({ color: "var(--note-c-red)" });
    const linkA = schema.marks.link.create({ href: "https://source.example" });
    const linkB = schema.marks.link.create({ href: "https://target.example" });
    const italic = schema.marks.italic.create();

    const doc = schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(null, schema.text("Source", [bold, color, linkA])),
      schema.nodes.paragraph.create(null, schema.text("Target", [italic, linkB])),
    ]);

    const sourceState = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 1, 7),
    });
    const snap = captureStyle(sourceState);
    assert.deepEqual(snap.marks.map((m) => m.type).sort(), ["bold", "textStyle"]);
    assert.equal(describeStyle(snap), "Red, Bold");

    const targetStart = doc.child(0).nodeSize + 1;
    const targetState = EditorState.create({
      doc,
      selection: TextSelection.create(doc, targetStart, targetStart + 6),
    });
    const tr = applyStyle(targetState, snap, { includeBlock: false });
    assert.ok(tr);

    const targetNode = tr.doc.child(1).firstChild!;
    assert.equal(targetNode.text, "Target");
    const markNames = targetNode.marks.map((m) => m.type.name).sort();
    assert.deepEqual(markNames, ["bold", "link", "textStyle"]);
    assert.equal(targetNode.marks.find((m) => m.type.name === "link")?.attrs.href, "https://target.example");
  });

  it("only copies and applies heading level/alignment when includeBlock is true", () => {
    const doc = schema.nodes.doc.create(null, [
      schema.nodes.heading.create({ level: 2, textAlign: "center" }, schema.text("Head")),
      schema.nodes.paragraph.create(null, schema.text("Body")),
    ]);
    const snap = captureStyle(
      EditorState.create({ doc, selection: TextSelection.create(doc, 1, 5) })
    );
    const bodyStart = doc.child(0).nodeSize + 1;
    const targetState = EditorState.create({
      doc,
      selection: TextSelection.create(doc, bodyStart, bodyStart + 4),
    });

    assert.equal(applyStyle(targetState, snap, { includeBlock: false }), null);

    const trBlock = applyStyle(targetState, snap, { includeBlock: true });
    assert.ok(trBlock);
    assert.equal(trBlock.doc.child(1).type.name, "heading");
    assert.equal(trBlock.doc.child(1).attrs.level, 2);
    assert.equal(trBlock.doc.child(1).attrs.textAlign, "center");
  });

  it("skips code blocks and returns null on empty selection outside cells", () => {
    const bold = schema.marks.bold.create();
    const doc = schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(null, schema.text("Bold", [bold])),
      schema.nodes.codeBlock.create(null, schema.text("const x = 1;")),
    ]);
    const snap = captureStyle(
      EditorState.create({ doc, selection: TextSelection.create(doc, 1, 5) })
    );

    // Empty selection -> null.
    const emptyTarget = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 2),
    });
    assert.equal(applyStyle(emptyTarget, snap, { includeBlock: false }), null);

    // Code block target -> skipped -> null.
    const codeStart = doc.child(0).nodeSize + 1;
    const codeTarget = EditorState.create({
      doc,
      selection: TextSelection.create(doc, codeStart, codeStart + 5),
    });
    assert.equal(applyStyle(codeTarget, snap, { includeBlock: true }), null);
  });

  it("copies and applies table cell style to a CellSelection and sanitizes colours", () => {
    const cell1 = schema.nodes.tableCell.create(
      {
        backgroundColor: "var(--note-h-green)",
        cellBorderWidth: 2,
        cellBorderColor: "#16a34a",
      },
      schema.nodes.paragraph.create(null, schema.text("A"))
    );
    const cell2 = schema.nodes.tableCell.create(
      null,
      schema.nodes.paragraph.create(null, schema.text("B"))
    );
    const cell3 = schema.nodes.tableCell.create(
      null,
      schema.nodes.paragraph.create(null, schema.text("C"))
    );
    const table = schema.nodes.table.create(null, schema.nodes.tableRow.create(null, [cell1, cell2, cell3]));
    const doc = schema.nodes.doc.create(null, table);

    const snap = captureStyle(EditorState.create({ doc, selection: TextSelection.create(doc, 4) }));
    assert.equal(snap.cell?.backgroundColor, "var(--note-h-green)");
    assert.equal(snap.cell?.cellBorderWidth, 2);
    assert.equal(snap.cell?.cellBorderColor, "#16a34a");

    // Inject an unsafe colour into a snapshot and verify applyStyle drops it.
    const tampered = {
      marks: [{ type: "textStyle", attrs: { color: "red; position:fixed" } }],
      block: null,
      cell: { backgroundColor: "url(x)", cellBorderWidth: 3, cellBorderColor: "#dc2626" },
    };
    const cell2Pos = 2 + cell1.nodeSize;
    const cell3Pos = cell2Pos + cell2.nodeSize;
    const cellSel = CellSelection.create(doc, cell2Pos, cell3Pos);
    const targetState = EditorState.create({ doc, selection: cellSel });
    const tr = applyStyle(targetState, tampered, { includeBlock: false });
    assert.ok(tr);

    const updatedCell2 = tr.doc.firstChild!.firstChild!.child(1);
    const updatedCell3 = tr.doc.firstChild!.firstChild!.child(2);
    assert.equal(updatedCell2.attrs.backgroundColor, null);
    assert.equal(updatedCell2.attrs.cellBorderWidth, 3);
    assert.equal(updatedCell2.attrs.cellBorderColor, "#dc2626");
    assert.equal(updatedCell3.attrs.cellBorderColor, "#dc2626");
  });

  it("reports empty snapshot accurately", () => {
    const doc = schema.nodes.doc.create(null, schema.nodes.paragraph.create(null, schema.text("Plain")));
    const snap = captureStyle(EditorState.create({ doc, selection: TextSelection.create(doc, 1, 5) }));
    assert.equal(isSnapshotEmpty(snap, { includeBlock: false }), true);
    assert.equal(isSnapshotEmpty(snap, { includeBlock: true }), true);
  });
});
