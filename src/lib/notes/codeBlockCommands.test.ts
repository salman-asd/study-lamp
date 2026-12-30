import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema } from "@tiptap/core";
import { DOMSerializer } from "@tiptap/pm/model";
import { history, undo } from "@tiptap/pm/history";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createNoteExtensions } from "./editorExtensions";
import {
  buildDeleteCodeBlockTr,
  buildSetCodeBlockTr,
  buildTurnCodeBlockIntoTextTr,
} from "./codeBlockCommands";

describe("codeBlockCommands", () => {
  const schema = getSchema(createNoteExtensions());

  it("converts several selected paragraphs into ONE code block keeping real blank lines", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "SELECT *" }] },
        { type: "paragraph", content: [{ type: "text", text: "FROM users" }] },
        { type: "paragraph" },
        { type: "paragraph", content: [{ type: "text", text: "WHERE active = 1;" }] },
      ],
    });
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 1, doc.content.size - 1),
    });
    const tr = buildSetCodeBlockTr(state, { language: "sql" });
    assert.ok(tr);
    assert.equal(tr.doc.childCount, 1);
    assert.equal(tr.doc.firstChild?.type.name, "codeBlock");
    assert.equal(tr.doc.firstChild?.attrs.language, "sql");
    assert.equal(
      tr.doc.firstChild?.textContent,
      "SELECT *\nFROM users\n\nWHERE active = 1;",
    );
  });

  it("converts selected list items into ONE code block", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "line 1" }] }] },
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "line 2" }] }] },
          ],
        },
      ],
    });
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 3, doc.content.size - 3),
    });
    const tr = buildSetCodeBlockTr(state);
    assert.ok(tr);
    assert.equal(tr.doc.childCount, 1);
    assert.equal(tr.doc.firstChild?.type.name, "codeBlock");
    assert.equal(tr.doc.firstChild?.textContent, "line 1\nline 2");
  });

  it("turns a code block back into text paragraphs preserving blank lines", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "codeBlock",
          attrs: { language: "sql" },
          content: [{ type: "text", text: "SELECT 1;\n\nSELECT 2;" }],
        },
      ],
    });
    const state = EditorState.create({ doc });
    const tr = buildTurnCodeBlockIntoTextTr(state, 0);
    assert.ok(tr);
    assert.equal(tr.doc.childCount, 3);
    assert.equal(tr.doc.child(0).type.name, "paragraph");
    assert.equal(tr.doc.child(0).textContent, "SELECT 1;");
    assert.equal(tr.doc.child(1).textContent, "");
    assert.equal(tr.doc.child(2).textContent, "SELECT 2;");
  });

  it("deletes a code block cleanly even when it is the only block in the document, and Ctrl+Z undoes it", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "codeBlock", content: [{ type: "text", text: "console.log(1);" }] },
      ],
    });
    const state = EditorState.create({ doc, plugins: [history()] });
    const tr = buildDeleteCodeBlockTr(state, 0);
    assert.ok(tr);
    const deletedState = state.apply(tr);
    assert.equal(deletedState.doc.childCount, 1);
    assert.equal(deletedState.doc.firstChild?.type.name, "paragraph");
    assert.equal(deletedState.doc.firstChild?.textContent, "");

    let undoneState: EditorState | null = null;
    const didUndo = undo(deletedState, (undoTr) => {
      undoneState = deletedState.apply(undoTr);
    });
    assert.equal(didUndo, true);
    assert.ok(undoneState);
    assert.equal((undoneState as EditorState).doc.firstChild?.type.name, "codeBlock");
    assert.equal((undoneState as EditorState).doc.firstChild?.textContent, "console.log(1);");
  });

  it("sets spellcheck=false, autocorrect=off, autocapitalize=off on code blocks and inline code", () => {
    const specPre = schema.nodes.codeBlock.spec.toDOM?.(
      schema.nodes.codeBlock.create({ language: "sql" }, schema.text("SELECT 1")),
    ) as unknown as readonly unknown[];
    const preAttrs = specPre[1] as Record<string, unknown>;
    const codeSpec = specPre[2] as readonly unknown[];
    const codeAttrs = codeSpec[1] as Record<string, unknown>;
    assert.equal(preAttrs.spellcheck, "false");
    assert.equal(preAttrs.autocorrect, "off");
    assert.equal(preAttrs.autocapitalize, "off");
    assert.equal(codeAttrs.spellcheck, "false");
    assert.equal(codeAttrs.autocorrect, "off");
    assert.equal(codeAttrs.autocapitalize, "off");

    const inlineCodeSpec = schema.marks.code.spec.toDOM?.(
      schema.marks.code.create(),
      true,
    ) as unknown as readonly unknown[];
    const inlineAttrs = inlineCodeSpec[1] as Record<string, unknown>;
    assert.equal(inlineAttrs.spellcheck, "false");
    assert.equal(inlineAttrs.autocorrect, "off");
    assert.equal(inlineAttrs.autocapitalize, "off");
    assert.ok(DOMSerializer.fromSchema(schema));
  });
});
