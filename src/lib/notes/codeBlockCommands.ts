/**
 * Pure ProseMirror transaction builders for code block commands:
 * - Converting multiple selected lines/blocks into ONE code block (preserving blank lines)
 * - Turning a code block back into paragraph text (preserving all lines)
 * - Deleting a code block cleanly (undoable in a single Ctrl+Z step)
 */

import { Fragment, NodeRange, type Node as PMNode } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { detectCodeLanguage } from "./codeDetection";
import { normalizeLineEndings } from "./codeBlockPaste";

function extractTextblockLine(node: PMNode): string {
  let line = "";
  node.forEach((child) => {
    if (child.isText) {
      line += child.text ?? "";
    } else if (child.type.name === "hardBreak") {
      line += "\n";
    }
  });
  return normalizeLineEndings(line);
}

function collectBlockLines(node: PMNode, lines: string[]): void {
  if (node.isTextblock) {
    lines.push(extractTextblockLine(node));
    return;
  }
  node.forEach((child) => {
    collectBlockLines(child, lines);
  });
}

function sliceChildren(node: PMNode, startIndex: number, endIndex: number): PMNode | null {
  if (startIndex >= endIndex) return null;
  const children: PMNode[] = [];
  for (let i = startIndex; i < endIndex; i += 1) {
    children.push(node.child(i));
  }
  const frag = Fragment.from(children);
  if (!node.type.validContent(frag)) return null;
  return node.copy(frag);
}

/**
 * Applies converting the selected block(s) into ONE code block node containing
 * all lines separated by `\n`, preserving real blank lines.
 * Mutates `targetTr` (defaulting to a new `state.tr`) so it works inside both
 * Tiptap command chains and standalone dispatches.
 */
export function buildSetCodeBlockTr(
  state: EditorState,
  attrs?: Record<string, unknown>,
  targetTr?: Transaction,
): Transaction | null {
  const codeBlockType = state.schema.nodes.codeBlock;
  if (!codeBlockType) return null;

  const { $from, $to } = state.selection;
  if ($from.sameParent($to) && $from.parent.type === codeBlockType) {
    if (!attrs || Object.keys(attrs).length === 0) return null;
    const pos = $from.before();
    const tr = targetTr ?? state.tr;
    tr.setNodeMarkup(pos, undefined, {
      ...$from.parent.attrs,
      ...attrs,
    });
    return tr;
  }

  const tr = targetTr ?? state.tr;
  const mapFrom = tr.steps.length;
  const from = tr.mapping.slice(mapFrom).map($from.pos);
  const to = tr.mapping.slice(mapFrom).map($to.pos);
  const initialRange = tr.doc.resolve(from).blockRange(tr.doc.resolve(to));
  if (!initialRange) return null;

  const lines: string[] = [];
  for (let i = initialRange.startIndex; i < initialRange.endIndex; i += 1) {
    collectBlockLines(initialRange.parent.child(i), lines);
  }
  const joined = lines.join("\n");
  const content = joined ? state.schema.text(joined) : null;
  const resolvedLanguage =
    attrs?.language !== undefined
      ? attrs.language
      : joined.trim().length > 0
        ? detectCodeLanguage(joined)
        : null;
  const codeBlockNode = codeBlockType.create(
    { ...(attrs ?? {}), language: resolvedLanguage },
    content,
  );

  if (initialRange.parent.canReplaceWith(initialRange.startIndex, initialRange.endIndex, codeBlockType)) {
    const insertStart = initialRange.start;
    tr.replaceWith(initialRange.start, initialRange.end, codeBlockNode);
    if (joined.length === 0) {
      tr.setSelection(TextSelection.create(tr.doc, insertStart + 1));
    } else {
      tr.setSelection(
        TextSelection.create(tr.doc, insertStart + 1, insertStart + 1 + joined.length),
      );
    }
    tr.scrollIntoView();
    return tr;
  }

  // Walk up out of structures that cannot hold a codeBlock (e.g. bulletList / taskList),
  // splitting any unselected leading or trailing siblings so they remain intact.
  let range: NodeRange | null = initialRange;
  let replacement: PMNode[] = [codeBlockNode];
  let codeBlockOffset = 0;

  while (range && range.depth > 0) {
    const container = range.parent;
    const beforeNode = sliceChildren(container, 0, range.startIndex);
    const afterNode = sliceChildren(container, range.endIndex, container.childCount);

    const nextReplacement: PMNode[] = [];
    if (beforeNode) {
      codeBlockOffset += beforeNode.nodeSize;
      nextReplacement.push(beforeNode);
    }
    nextReplacement.push(...replacement);
    if (afterNode) {
      nextReplacement.push(afterNode);
    }
    replacement = nextReplacement;

    const containerStart = range.$from.before(range.depth);
    const containerEnd = range.$to.after(range.depth);
    const parentDepth = range.depth - 1;
    const parentNode = range.$from.node(parentDepth);
    const parentIndex = range.$from.index(parentDepth);

    if (parentNode.canReplace(parentIndex, parentIndex + 1, Fragment.from(replacement))) {
      tr.replaceWith(containerStart, containerEnd, replacement);
      const codeStart = containerStart + codeBlockOffset;
      if (joined.length === 0) {
        tr.setSelection(TextSelection.create(tr.doc, codeStart + 1));
      } else {
        tr.setSelection(
          TextSelection.create(tr.doc, codeStart + 1, codeStart + 1 + joined.length),
        );
      }
      tr.scrollIntoView();
      return tr;
    }

    range = tr.doc.resolve(containerStart).blockRange(tr.doc.resolve(containerEnd));
  }

  return null;
}

