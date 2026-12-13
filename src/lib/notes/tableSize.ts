/**
 * Pure table sizing and style-reset helpers (v11.4 P5.2, P5.3, P5.7).
 * All editor mutations produce a single ProseMirror transaction (one undo step).
 */
import type { Editor } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { TableMap, cellAround, findTable } from "@tiptap/pm/tables";

export const MIN_COL_WIDTH = 56;
export const MAX_COL_WIDTH = 800;
export const MIN_ROW_HEIGHT = 28;
export const MAX_ROW_HEIGHT = 800;
export const MIN_BORDER_WIDTH = 0;
export const MAX_BORDER_WIDTH = 4;

export function clampColWidth(value: number): number {
  if (!Number.isFinite(value)) return MIN_COL_WIDTH;
  return Math.round(Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, value)));
}

export function clampRowHeight(value: number): number {
  if (!Number.isFinite(value)) return MIN_ROW_HEIGHT;
  return Math.round(Math.min(MAX_ROW_HEIGHT, Math.max(MIN_ROW_HEIGHT, value)));
}

export function clampBorderWidth(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.round(Math.min(MAX_BORDER_WIDTH, Math.max(MIN_BORDER_WIDTH, value)));
}

export function activeTableCellInfo(state: EditorState): {
  colIndex: number;
  rowIndex: number;
  colWidth: number | null;
  rowHeight: number | null;
} | null {
  const tableInfo = findTable(state.selection.$from);
  const $cell = cellAround(state.selection.$from);
  if (!tableInfo || !$cell) return null;
  const map = TableMap.get(tableInfo.node);
  const relPos = $cell.pos - tableInfo.start;
  const rect = map.findCell(relPos);
  const cellNode = $cell.nodeAfter;
  const widths = cellNode?.attrs.colwidth as number[] | null | undefined;
  const colWidth = Array.isArray(widths) && typeof widths[0] === "number" && widths[0] > 0 ? widths[0] : null;
  const rowNode = tableInfo.node.child(rect.top);
  const rowHeight = typeof rowNode.attrs.rowHeight === "number" ? rowNode.attrs.rowHeight : null;
  return { colIndex: rect.left, rowIndex: rect.top, colWidth, rowHeight };
}

export function buildSetColumnWidthTr(
  state: EditorState,
  colIndex: number,
  px: number | null
): Transaction | null {
  const tableInfo = findTable(state.selection.$from);
  if (!tableInfo) return null;
  const map = TableMap.get(tableInfo.node);
  if (colIndex < 0 || colIndex >= map.width) return null;

  const targetWidth = px === null ? 0 : clampColWidth(px);
  const tr = state.tr;
  const seen = new Set<number>();

  for (let row = 0; row < map.height; row += 1) {
    const cellPos = map.map[row * map.width + colIndex];
    if (seen.has(cellPos)) continue;
    seen.add(cellPos);

    const cell = tableInfo.node.nodeAt(cellPos);
    if (!cell) continue;
    const attrs = { ...cell.attrs };
    const colspan = typeof attrs.colspan === "number" && attrs.colspan > 1 ? attrs.colspan : 1;
    const index = colspan > 1 ? colIndex - map.colCount(cellPos) : 0;
    const widths = Array.isArray(attrs.colwidth) ? [...attrs.colwidth] : new Array<number>(colspan).fill(0);
    widths[index] = targetWidth;
    attrs.colwidth = widths.some((w) => w > 0) ? widths : null;
    tr.setNodeMarkup(tableInfo.start + cellPos, undefined, attrs);
  }

  return tr.docChanged ? tr : null;
}

export function setColumnWidth(editor: Editor, colIndex: number, px: number | null): boolean {
  const tr = buildSetColumnWidthTr(editor.state, colIndex, px);
  if (!tr) return false;
  editor.view.dispatch(tr);
  return true;
}

export function buildEqualizeColumnsTr(state: EditorState): Transaction | null {
  const tableInfo = findTable(state.selection.$from);
  if (!tableInfo) return null;
  const tr = state.tr;
  let changed = false;

  tableInfo.node.descendants((node, pos) => {
    if (node.type.name === "tableCell" || node.type.name === "tableHeader") {
      if (node.attrs.colwidth != null) {
        tr.setNodeMarkup(tableInfo.start + pos, undefined, { ...node.attrs, colwidth: null });
        changed = true;
      }
      return false;
    }
    return true;
  });

  return changed ? tr : null;
}

