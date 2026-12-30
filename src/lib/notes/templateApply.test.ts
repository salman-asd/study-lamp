import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { undo } from "@tiptap/pm/history";

import { createNoteExtensions } from "./editorExtensions";
import {
  buildApplyTemplateTransaction,
  isNoteDocEmpty,
  resolveAppliedPageTitle,
} from "./templateApply";
import { findTemplate } from "./templates";

describe("templateApply", () => {
  const schema = getSchema(createNoteExtensions());
  const studyTemplate = findTemplate("general-study")!.build(new Date(2026, 4, 4));

  function stateFromJson(json: unknown, anchorPos?: number): EditorState {
    const doc = schema.nodeFromJSON(json);
    const state = EditorState.create({
      doc,
      schema,
      plugins: createNoteExtensions()
        .flatMap((ext) => {
          const anyExt = ext as { config?: { addProseMirrorPlugins?: () => unknown[] } };
          return anyExt.config?.addProseMirrorPlugins ? [] : [];
        }),
    });
    if (anchorPos !== undefined) {
      return state.apply(state.tr.setSelection(TextSelection.create(state.doc, anchorPos)));
    }
    return state;
  }

  it("detects empty vs non-empty docs", () => {
    const empty = schema.nodeFromJSON({ type: "doc", content: [{ type: "paragraph" }] });
    assert.equal(isNoteDocEmpty(empty), true);

    const withText = schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }],
    });
    assert.equal(isNoteDocEmpty(withText), false);

    const withRule = schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "horizontalRule" }],
    });
    assert.equal(isNoteDocEmpty(withRule), false);
  });

  it("fills an empty page directly and replaces existing content in replace mode", () => {
    const emptyState = stateFromJson({ type: "doc", content: [{ type: "paragraph" }] });
    const trFill = buildApplyTemplateTransaction(emptyState, studyTemplate, "cursor")!;
    assert.ok(trFill);
    const filled = emptyState.apply(trFill);
    assert.match(filled.doc.textContent, /Topic/);
    assert.match(filled.doc.textContent, /Key ideas/);

    const existingState = stateFromJson({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Old notes" }] }],
    });
    const trReplace = buildApplyTemplateTransaction(existingState, studyTemplate, "replace")!;
    const replaced = existingState.apply(trReplace);
    assert.ok(!replaced.doc.textContent.includes("Old notes"));
    assert.match(replaced.doc.textContent, /Topic/);
  });

  it("inserts at end without overwriting existing blocks", () => {
    const existingState = stateFromJson({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Intro" }] }],
    });
    const trEnd = buildApplyTemplateTransaction(existingState, studyTemplate, "end")!;
    const appended = existingState.apply(trEnd);
    assert.equal(appended.doc.firstChild?.textContent, "Intro");
    assert.match(appended.doc.textContent, /Intro.*Topic/);
  });

  it("never splits a table cell or code block when inserting at cursor", () => {
    // Cursor inside a table cell
    const tableDoc = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Cell A" }] }],
                },
              ],
            },
          ],
        },
      ],
    };
    const tableState = stateFromJson(tableDoc, 4);
    const trTable = buildApplyTemplateTransaction(tableState, studyTemplate, "cursor")!;
    const afterTable = tableState.apply(trTable);
    assert.equal(afterTable.doc.firstChild?.type.name, "table");
    assert.equal(afterTable.doc.firstChild?.textContent, "Cell A");
    assert.equal(afterTable.doc.child(1).type.name, "heading");

    // Cursor inside a code block
    const codeDoc = {
      type: "doc",
      content: [
        { type: "codeBlock", content: [{ type: "text", text: "const x = 1;" }] },
      ],
    };
    const codeState = stateFromJson(codeDoc, 5);
    const trCode = buildApplyTemplateTransaction(codeState, studyTemplate, "cursor")!;
    const afterCode = codeState.apply(trCode);
    assert.equal(afterCode.doc.firstChild?.type.name, "codeBlock");
    assert.equal(afterCode.doc.firstChild?.textContent, "const x = 1;");
    assert.equal(afterCode.doc.child(1).type.name, "heading");
  });

  it("replaces an empty paragraph at cursor cleanly and reverts in one Undo step", () => {
    const starter = createNoteExtensions().find((ext) => ext.name === "starterKit");
    assert.ok(starter);
    // Use ProseMirror's history plugin to verify single-step undo of the transaction.
    const { history } = require("@tiptap/pm/history") as typeof import("@tiptap/pm/history");
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Before" }] },
        { type: "paragraph" },
        { type: "paragraph", content: [{ type: "text", text: "After" }] },
      ],
    });
    const base = EditorState.create({
      doc,
      schema,
      plugins: [history()],
    });
    // Put cursor inside the middle empty paragraph (pos = 1 + 8 = 9).
    const withSel = base.apply(base.tr.setSelection(TextSelection.create(base.doc, 9)));
    const tr = buildApplyTemplateTransaction(withSel, studyTemplate, "cursor")!;
    const applied = withSel.apply(tr);
    assert.equal(applied.doc.firstChild?.textContent, "Before");
    assert.equal(applied.doc.child(1).type.name, "heading");
    assert.equal(applied.doc.lastChild?.textContent, "After");

    let undone: EditorState | null = null;
    undo(applied, (undoTr) => {
      undone = applied.apply(undoTr);
    });
    assert.ok(undone);
    assert.equal((undone as EditorState).doc.toJSON().content.length, 3);
    assert.equal((undone as EditorState).doc.textContent, "BeforeAfter");
  });

  it("sets title only when current title is Untitled or empty", () => {
    assert.equal(resolveAppliedPageTitle("Untitled", "Lecture Notes"), "Lecture Notes");
    assert.equal(resolveAppliedPageTitle("  ", "Lecture Notes"), "Lecture Notes");
    assert.equal(resolveAppliedPageTitle("Physics 101", "Lecture Notes"), "Physics 101");
  });
});
