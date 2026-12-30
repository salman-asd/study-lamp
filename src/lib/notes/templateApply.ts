import { Selection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";

export type TemplatePlacement = "cursor" | "end" | "replace";

const NON_EMPTY_CONTAINER_OR_LEAF_TYPES = new Set([
  "image",
  "horizontalRule",
  "table",
  "codeBlock",
  "callout",
  "details",
  "taskList",
  "bulletList",
  "orderedList",
  "blockquote",
]);

/**
 * True when a ProseMirror document has no meaningful text or non-paragraph blocks.
 */
export function isNoteDocEmpty(doc: PMNode): boolean {
  if (doc.textContent.trim().length > 0) return false;
  let hasBlock = false;
  doc.descendants((node) => {
    if (NON_EMPTY_CONTAINER_OR_LEAF_TYPES.has(node.type.name)) {
      hasBlock = true;
      return false;
    }
    if (node.type.name === "heading" && node.content.size > 0) {
      hasBlock = true;
      return false;
    }
    return true;
  });
  return !hasBlock;
}

const DO_NOT_SPLIT_BLOCKS = new Set(["table", "codeBlock", "detailsSummary"]);

/**
 * Computes a single ProseMirror Transaction that applies `templateJson` into
 * `state` according to `placement`, never splitting table cells or code blocks.
 * Returns null if the template parses to an empty fragment.
 */
export function buildApplyTemplateTransaction(
  state: EditorState,
  templateJson: unknown,
  placement: TemplatePlacement,
): Transaction | null {
  const templateDoc = state.schema.nodeFromJSON(templateJson);
  if (templateDoc.content.size === 0) return null;

  const tr = state.tr;

  if (placement === "replace") {
    tr.replaceWith(0, state.doc.content.size, templateDoc.content);
    tr.setSelection(Selection.atStart(tr.doc));
    return tr;
  }

  if (placement === "end") {
    const doc = state.doc;
    const last = doc.lastChild;
    if (
      doc.childCount === 1 &&
      last &&
      last.type.name === "paragraph" &&
      last.content.size === 0
    ) {
      tr.replaceWith(0, doc.content.size, templateDoc.content);
      tr.setSelection(Selection.atStart(tr.doc));
      return tr;
    }
    const insertPos = doc.content.size;
    tr.insert(insertPos, templateDoc.content);
    const afterPos = Math.min(tr.doc.content.size, insertPos + templateDoc.content.size);
    tr.setSelection(Selection.near(tr.doc.resolve(afterPos), -1));
    return tr;
  }

  // placement === "cursor"
  if (isNoteDocEmpty(state.doc)) {
    tr.replaceWith(0, state.doc.content.size, templateDoc.content);
    tr.setSelection(Selection.atStart(tr.doc));
    return tr;
  }

  const { $from } = state.selection;

  // Never split a table cell, code block, or details summary: jump outside the enclosing block.
  let enclosingDepth: number | null = null;
  for (let d = 1; d <= $from.depth; d += 1) {
    if (DO_NOT_SPLIT_BLOCKS.has($from.node(d).type.name)) {
      enclosingDepth = d;
      break;
    }
  }

  if (enclosingDepth !== null) {
    // Walk up from enclosingDepth until the parent accepts the template nodes.
    let targetDepth = enclosingDepth;
    while (targetDepth > 1) {
      const parent = $from.node(targetDepth - 1);
      const index = $from.indexAfter(targetDepth - 1);
      if (parent.canReplace(index, index, templateDoc.content)) break;
      targetDepth -= 1;
    }
    const insertPos = $from.after(targetDepth);
    tr.insert(insertPos, templateDoc.content);
    const mappedEnd = Math.min(tr.doc.content.size, insertPos + templateDoc.content.size);
    tr.setSelection(Selection.near(tr.doc.resolve(mappedEnd), -1));
    return tr;
  }

  // Empty top-level paragraph: replace it in place so no blank line is left behind.
  if (
    $from.depth >= 1 &&
    $from.parent.type.name === "paragraph" &&
    $from.parent.content.size === 0 &&
    $from.node($from.depth - 1).canReplace(
      $from.index($from.depth - 1),
      $from.index($from.depth - 1) + 1,
      templateDoc.content,
    )
  ) {
    const fromPos = $from.before($from.depth);
    const toPos = $from.after($from.depth);
    tr.replaceWith(fromPos, toPos, templateDoc.content);
    const mappedEnd = Math.min(tr.doc.content.size, fromPos + templateDoc.content.size);
    tr.setSelection(Selection.near(tr.doc.resolve(mappedEnd), -1));
    return tr;
  }

  // Otherwise insert before (if cursor is at start of a block) or after the current block
  // at the deepest ancestor that permits the template fragment.
  const atBlockStart = $from.depth >= 1 && $from.parentOffset === 0;
  let targetDepth = Math.max(1, $from.depth);
  while (targetDepth > 1) {
    const parent = $from.node(targetDepth - 1);
    const index = atBlockStart
      ? $from.index(targetDepth - 1)
      : $from.indexAfter(targetDepth - 1);
    if (parent.canReplace(index, index, templateDoc.content)) break;
    targetDepth -= 1;
  }

  const insertPos = atBlockStart ? $from.before(targetDepth) : $from.after(targetDepth);
  tr.insert(insertPos, templateDoc.content);
  const mappedEnd = Math.min(tr.doc.content.size, insertPos + templateDoc.content.size);
  tr.setSelection(Selection.near(tr.doc.resolve(mappedEnd), -1));
  return tr;
}

/**
 * Title update rule: only set title from template when the current page title is still "Untitled" (or empty).
 */
export function resolveAppliedPageTitle(currentTitle: string, templateName: string): string {
  const trimmed = currentTitle.trim();
  if (trimmed === "" || trimmed === "Untitled") {
    return templateName.trim() || "Untitled";
  }
  return currentTitle;
}
