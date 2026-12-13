/**
 * Format painter (v11.4 P6, D69): copies text marks (except links), optional
 * paragraph style (heading level + alignment), and table cell style (background
 * colour + borders), and applies them in one ProseMirror transaction.
 */
import { Extension } from "@tiptap/core";
import type { Mark, Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { CellSelection, cellAround } from "@tiptap/pm/tables";
import { colorLabelFor, sanitizeNoteColor } from "./noteColors";
import { clampBorderWidth } from "./tableSize";

export interface StyleSnapshot {
  marks: Array<{ type: string; attrs: Record<string, unknown> }>;
  block: { type: "paragraph" | "heading"; level?: number; textAlign: string | null } | null;
  cell: {
    backgroundColor: string | null;
    cellBorderWidth: number | null;
    cellBorderColor: string | null;
  } | null;
}

export interface FormatPainterStorage {
  snapshot: StyleSnapshot | null;
  armed: boolean;
  sticky: boolean;
  includeBlock: boolean;
}

export function getPainterStorage(editor: { storage: unknown }): FormatPainterStorage {
  const store = (editor.storage as { formatPainter?: FormatPainterStorage } | null)?.formatPainter;
  return store ?? { snapshot: null, armed: false, sticky: false, includeBlock: false };
}

export interface FormatPainterOptions {
  onNotify?: (message: string) => void;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    formatPainter: {
      copyStyle: () => ReturnType;
      armPainter: (opts?: { sticky?: boolean }) => ReturnType;
      pastePainter: () => ReturnType;
      cancelPainter: () => ReturnType;
      setPainterIncludeBlock: (includeBlock: boolean) => ReturnType;
    };
  }
}

function sanitizeMarkAttrs(typeName: string, attrs: Record<string, unknown>): Record<string, unknown> | null {
  if (typeName === "textStyle") {
    const color = sanitizeNoteColor(attrs.color);
    return color ? { ...attrs, color } : null;
  }
  if (typeName === "highlight") {
    const color = sanitizeNoteColor(attrs.color);
    return { ...attrs, color: color ?? null };
  }
  return { ...attrs };
}

function extractMarks(marks: readonly Mark[]): StyleSnapshot["marks"] {
  const result: StyleSnapshot["marks"] = [];
  for (const mark of marks) {
    if (mark.type.name === "link") continue;
    const safeAttrs = sanitizeMarkAttrs(mark.type.name, mark.attrs as Record<string, unknown>);
    if (!safeAttrs) continue;
    result.push({ type: mark.type.name, attrs: safeAttrs });
  }
  return result;
}

function findCellNode($pos: EditorState["selection"]["$from"]): { node: ProseMirrorNode; pos: number } | null {
  const $cell = cellAround($pos);
  if (!$cell || !$cell.nodeAfter) return null;
  return { node: $cell.nodeAfter, pos: $cell.pos };
}

export function captureStyle(state: EditorState): StyleSnapshot {
  const { selection, doc } = state;

  let sourceMarks: readonly Mark[] = state.storedMarks ?? selection.$from.marks();
  if (!selection.empty) {
    let found: readonly Mark[] | null = null;
    doc.nodesBetween(selection.from, selection.to, (node) => {
      if (found) return false;
      if (node.isText) {
        found = node.marks;
        return false;
      }
      return true;
    });
    if (found) sourceMarks = found;
  }

  const parent = selection.$from.parent;
  let block: StyleSnapshot["block"] = null;
  if (parent.type.name === "heading") {
    block = {
      type: "heading",
      level: typeof parent.attrs.level === "number" ? parent.attrs.level : 1,
      textAlign: (parent.attrs.textAlign as string | null) ?? null,
    };
  } else if (parent.type.name === "paragraph") {
    block = {
      type: "paragraph",
      textAlign: (parent.attrs.textAlign as string | null) ?? null,
    };
  }

  const cellInfo = findCellNode(selection.$from);
  const cell: StyleSnapshot["cell"] = cellInfo
    ? {
        backgroundColor: sanitizeNoteColor(cellInfo.node.attrs.backgroundColor),
        cellBorderWidth:
          typeof cellInfo.node.attrs.cellBorderWidth === "number"
            ? clampBorderWidth(cellInfo.node.attrs.cellBorderWidth)
            : null,
        cellBorderColor: sanitizeNoteColor(cellInfo.node.attrs.cellBorderColor),
      }
    : null;

  return {
    marks: extractMarks(sourceMarks),
    block,
    cell,
  };
}

export function isSnapshotEmpty(snap: StyleSnapshot, opts: { includeBlock: boolean }): boolean {
  if (snap.marks.length > 0) return false;
  if (
    snap.cell &&
    (snap.cell.backgroundColor !== null ||
      snap.cell.cellBorderWidth !== null ||
      snap.cell.cellBorderColor !== null)
  ) {
    return false;
  }
  if (
    opts.includeBlock &&
    snap.block &&
    (snap.block.type === "heading" || snap.block.textAlign !== null)
  ) {
    return false;
  }
  return true;
}

