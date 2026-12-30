/**
 * A "3/5" progress chip at the end of a to-do list's first line (v11.3 N4).
 * Pure ProseMirror decoration + adjacent-list healing: the count is computed
 * from the document and is never stored, so it cannot drift from checkboxes.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { canJoin } from "@tiptap/pm/transform";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";

const MIN_ITEMS = 3;
const TASK_PROGRESS_PLUGIN_KEY = new PluginKey("taskListProgress");
const TASK_LIST_JOIN_META = "taskListProgressJoin";

export interface TaskProgressBadge {
  pos: number;
  done: number;
  total: number;
}

function firstItemParagraphEnd(taskList: PMNode, taskListPos: number): number | null {
  const firstItem = taskList.firstChild;
  if (!firstItem || firstItem.type.name !== "taskItem") return null;
  const firstParagraph = firstItem.firstChild;
  if (!firstParagraph) return null;
  // taskList(pos) + taskItem(+1) + paragraph(+2) + content starts at +3.
  return taskListPos + 3 + firstParagraph.content.size;
}

function walkTaskListGroups(
  parent: PMNode,
  contentStartPos: number,
  badges: TaskProgressBadge[]
): void {
  let group: { widgetPos: number | null; done: number; total: number } | null = null;

  const flushGroup = () => {
    if (group && group.widgetPos !== null && group.total >= MIN_ITEMS) {
      badges.push({ pos: group.widgetPos, done: group.done, total: group.total });
    }
    group = null;
  };

  parent.forEach((child, offset) => {
    const childPos = contentStartPos + offset;
    if (child.type.name === "taskList") {
      if (!group) {
        group = {
          widgetPos: firstItemParagraphEnd(child, childPos),
          done: 0,
          total: 0,
        };
      } else if (group.widgetPos === null) {
        group.widgetPos = firstItemParagraphEnd(child, childPos);
      }

      child.forEach((item) => {
        if (item.type.name !== "taskItem") return;
        group!.total += 1;
        if (item.attrs.checked) group!.done += 1;
      });
    } else {
      flushGroup();
    }

    if (!child.isLeaf && child.childCount > 0) {
      walkTaskListGroups(child, childPos + 1, badges);
    }
  });

  flushGroup();
}

/**
 * Pure computation of task progress badges. Walks every parent's children and
 * treats consecutive `taskList` siblings as one logical group; any non-taskList
 * sibling (even an empty paragraph) ends the group. Nested lists count separately.
 */
export function computeTaskListProgress(doc: PMNode): TaskProgressBadge[] {
  const badges: TaskProgressBadge[] = [];
  walkTaskListGroups(doc, 0, badges);
  badges.sort((a, b) => a.pos - b.pos);
  return badges;
}

export function buildTaskProgressDecorations(doc: PMNode): DecorationSet {
  const decorations = computeTaskListProgress(doc).map((badge) =>
    Decoration.widget(
      badge.pos,
      () => {
        const span = document.createElement("span");
        span.className = "note-task-progress";
        span.textContent = `${badge.done}/${badge.total}`;
        span.setAttribute("aria-label", `${badge.done} of ${badge.total} done`);
        span.contentEditable = "false";
        return span;
      },
      {
        side: 1,
        key: `task-progress:${badge.pos}:${badge.done}:${badge.total}`,
      }
    )
  );
  return DecorationSet.create(doc, decorations);
}

function collectAdjacentTaskListJoins(
  parent: PMNode,
  contentStartPos: number,
  positions: number[]
): void {
  let prevWasTaskList = false;

  parent.forEach((child, offset) => {
    const childPos = contentStartPos + offset;
    const isTaskList = child.type.name === "taskList";
    if (isTaskList && prevWasTaskList) {
      positions.push(childPos);
    }
    prevWasTaskList = isTaskList;

    if (!child.isLeaf && child.childCount > 0) {
      collectAdjacentTaskListJoins(child, childPos + 1, positions);
    }
  });
}

/** Find every boundary position where two adjacent `taskList` siblings meet. */
export function findAdjacentTaskListJoinPositions(doc: PMNode): number[] {
  const positions: number[] = [];
  collectAdjacentTaskListJoins(doc, 0, positions);
  return positions;
}

function isUserDocEditTransaction(tr: Transaction): boolean {
  if (!tr.docChanged) return false;
  if (tr.getMeta(TASK_LIST_JOIN_META)) return false;
  if (tr.getMeta("preventUpdate")) return false;
  if (tr.getMeta("history$")) return false;
  if (tr.getMeta("addToHistory") === false) return false;
  return true;
}

export function joinAdjacentTaskLists(
  transactions: readonly Transaction[],
  newState: EditorState,
  isEditable: boolean
): Transaction | null {
  if (!isEditable) return null;
  if (transactions.some((tr) => tr.getMeta(TASK_LIST_JOIN_META))) return null;
  if (!transactions.some(isUserDocEditTransaction)) return null;

  const joinPositions = findAdjacentTaskListJoinPositions(newState.doc);
  if (joinPositions.length === 0) return null;

  const tr = newState.tr;
  // Apply from end to start so earlier boundary positions remain valid.
  for (let i = joinPositions.length - 1; i >= 0; i -= 1) {
    const pos = joinPositions[i];
    if (canJoin(tr.doc, pos)) {
      tr.join(pos);
    }
  }

  if (!tr.docChanged) return null;
  tr.setMeta(TASK_LIST_JOIN_META, true);
  return tr;
}

export function createTaskProgressPlugin(isEditable: () => boolean = () => true): Plugin {
  return new Plugin({
    key: TASK_PROGRESS_PLUGIN_KEY,
    props: {
      decorations(state) {
        return buildTaskProgressDecorations(state.doc);
      },
    },
    appendTransaction(transactions, _oldState, newState) {
      return joinAdjacentTaskLists(transactions, newState, isEditable());
    },
  });
}

export const TaskListProgress = Extension.create({
  name: "taskListProgress",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [createTaskProgressPlugin(() => editor?.isEditable ?? true)];
  },
});
