import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema } from "@tiptap/core";
import { history, undo } from "@tiptap/pm/history";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";

import { createNoteExtensions } from "./editorExtensions";
import {
  buildTaskProgressDecorations,
  computeTaskListProgress,
  createTaskProgressPlugin,
  findAdjacentTaskListJoinPositions,
} from "./taskProgress";

const schema = getSchema(createNoteExtensions());

function item(text: string, checked = false, nested: PMNode[] = []): PMNode {
  const para = schema.nodes.paragraph.create(null, text ? schema.text(text) : undefined);
  return schema.nodes.taskItem.create({ checked }, [para, ...nested]);
}

function taskList(...items: PMNode[]): PMNode {
  return schema.nodes.taskList.create(null, items);
}

function countTaskLists(doc: PMNode): number {
  let count = 0;
  doc.descendants((node) => {
    if (node.type.name === "taskList") count += 1;
  });
  return count;
}

describe("taskProgress (adjacent taskLists & badges)", () => {
  it("groups adjacent taskList siblings into one badge on the first item", () => {
    // Reproduces the split-list bug: 2 items in the first taskList + 4 items (1 checked)
    // in the adjacent second taskList previously showed "1/4" on the 3rd visible item.
    const doc = schema.nodes.doc.create(null, [
      taskList(item("One"), item("Two")),
      taskList(item("Three", true), item("Four"), item("Five"), item("Six")),
    ]);

    const badges = computeTaskListProgress(doc);
    assert.equal(badges.length, 1);
    assert.equal(badges[0].done, 1);
    assert.equal(badges[0].total, 6);
    // First item's first paragraph ("One"): taskList(0) -> taskItem(1) -> p(2) -> "One"(3..6)
    assert.equal(badges[0].pos, 6);

    const decos = buildTaskProgressDecorations(doc).find();
    assert.equal(decos.length, 1);
    assert.equal(decos[0].from, 6);
  });

  it("separates groups when anything (even an empty paragraph) sits between two lists", () => {
    const doc = schema.nodes.doc.create(null, [
      taskList(item("A1", true), item("A2"), item("A3")),
      schema.nodes.paragraph.create(),
      taskList(item("B1"), item("B2", true), item("B3", true)),
    ]);

    const badges = computeTaskListProgress(doc);
    assert.equal(badges.length, 2);
    assert.deepEqual(
      badges.map((b) => ({ done: b.done, total: b.total })),
      [
        { done: 1, total: 3 },
        { done: 2, total: 3 },
      ]
    );
  });

  it("hides the badge when fewer than 3 items exist, and shows it when adjacent lists reach 3", () => {
    const twoItems = schema.nodes.doc.create(null, [
      taskList(item("A")),
      taskList(item("B", true)),
    ]);
    assert.deepEqual(computeTaskListProgress(twoItems), []);

    const threeItems = schema.nodes.doc.create(null, [
      taskList(item("A")),
      taskList(item("B", true), item("C")),
    ]);
    const badges = computeTaskListProgress(threeItems);
    assert.equal(badges.length, 1);
    assert.equal(badges[0].done, 1);
    assert.equal(badges[0].total, 3);
  });

  it("counts nested task lists independently from their parent list", () => {
    const nested = taskList(item("Sub 1", true), item("Sub 2"), item("Sub 3"));
    const doc = schema.nodes.doc.create(null, [
      taskList(
        item("Main 1", false, [nested]),
        item("Main 2", true),
        item("Main 3", true)
      ),
    ]);

    const badges = computeTaskListProgress(doc);
    assert.equal(badges.length, 2);
    assert.equal(badges[0].done, 2);
    assert.equal(badges[0].total, 3);
    assert.equal(badges[1].done, 1);
    assert.equal(badges[1].total, 3);

    // Nested list with < 3 items does not get a badge and does not inflate outer count.
    const smallNested = taskList(item("Sub A", true), item("Sub B", true));
    const docSmallNested = schema.nodes.doc.create(null, [
      taskList(
        item("Main 1", false, [smallNested]),
        item("Main 2"),
        item("Main 3")
      ),
    ]);
    const smallBadges = computeTaskListProgress(docSmallNested);
    assert.equal(smallBadges.length, 1);
    assert.equal(smallBadges[0].done, 0);
    assert.equal(smallBadges[0].total, 3);
  });

  it("updates cleanly on add in the middle, delete in the middle, tick/untick, and delete first item", () => {
    let state = EditorState.create({
      doc: schema.nodes.doc.create(null, [
        taskList(item("First"), item("Second"), item("Third")),
      ]),
      plugins: [history(), createTaskProgressPlugin(() => true)],
    });

    // Add an item in the middle (after "First").
    const insertPos = 1 + state.doc.firstChild!.firstChild!.nodeSize;
    state = state.apply(state.tr.insert(insertPos, item("Middle", true)));
    let badges = computeTaskListProgress(state.doc);
    assert.equal(badges.length, 1);
    assert.deepEqual({ done: badges[0].done, total: badges[0].total }, { done: 1, total: 4 });
    assert.equal(badges[0].pos, 8); // "First" ends at 3 + 5 = 8

    // Delete the middle item.
    const middleNode = state.doc.firstChild!.child(1);
    state = state.apply(state.tr.delete(insertPos, insertPos + middleNode.nodeSize));
    badges = computeTaskListProgress(state.doc);
    assert.deepEqual({ done: badges[0].done, total: badges[0].total }, { done: 0, total: 3 });

    // Tick and untick the second item.
    const secondPos = 1 + state.doc.firstChild!.firstChild!.nodeSize;
    state = state.apply(state.tr.setNodeMarkup(secondPos, undefined, { checked: true }));
    badges = computeTaskListProgress(state.doc);
    assert.deepEqual({ done: badges[0].done, total: badges[0].total }, { done: 1, total: 3 });

    state = state.apply(state.tr.setNodeMarkup(secondPos, undefined, { checked: false }));
    badges = computeTaskListProgress(state.doc);
    assert.deepEqual({ done: badges[0].done, total: badges[0].total }, { done: 0, total: 3 });

    // Delete the first item -> drops to 2 items -> badge disappears.
    const firstNode = state.doc.firstChild!.firstChild!;
    state = state.apply(state.tr.delete(1, 1 + firstNode.nodeSize));
    assert.equal(computeTaskListProgress(state.doc).length, 0);

    // Deleting the first item of a 4-item list moves the badge to the new first item.
    let fourState = EditorState.create({
      doc: schema.nodes.doc.create(null, [
        taskList(item("One"), item("Two", true), item("Three"), item("Four")),
      ]),
      plugins: [history(), createTaskProgressPlugin(() => true)],
    });
    const oneSize = fourState.doc.firstChild!.firstChild!.nodeSize;
    fourState = fourState.apply(fourState.tr.delete(1, 1 + oneSize));
    const fourBadges = computeTaskListProgress(fourState.doc);
    assert.equal(fourBadges.length, 1);
    assert.equal(fourBadges[0].done, 1);
    assert.equal(fourBadges[0].total, 3);
    assert.equal(fourBadges[0].pos, 6); // "Two" ends at 3 + 3 = 6
  });

  it("joins adjacent taskLists when deleting the line between two lists, keeps cursor, and undoes in one step", () => {
    const list1 = taskList(item("Alpha"), item("Beta"));
    const spacer = schema.nodes.paragraph.create();
    const list2 = taskList(item("Gamma", true), item("Delta"));
    const doc = schema.nodes.doc.create(null, [list1, spacer, list2]);

    const spacerPos = list1.nodeSize;
    const cursorInList2 = spacerPos + spacer.nodeSize + 3; // start of "Gamma"
    let state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, cursorInList2),
      plugins: [history(), createTaskProgressPlugin(() => true)],
    });

    // User deletes the empty paragraph between the two lists.
    state = state.apply(state.tr.delete(spacerPos, spacerPos + spacer.nodeSize));

    // Lists are joined into a single taskList with 4 items.
    assert.equal(countTaskLists(state.doc), 1);
    assert.equal(findAdjacentTaskListJoinPositions(state.doc).length, 0);
    assert.equal(state.doc.firstChild?.childCount, 4);

    // Cursor stayed at the start of "Gamma" (did not jump).
    assert.equal(state.selection.$from.parent.textContent, "Gamma");
    assert.equal(state.selection.$from.parentOffset, 0);

    // Badge sits on the first item ("Alpha") with 1/4.
    const badges = computeTaskListProgress(state.doc);
    assert.equal(badges.length, 1);
    assert.deepEqual({ done: badges[0].done, total: badges[0].total }, { done: 1, total: 4 });
    assert.equal(badges[0].pos, 8); // "Alpha" ends at 3 + 5 = 8

    // Single undo restores both the join and the deleted spacer paragraph.
    const undone = undo(state, (tr) => {
      state = state.apply(tr);
    });
    assert.equal(undone, true);
    assert.equal(countTaskLists(state.doc), 2);
    assert.equal(state.doc.childCount, 3);
    assert.equal(state.doc.child(1).type.name, "paragraph");
  });

  it("never joins on initial load, remote/draft restore, or read-only mode", () => {
    const splitDoc = schema.nodes.doc.create(null, [
      taskList(item("One"), item("Two")),
      taskList(item("Three", true), item("Four")),
    ]);
    const emptyDoc = schema.nodes.doc.create(null, [schema.nodes.paragraph.create()]);

    // Simulated setContent(..., { emitUpdate: false }) -> preventUpdate meta
    const loadedState = EditorState.create({
      doc: emptyDoc,
      plugins: [history(), createTaskProgressPlugin(() => true)],
    });
    const loadTr = loadedState.tr
      .replaceWith(0, loadedState.doc.content.size, splitDoc.content)
      .setMeta("preventUpdate", true);
    const afterLoad = loadedState.apply(loadTr);
    assert.equal(countTaskLists(afterLoad.doc), 2);
    assert.equal(computeTaskListProgress(afterLoad.doc)[0].total, 4);

    // Read-only mode: even a doc-changing transaction does not auto-join
    const roState = EditorState.create({
      doc: emptyDoc,
      plugins: [history(), createTaskProgressPlugin(() => false)],
    });
    const roTr = roState.tr.replaceWith(0, roState.doc.content.size, splitDoc.content);
    const afterRo = roState.apply(roTr);
    assert.equal(countTaskLists(afterRo.doc), 2);
  });
});