export function applyStyle(
  state: EditorState,
  snap: StyleSnapshot,
  opts: { includeBlock: boolean }
): Transaction | null {
  const { selection, schema } = state;
  const hasCellStyle = Boolean(
    snap.cell &&
      (snap.cell.backgroundColor !== null ||
        snap.cell.cellBorderWidth !== null ||
        snap.cell.cellBorderColor !== null)
  );
  const isCellSel = selection instanceof CellSelection;

  if (selection.empty && !hasCellStyle) return null;
  if (selection.empty && hasCellStyle && !findCellNode(selection.$from)) return null;

  const tr = state.tr;
  let changed = false;

  if (!selection.empty) {
    const markTypesToClear = Object.values(schema.marks).filter((m) => m.name !== "link");
    const visitedTextblocks = new Set<number>();

    for (const range of selection.ranges) {
      const rangeFrom = range.$from.pos;
      const rangeTo = range.$to.pos;
      if (rangeFrom >= rangeTo) continue;

      tr.doc.nodesBetween(rangeFrom, rangeTo, (node, pos) => {
        if (node.type.name === "codeBlock") return false;
        if (!node.isTextblock) return true;

        const blockStart = pos + 1;
        const blockEnd = pos + node.nodeSize - 1;
        const from = Math.max(rangeFrom, blockStart);
        const to = Math.min(rangeTo, blockEnd);

        if (from < to) {
          for (const markType of markTypesToClear) {
            tr.removeMark(from, to, markType);
          }
          for (const markSpec of snap.marks) {
            const markType = schema.marks[markSpec.type];
            if (!markType) continue;
            const safeAttrs = sanitizeMarkAttrs(markSpec.type, markSpec.attrs);
            if (!safeAttrs) continue;
            tr.addMark(from, to, markType.create(safeAttrs));
          }
        }

        if (opts.includeBlock && snap.block && !visitedTextblocks.has(pos)) {
          visitedTextblocks.add(pos);
          if (node.type.name === "paragraph" || node.type.name === "heading") {
            const targetType =
              snap.block.type === "heading" ? schema.nodes.heading : schema.nodes.paragraph;
            if (targetType) {
              const nextAttrs: Record<string, unknown> =
                snap.block.type === "heading"
                  ? { level: snap.block.level ?? 1, textAlign: snap.block.textAlign }
                  : { textAlign: snap.block.textAlign };
              const sameType = node.type.name === targetType.name;
              const sameLevel =
                snap.block.type !== "heading" || node.attrs.level === nextAttrs.level;
              const sameAlign = (node.attrs.textAlign ?? null) === (nextAttrs.textAlign ?? null);
              if (!sameType || !sameLevel || !sameAlign) {
                tr.setNodeMarkup(pos, targetType, nextAttrs);
                changed = true;
              }
            }
          }
        }

        return false;
      });
    }
  }

  if (snap.cell) {
    const nextBg = sanitizeNoteColor(snap.cell.backgroundColor);
    const nextBw =
      typeof snap.cell.cellBorderWidth === "number"
        ? clampBorderWidth(snap.cell.cellBorderWidth)
        : null;
    const nextBc = sanitizeNoteColor(snap.cell.cellBorderColor);

    const updateCell = (cellNode: ProseMirrorNode, cellPos: number) => {
      if (
        (cellNode.attrs.backgroundColor ?? null) === nextBg &&
        (cellNode.attrs.cellBorderWidth ?? null) === nextBw &&
        (cellNode.attrs.cellBorderColor ?? null) === nextBc
      ) {
        return;
      }
      tr.setNodeMarkup(cellPos, undefined, {
        ...cellNode.attrs,
        backgroundColor: nextBg,
        cellBorderWidth: nextBw,
        cellBorderColor: nextBc,
      });
      changed = true;
    };

    if (isCellSel) {
      selection.forEachCell((cellNode, cellPos) => updateCell(cellNode, cellPos));
    } else {
      const seenCells = new Set<number>();
      for (const range of selection.ranges) {
        const cellInfo = findCellNode(range.$from);
        if (cellInfo && !seenCells.has(cellInfo.pos)) {
          seenCells.add(cellInfo.pos);
          updateCell(cellInfo.node, cellInfo.pos);
        }
      }
    }
  }

  return changed || tr.docChanged ? tr : null;
}

const MARK_LABELS: Record<string, string> = {
  bold: "Bold",
  italic: "Italic",
  underline: "Underline",
  strike: "Strike",
  code: "Code",
};