export function equalizeColumns(editor: Editor): boolean {
  const tr = buildEqualizeColumnsTr(editor.state);
  if (!tr) return false;
  editor.view.dispatch(tr);
  return true;
}

export function buildSetRowHeightTr(
  state: EditorState,
  rowIndex: number,
  px: number | null
): Transaction | null {
  const tableInfo = findTable(state.selection.$from);
  if (!tableInfo) return null;
  if (rowIndex < 0 || rowIndex >= tableInfo.node.childCount) return null;

  let offset = 0;
  for (let i = 0; i < rowIndex; i += 1) {
    offset += tableInfo.node.child(i).nodeSize;
  }
  const rowNode = tableInfo.node.child(rowIndex);
  const nextHeight = px === null ? null : clampRowHeight(px);
  if (rowNode.attrs.rowHeight === nextHeight) return null;

  const tr = state.tr.setNodeMarkup(tableInfo.start + offset, undefined, {
    ...rowNode.attrs,
    rowHeight: nextHeight,
  });
  return tr;
}

export function setRowHeight(editor: Editor, rowIndex: number, px: number | null): boolean {
  const tr = buildSetRowHeightTr(editor.state, rowIndex, px);
  if (!tr) return false;
  editor.view.dispatch(tr);
  return true;
}

function resetTableNodeAttrs(attrs: Record<string, unknown>) {
  return {
    ...attrs,
    borderStyle: "grid",
    borderWidth: 1,
    borderColor: null,
  };
}

function resetRowNodeAttrs(attrs: Record<string, unknown>) {
  return {
    ...attrs,
    rowHeight: null,
  };
}

function resetCellNodeAttrs(attrs: Record<string, unknown>) {
  return {
    ...attrs,
    colwidth: null,
    backgroundColor: null,
    cellBorderWidth: null,
    cellBorderColor: null,
  };
}

/** Pure node transform used both in tests and to reset a table in one transaction. */
export function resetTableStyle(tableNode: ProseMirrorNode): ProseMirrorNode {
  const rows: ProseMirrorNode[] = [];
  tableNode.forEach((row) => {
    const cells: ProseMirrorNode[] = [];
    row.forEach((cell) => {
      cells.push(cell.type.create(resetCellNodeAttrs(cell.attrs), cell.content, cell.marks));
    });
    rows.push(row.type.create(resetRowNodeAttrs(row.attrs), cells, row.marks));
  });
  return tableNode.type.create(resetTableNodeAttrs(tableNode.attrs), rows, tableNode.marks);
}

export function buildResetTableStyleTr(state: EditorState): Transaction | null {
  const tableInfo = findTable(state.selection.$from);
  if (!tableInfo) return null;
  const tr = state.tr;
  let changed = false;

  const tblAttrs = tableInfo.node.attrs;
  if (
    tblAttrs.borderStyle !== "grid" ||
    tblAttrs.borderWidth !== 1 ||
    tblAttrs.borderColor !== null
  ) {
    tr.setNodeMarkup(tableInfo.pos, undefined, resetTableNodeAttrs(tblAttrs));
    changed = true;
  }

  tableInfo.node.descendants((node, pos) => {
    const absPos = tableInfo.start + pos;
    if (node.type.name === "tableRow") {
      if (node.attrs.rowHeight !== null) {
        tr.setNodeMarkup(absPos, undefined, resetRowNodeAttrs(node.attrs));
        changed = true;
      }
      return true;
    }
    if (node.type.name === "tableCell" || node.type.name === "tableHeader") {
      if (
        node.attrs.colwidth !== null ||
        node.attrs.backgroundColor !== null ||
        node.attrs.cellBorderWidth !== null ||
        node.attrs.cellBorderColor !== null
      ) {
        tr.setNodeMarkup(absPos, undefined, resetCellNodeAttrs(node.attrs));
        changed = true;
      }
      return false;
    }
    return true;
  });

  return changed ? tr : null;
}
