/**
 * Safe formatting-reset transactions for the Note editor (v11.4 P4, D68).
 * Never calls `clearNodes()`, so tables, lists, callouts and toggles stay intact.
 * Pure ProseMirror logic; no React.
 */
import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/react";
import type { EditorState, Transaction } from "@tiptap/pm/state";

function applyClearText(tr: Transaction, state: EditorState, opts: { keepLinks: boolean }): boolean {
  const { selection, schema } = state;
  const markTypes = Object.values(schema.marks).filter((markType) => !(opts.keepLinks && markType.name === "link"));

  if (selection.empty) {
    const { $from } = selection;
    if (!$from.parent.isTextblock) return false;
    const from = $from.start();
    const to = $from.end();
    if (from < to) {
      for (const markType of markTypes) {
        tr.removeMark(from, to, markType);
      }
    }
    const hadStored = Boolean(state.storedMarks?.some((mark) => !opts.keepLinks || mark.type.name !== "link"));
    if (hadStored) {
      const kept = opts.keepLinks && state.storedMarks ? state.storedMarks.filter((m) => m.type.name === "link") : [];
      tr.setStoredMarks(kept);
    }
    return tr.docChanged || hadStored;
  }

  for (const range of selection.ranges) {
    const from = range.$from.pos;
    const to = range.$to.pos;
    if (from >= to) continue;
    for (const markType of markTypes) {
      tr.removeMark(from, to, markType);
    }
  }
  if (state.storedMarks?.length) {
    const kept = opts.keepLinks ? state.storedMarks.filter((m) => m.type.name === "link") : [];
    tr.setStoredMarks(kept);
  }
  return tr.docChanged;
}

function applyClearBlock(tr: Transaction, state: EditorState): boolean {
  const { selection, schema } = state;
  const para = schema.nodes.paragraph;
  let changed = false;
  const visited = new Set<number>();

  for (const range of selection.ranges) {
    tr.doc.nodesBetween(range.$from.pos, range.$to.pos, (node, pos) => {
      if (!node.isTextblock) return true;
      if (visited.has(pos)) return false;
      visited.add(pos);

      const wantsPara = Boolean(para) && (node.type.name === "heading" || node.type.name === "codeBlock");
      if (wantsPara) {
        tr.setNodeMarkup(pos, para, { textAlign: null });
        changed = true;
      } else if ("textAlign" in node.attrs && node.attrs.textAlign != null) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, textAlign: null });
        changed = true;
      }
      return false;
    });
  }

  return changed;
}

export function clearTextFormatting(state: EditorState, opts: { keepLinks: boolean }): Transaction | null {
  const tr = state.tr;
  return applyClearText(tr, state, opts) ? tr : null;
}

export function clearBlockFormatting(state: EditorState): Transaction | null {
  const tr = state.tr;
  return applyClearBlock(tr, state) ? tr : null;
}

export function clearAllFormatting(state: EditorState): Transaction | null {
  const tr = state.tr;
  const textChanged = applyClearText(tr, state, { keepLinks: false });
  const blockChanged = applyClearBlock(tr, state);
  return textChanged || blockChanged ? tr : null;
}

export interface ClearFormattingOptions {
  onCleared?: (editor: Editor) => void;
}

/** Keyboard shortcut Mod-Shift-0 for "Clear text formatting" (keeps links). */
export const ClearFormatting = Extension.create<ClearFormattingOptions>({
  name: "clearFormatting",
  addOptions() {
    return { onCleared: undefined };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-0": () => {
        const tr = clearTextFormatting(this.editor.state, { keepLinks: true });
        if (!tr) return false;
        this.editor.view.dispatch(tr);
        this.options.onCleared?.(this.editor as unknown as Editor);
        return true;
      },
    };
  },
});