/**
 * Turns a code block at `pos` into normal paragraph(s), keeping all lines and blank lines.
 */
export function buildTurnCodeBlockIntoTextTr(
  state: EditorState,
  pos: number,
  targetTr?: Transaction,
): Transaction | null {
  const paragraphType = state.schema.nodes.paragraph;
  if (!paragraphType) return null;

  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== "codeBlock") return null;

  const lines = normalizeLineEndings(node.textContent).split("\n");
  const paragraphs = lines.map((line) =>
    line
      ? paragraphType.create(null, state.schema.text(line))
      : paragraphType.create(),
  );

  const tr = targetTr ?? state.tr;
  tr.replaceWith(pos, pos + node.nodeSize, paragraphs);
  const safeCaret = Math.min(pos + 1, tr.doc.content.size);
  tr.setSelection(TextSelection.near(tr.doc.resolve(safeCaret)));
  tr.scrollIntoView();
  return tr;
}

/**
 * Deletes the code block at `pos`. ProseMirror automatically preserves a valid
 * document (leaving an empty paragraph if it was the only node).
 */
export function buildDeleteCodeBlockTr(
  state: EditorState,
  pos: number,
  targetTr?: Transaction,
): Transaction | null {
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== "codeBlock") return null;

  const tr = targetTr ?? state.tr;
  tr.delete(pos, pos + node.nodeSize);
  const safePos = Math.min(pos, tr.doc.content.size);
  tr.setSelection(TextSelection.near(tr.doc.resolve(safePos)));
  tr.scrollIntoView();
  return tr;
}

/**
 * Replaces the code block content at `pos` with formatted text while storing
 * the original unformatted code and a digest of the formatted text.
 */
export function buildApplyFormattedCodeTr(
  state: EditorState,
  pos: number,
  formattedText: string,
  originalCode: string,
  formattedHash: string,
  targetTr?: Transaction,
): Transaction | null {
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== "codeBlock") return null;

  const tr = targetTr ?? state.tr;
  const normalizedFormatted = normalizeLineEndings(formattedText);
  const nextAttrs = {
    ...node.attrs,
    originalCode: normalizeLineEndings(originalCode),
    formattedHash,
  };
  const nextNode = node.type.create(
    nextAttrs,
    normalizedFormatted ? state.schema.text(normalizedFormatted) : null,
  );
  tr.replaceWith(pos, pos + node.nodeSize, nextNode);
  const safeCaret = Math.min(pos + 1, tr.doc.content.size);
  tr.setSelection(TextSelection.near(tr.doc.resolve(safeCaret)));
  tr.scrollIntoView();
  return tr;
}

/**
 * Restores the stored original code into the code block at `pos` and clears
 * formatting attributes.
 */
export function buildRestoreOriginalCodeTr(
  state: EditorState,
  pos: number,
  targetTr?: Transaction,
): Transaction | null {
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== "codeBlock") return null;
  if (typeof node.attrs.originalCode !== "string") return null;

  const tr = targetTr ?? state.tr;
  const original = normalizeLineEndings(node.attrs.originalCode);
  const nextAttrs = {
    ...node.attrs,
    originalCode: null,
    formattedHash: null,
  };
  const nextNode = node.type.create(
    nextAttrs,
    original ? state.schema.text(original) : null,
  );
  tr.replaceWith(pos, pos + node.nodeSize, nextNode);
  const safeCaret = Math.min(pos + 1, tr.doc.content.size);
  tr.setSelection(TextSelection.near(tr.doc.resolve(safeCaret)));
  tr.scrollIntoView();
  return tr;
}
