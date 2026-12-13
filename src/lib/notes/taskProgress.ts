/**
 * A "3/5" progress chip at the end of a to-do list's first line (v11.3 N4).
 * Pure ProseMirror decoration: the count is computed from the document and is
 * never stored, so it cannot drift from the actual checkboxes.
 */
import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";

const MIN_ITEMS = 3;

function buildDecorations(doc: PMNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "taskList") return;
    let total = 0;
    let done = 0;
    node.forEach((item) => {
      if (item.type.name !== "taskItem") return;
      total += 1;
      if (item.attrs.checked) done += 1;
    });
    if (total < MIN_ITEMS) return;

    const firstItem = node.firstChild;
    const firstParagraph = firstItem?.firstChild;
    if (!firstItem || !firstParagraph) return;

    // taskList(pos) + taskItem(+1) + paragraph(+2) + content starts at +3.
    const widgetPos = pos + 3 + firstParagraph.content.size;
    decorations.push(
      Decoration.widget(
        widgetPos,
        () => {
          const span = document.createElement("span");
          span.className = "note-task-progress";
          span.textContent = `${done}/${total}`;
          span.setAttribute("aria-label", `${done} of ${total} done`);
          span.contentEditable = "false";
          return span;
        },
        { side: 1 }
      )
    );
  });
  return DecorationSet.create(doc, decorations);
}

export const TaskListProgress = Extension.create({
  name: "taskListProgress",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations(state) {
            return buildDecorations(state.doc);
          },
        },
      }),
    ];
  },
});
