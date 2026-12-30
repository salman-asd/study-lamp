/**
 * Pure ProseMirror move helpers for code blocks:
 * - Resolving valid drop positions anywhere a block is allowed
 * - Moving a code block in one single undoable ProseMirror transaction
 * - Moving a code block one step up or down (including across container boundaries)
 */

import { Fragment, Slice, type Node as PMNode } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { dropPoint } from "@tiptap/pm/transform";

/**
 * Resolves a raw document position into a valid insertion position for `codeBlock`,
 * or `null` if no valid drop point exists or the position is inside the dragged block itself.
 */
export function findValidCodeBlockDropPos(
  doc: PMNode,
  sourcePos: number,
  rawTargetPos: number,
): number | null {
  const sourceNode = doc.nodeAt(sourcePos);
  if (!sourceNode || sourceNode.type.name !== "codeBlock") return null;

  const sourceEnd = sourcePos + sourceNode.nodeSize;
  const clamped = Math.max(0, Math.min(rawTargetPos, doc.content.size));
  const slice = new Slice(Fragment.from(sourceNode), 0, 0);
  const resolvedDrop = dropPoint(doc, clamped, slice);
  if (resolvedDrop === null || resolvedDrop === undefined) return null;

  // Ignore dropping inside the dragged block itself.
  if (resolvedDrop > sourcePos && resolvedDrop < sourceEnd) {
    return null;
  }

  return resolvedDrop;
}

export function isNoOpCodeBlockDrop(
  doc: PMNode,
  sourcePos: number,
  insertPos: number,
): boolean {
  const node = doc.nodeAt(sourcePos);
  if (!node) return true;
  return insertPos === sourcePos || insertPos === sourcePos + node.nodeSize;
}

/**
 * Builds a single ProseMirror transaction that moves the code block at `sourcePos`
 * to `insertPos` (preserving all attrs and content). Returns `null` if the drop
 * is a no-op or invalid at `insertPos`.
 */
export function buildMoveCodeBlockToPosTr(
  state: EditorState,
  sourcePos: number,
  insertPos: number,
): Transaction | null {
  const node = state.doc.nodeAt(sourcePos);
  if (!node || node.type.name !== "codeBlock") return null;

  const sourceEnd = sourcePos + node.nodeSize;
  if (insertPos >= sourcePos && insertPos <= sourceEnd) return null;

  const $ins = state.doc.resolve(insertPos);
  if (!$ins.parent.canReplaceWith($ins.index(), $ins.index(), node.type)) {
    return null;
  }

  const tr = state.tr;
  tr.delete(sourcePos, sourceEnd);
  const mappedInsert = tr.mapping.map(insertPos);
  tr.insert(mappedInsert, node);
  const safeCaret = Math.min(mappedInsert + 1, tr.doc.content.size);
  tr.setSelection(TextSelection.near(tr.doc.resolve(safeCaret)));
  tr.scrollIntoView();
  return tr;
}

/**
 * Finds the destination `insertPos` when moving the code block at `sourcePos`
 * one block up or down, or `null` if already at the boundary.
 */
export function findStepMoveTargetPos(
  doc: PMNode,
  sourcePos: number,
  direction: "up" | "down",
): number | null {
  const node = doc.nodeAt(sourcePos);
  if (!node || node.type.name !== "codeBlock") return null;

  const $pos = doc.resolve(sourcePos);
  const parent = $pos.parent;
  const index = $pos.index();

  if (direction === "up") {
    if (index > 0) {
      const targetPos = sourcePos - parent.child(index - 1).nodeSize;
      if (parent.canReplaceWith(index - 1, index - 1, node.type)) {
        return targetPos;
      }
    }
    // If at the start of a nested container (e.g. callout, blockquote, listItem),
    // try moving out right before the enclosing container.
    for (let d = $pos.depth; d > 0; d -= 1) {
      const ancestorParent = $pos.node(d - 1);
      const ancestorIdx = $pos.index(d - 1);
      if (ancestorParent.canReplaceWith(ancestorIdx, ancestorIdx, node.type)) {
        return $pos.before(d);
      }
    }
    return null;
  }

  if (index < parent.childCount - 1) {
    const nextNode = parent.child(index + 1);
    const targetPos = sourcePos + node.nodeSize + nextNode.nodeSize;
    if (parent.canReplaceWith(index + 2, index + 2, node.type)) {
      return targetPos;
    }
  }
  for (let d = $pos.depth; d > 0; d -= 1) {
    const ancestorParent = $pos.node(d - 1);
    const ancestorIdx = $pos.index(d - 1);
    if (ancestorParent.canReplaceWith(ancestorIdx + 1, ancestorIdx + 1, node.type)) {
      return $pos.after(d);
    }
  }
  return null;
}

export function canMoveCodeBlock(
  state: EditorState,
  sourcePos: number,
  direction: "up" | "down",
): boolean {
  return findStepMoveTargetPos(state.doc, sourcePos, direction) !== null;
}

export function buildMoveCodeBlockStepTr(
  state: EditorState,
  sourcePos: number,
  direction: "up" | "down",
): Transaction | null {
  const targetPos = findStepMoveTargetPos(state.doc, sourcePos, direction);
  if (targetPos === null) return null;
  return buildMoveCodeBlockToPosTr(state, sourcePos, targetPos);
}
