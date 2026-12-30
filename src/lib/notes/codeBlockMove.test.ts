import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema } from "@tiptap/core";
import { history, undo } from "@tiptap/pm/history";
import { EditorState } from "@tiptap/pm/state";
import { createNoteExtensions } from "./editorExtensions";
import {
  buildMoveCodeBlockStepTr,
  buildMoveCodeBlockToPosTr,
  canMoveCodeBlock,
  findValidCodeBlockDropPos,
  isNoOpCodeBlockDrop,
} from "./codeBlockMove";

describe("codeBlockMove", () => {
  const schema = getSchema(createNoteExtensions());

  it("moves a code block to any valid block drop position and undoes with one Ctrl+Z", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "First" }] },
        {
          type: "codeBlock",
          attrs: { language: "sql", width: 420, height: 180 },
          content: [{ type: "text", text: "SELECT 1;" }],
        },
        { type: "paragraph", content: [{ type: "text", text: "Last" }] },
      ],
    });

    const sourcePos = doc.child(0).nodeSize;
    const endPos = doc.content.size;
    const dropPos = findValidCodeBlockDropPos(doc, sourcePos, endPos);
    assert.equal(dropPos, endPos);
    assert.equal(isNoOpCodeBlockDrop(doc, sourcePos, endPos), false);
    assert.equal(isNoOpCodeBlockDrop(doc, sourcePos, sourcePos), true);

    const state = EditorState.create({ doc, plugins: [history()] });
    const tr = buildMoveCodeBlockToPosTr(state, sourcePos, dropPos!);
    assert.ok(tr);
    const moved = state.apply(tr);

    assert.equal(moved.doc.child(0).textContent, "First");
    assert.equal(moved.doc.child(1).textContent, "Last");
    assert.equal(moved.doc.child(2).type.name, "codeBlock");
    assert.equal(moved.doc.child(2).attrs.language, "sql");
    assert.equal(moved.doc.child(2).attrs.width, 420);
    assert.equal(moved.doc.child(2).attrs.height, 180);

    let undone: EditorState | null = null;
    assert.equal(
      undo(moved, (undoTr) => {
        undone = moved.apply(undoTr);
      }),
      true,
    );
    assert.ok(undone);
    assert.equal((undone as EditorState).doc.child(0).textContent, "First");
    assert.equal((undone as EditorState).doc.child(1).type.name, "codeBlock");
    assert.equal((undone as EditorState).doc.child(2).textContent, "Last");
  });

  it("supports Move up and Move down and respects boundaries", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Top" }] },
        { type: "codeBlock", content: [{ type: "text", text: "code" }] },
        { type: "paragraph", content: [{ type: "text", text: "Bottom" }] },
      ],
    });
    const sourcePos = doc.child(0).nodeSize;
    const state = EditorState.create({ doc });

    assert.equal(canMoveCodeBlock(state, sourcePos, "up"), true);
    assert.equal(canMoveCodeBlock(state, sourcePos, "down"), true);

    const upTr = buildMoveCodeBlockStepTr(state, sourcePos, "up");
    assert.ok(upTr);
    const atTop = state.apply(upTr);
    assert.equal(atTop.doc.child(0).type.name, "codeBlock");
    assert.equal(canMoveCodeBlock(atTop, 0, "up"), false);

    const downTr = buildMoveCodeBlockStepTr(state, sourcePos, "down");
    assert.ok(downTr);
    const atBottom = state.apply(downTr);
    assert.equal(atBottom.doc.child(2).type.name, "codeBlock");
    const bottomPos = atBottom.doc.child(0).nodeSize + atBottom.doc.child(1).nodeSize;
    assert.equal(canMoveCodeBlock(atBottom, bottomPos, "down"), false);
  });

  it("prevents dropping inside a detailsSummary and lifts cleanly out of callouts", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "callout",
          attrs: { emoji: "💡", tone: "info" },
          content: [{ type: "codeBlock", content: [{ type: "text", text: "x = 1" }] }],
        },
        {
          type: "details",
          attrs: { open: true },
          content: [
            { type: "detailsSummary", content: [{ type: "text", text: "Summary" }] },
            { type: "detailsContent", content: [{ type: "paragraph", content: [{ type: "text", text: "Body" }] }] },
          ],
        },
      ],
    });
    const codePos = 1; // inside callout
    const summaryTextPos = doc.child(0).nodeSize + 2; // inside detailsSummary
    const drop = findValidCodeBlockDropPos(doc, codePos, summaryTextPos);
    assert.ok(drop !== null);
    const $drop = doc.resolve(drop);
    assert.notEqual($drop.parent.type.name, "detailsSummary");

    const state = EditorState.create({ doc });
    const moveUpOut = buildMoveCodeBlockStepTr(state, codePos, "up");
    assert.ok(moveUpOut);
    const next = state.apply(moveUpOut);
    assert.equal(next.doc.child(0).type.name, "codeBlock");
  });
});