export function describeStyle(snap: StyleSnapshot | null): string {
  if (!snap) return "Style";
  const parts: string[] = [];
  for (const mark of snap.marks) {
    if (MARK_LABELS[mark.type]) {
      parts.push(MARK_LABELS[mark.type]);
    } else if (mark.type === "textStyle" && typeof mark.attrs.color === "string") {
      parts.push(colorLabelFor(mark.attrs.color));
    } else if (mark.type === "highlight") {
      parts.push("Highlight");
    }
  }
  if (snap.block?.type === "heading") {
    parts.push(`Heading ${snap.block.level ?? 1}`);
  }
  if (
    snap.cell &&
    (snap.cell.backgroundColor !== null ||
      snap.cell.cellBorderWidth !== null ||
      snap.cell.cellBorderColor !== null)
  ) {
    parts.push("Cell style");
  }
  return parts.length > 0 ? parts.slice(0, 4).join(", ") : "Plain style";
}

const PAINTER_KEY = new PluginKey("noteFormatPainter");

export const FormatPainter = Extension.create<FormatPainterOptions, FormatPainterStorage>({
  name: "formatPainter",
  addOptions() {
    return { onNotify: undefined };
  },
  addStorage() {
    return {
      snapshot: null,
      armed: false,
      sticky: false,
      includeBlock: false,
    };
  },
  addCommands() {
    const notify = (dispatch?: (tr: Transaction) => void, state?: EditorState) => {
      if (dispatch && state) {
        dispatch(state.tr.setMeta("painter", true));
      }
    };

    return {
      copyStyle:
        () =>
        ({ state, dispatch }) => {
          const snap = captureStyle(state);
          if (isSnapshotEmpty(snap, { includeBlock: this.storage.includeBlock })) {
            this.options.onNotify?.("Nothing to copy here");
            return false;
          }
          this.storage.snapshot = snap;
          notify(dispatch, state);
          return true;
        },
      armPainter:
        (opts) =>
        ({ state, dispatch }) => {
          const snap = captureStyle(state);
          if (isSnapshotEmpty(snap, { includeBlock: this.storage.includeBlock })) {
            this.options.onNotify?.("Nothing to copy here");
            return false;
          }
          this.storage.snapshot = snap;
          this.storage.armed = true;
          this.storage.sticky = Boolean(opts?.sticky);
          notify(dispatch, state);
          return true;
        },
      pastePainter:
        () =>
        ({ state, dispatch }) => {
          const snap = this.storage.snapshot;
          if (!snap) return false;
          const tr = applyStyle(state, snap, { includeBlock: this.storage.includeBlock });
          if (!tr) return false;
          if (dispatch) dispatch(tr.setMeta("painter", true));
          return true;
        },
      cancelPainter:
        () =>
        ({ state, dispatch }) => {
          if (!this.storage.armed) return false;
          this.storage.armed = false;
          this.storage.sticky = false;
          notify(dispatch, state);
          return true;
        },
      setPainterIncludeBlock:
        (includeBlock) =>
        ({ state, dispatch }) => {
          this.storage.includeBlock = includeBlock;
          notify(dispatch, state);
          return true;
        },
    };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-Alt-c": () => {
        if (!this.editor.isEditable) return false;
        const ok = this.editor.commands.copyStyle();
        if (ok) this.options.onNotify?.("Style copied");
        return ok;
      },
      "Mod-Alt-v": () => {
        if (!this.editor.isEditable) return false;
        return this.editor.commands.pastePainter();
      },
      Escape: () => {
        if (!this.storage.armed) return false;
        return this.editor.commands.cancelPainter();
      },
    };
  },
  addProseMirrorPlugins() {
    const extension = this;
    const applyFromDomEvent = (view: { state: EditorState; editable: boolean; dispatch: (tr: Transaction) => void }, delayMs: number) => {
      if (!extension.storage.armed || !extension.storage.snapshot || !view.editable) return;
      window.setTimeout(() => {
        if (!extension.storage.armed || !extension.storage.snapshot || !view.editable) return;
        const tr = applyStyle(view.state, extension.storage.snapshot, {
          includeBlock: extension.storage.includeBlock,
        });
        if (!tr) {
          if (view.state.selection.empty) {
            extension.options.onNotify?.("Select text to apply the style");
          }
          return;
        }
        if (!extension.storage.sticky) {
          extension.storage.armed = false;
          extension.storage.sticky = false;
        }
        view.dispatch(tr.setMeta("painter", true));
      }, delayMs);
    };

    return [
      new Plugin({
        key: PAINTER_KEY,
        props: {
          handleDOMEvents: {
            pointerup(view, event) {
              if (event.pointerType === "touch") return false;
              applyFromDomEvent(view, 0);
              return false;
            },
            touchend(view) {
              applyFromDomEvent(view, 80);
              return false;
            },
          },
        },
      }),
    ];
  },
});
