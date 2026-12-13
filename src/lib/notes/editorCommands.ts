import type { Editor } from "@tiptap/react";

/**
 * Insert a toggle (details) that is open by default so the user can see the
 * content area immediately (v11.3 N4). Tiptap's `setDetails` takes no options,
 * so the open flag is set on the inserted node afterwards.
 */
export function insertToggle(editor: Editor, open = true): void {
  editor.chain().focus().setDetails().run();
  if (!open) return;
  const { state } = editor;
  const $from = state.selection.$from;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === "details") {
      const pos = $from.before(depth);
      editor.view.dispatch(state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, open: true }));
      break;
    }
  }
}
