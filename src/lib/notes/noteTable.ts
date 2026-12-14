/**
 * Table node attributes (v11.4 P5.3/P5.4): row height + table/cell borders +
 * RowResize drag plugin. Old documents have none of these attributes, so every
 * default is permissive.
 */
import { Extension } from "@tiptap/core";
import { Table, TableRow } from "@tiptap/extension-table";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { columnResizing, columnResizingPluginKey } from "@tiptap/pm/tables";
import { sanitizeNoteColor } from "./noteColors";
import { clampBorderWidth, clampRowHeight } from "./tableSize";

export type TableBorderStyle = "grid" | "outer" | "rows" | "columns" | "none";
export type TableBorderWidth = 0 | 1 | 2 | 3 | 4;

export const TABLE_BORDER_STYLES: Array<{ value: TableBorderStyle; label: string }> = [
  { value: "grid", label: "All" },
  { value: "outer", label: "Outer" },
  { value: "rows", label: "Rows" },
  { value: "columns", label: "Columns" },
  { value: "none", label: "None" },
];

export const DEFAULT_TABLE_BORDER_STYLE: TableBorderStyle = "grid";
export const DEFAULT_TABLE_BORDER_WIDTH = 1;

export function normalizeBorderStyle(value: unknown): TableBorderStyle {
  return TABLE_BORDER_STYLES.some((style) => style.value === value) ? (value as TableBorderStyle) : DEFAULT_TABLE_BORDER_STYLE;
}

function parseWidth(value: unknown): number {
  return clampBorderWidth(Number.parseInt(String(value ?? ""), 10));
}

export const NoteTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      borderStyle: {
        default: DEFAULT_TABLE_BORDER_STYLE,
        parseHTML: (element: HTMLElement) => normalizeBorderStyle(element.getAttribute("data-borders")),
        renderHTML: (attributes: Record<string, unknown>) => ({
          "data-borders": normalizeBorderStyle(attributes.borderStyle),
        }),
      },
      borderWidth: {
        default: DEFAULT_TABLE_BORDER_WIDTH,
        parseHTML: (element: HTMLElement) => parseWidth(element.getAttribute("data-bw")),
        renderHTML: (attributes: Record<string, unknown>) => ({
          "data-bw": String(parseWidth(attributes.borderWidth)),
          style: `--tbl-bw: ${parseWidth(attributes.borderWidth)}px`,
        }),
      },
      borderColor: {
        default: null as string | null,
        parseHTML: (element: HTMLElement) =>
          sanitizeNoteColor(element.style.getPropertyValue("--tbl-bc") || element.getAttribute("data-bc")),
        renderHTML: (attributes: Record<string, unknown>) => {
          const color = sanitizeNoteColor(attributes.borderColor);
          return color ? { "data-bc": color, style: `--tbl-bc: ${color}` } : {};
        },
      },
    };
  },
  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];
    // Table.addProseMirrorPlugins skips columnResizing when editor.isEditable is
    // false at mount (PageEditor starts non-editable until data loads). Register
    // it here because prosemirror-tables already checks view.editable per event.
    if (this.options.resizable && !this.editor.isEditable) {
      return [
        columnResizing({
          handleWidth: this.options.handleWidth,
          cellMinWidth: this.options.cellMinWidth,
          defaultCellMinWidth: this.options.cellMinWidth,
          View: null,
          lastColumnResizable: this.options.lastColumnResizable,
        }),
        ...parentPlugins,
      ];
    }
    return parentPlugins;
  },
});

export const NoteTableRow = TableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      rowHeight: {
        default: null as number | null,
        parseHTML: (element: HTMLElement) => {
          const value = Number.parseFloat(element.getAttribute("data-row-height") ?? "");
          return Number.isFinite(value) ? clampRowHeight(value) : null;
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const value = typeof attributes.rowHeight === "number" ? clampRowHeight(attributes.rowHeight) : null;
          return value ? { "data-row-height": String(value), style: `height: ${value}px` } : {};
        },
      },
    };
  },
});

/**
 * Store `height` (px) as the `rowHeight` attribute of the table row that
 * contains the DOM element `row`. One transaction = one undo step.
 */
export function commitRowHeight(view: EditorView, row: HTMLTableRowElement, height: number): boolean {
  try {
    const innerPos = view.posAtDOM(row, 0);
    const $pos = view.state.doc.resolve(innerPos);
    for (let d = $pos.depth; d > 0; d -= 1) {
      const node = $pos.node(d);
      if (node.type.name === "tableRow") {
        view.dispatch(
          view.state.tr.setNodeMarkup($pos.before(d), undefined, {
            ...node.attrs,
            rowHeight: clampRowHeight(height),
          })
        );
        return true;
      }
    }
  } catch {
    // The row may have been detached while dragging.
  }
  return false;
}

const ROW_RESIZE_KEY = new PluginKey("noteRowResize");
const ROW_HIT_MARGIN = 4;
const COL_PRIORITY_MARGIN = 6;

function findRowResizeHit(
  view: { dom: HTMLElement; state: Parameters<typeof columnResizingPluginKey.getState>[0] },
  event: PointerEvent
): { cell: HTMLTableCellElement; row: HTMLTableRowElement } | null {
  if (event.pointerType === "touch") return null;
  const colState = columnResizingPluginKey.getState(view.state);
  if (colState && colState.activeHandle > -1) return null;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return null;
  const cell = target.closest("td, th");
  if (!(cell instanceof HTMLTableCellElement) || !view.dom.contains(cell)) return null;
  const row = cell.closest("tr");
  if (!(row instanceof HTMLTableRowElement)) return null;

  const rect = cell.getBoundingClientRect();
  const nearBottom = Math.abs(rect.bottom - event.clientY) <= ROW_HIT_MARGIN;
  const nearColEdge =
    Math.abs(rect.right - event.clientX) <= COL_PRIORITY_MARGIN ||
    Math.abs(rect.left - event.clientX) <= COL_PRIORITY_MARGIN;
  if (!nearBottom || nearColEdge) return null;
  return { cell, row };
}

/** Drag bottom edge of any table cell to set `rowHeight` on its tableRow. */
export const RowResize = Extension.create({
  name: "rowResize",
  addProseMirrorPlugins() {
    let dragging = false;
    return [
      new Plugin({
        key: ROW_RESIZE_KEY,
        props: {
          handleDOMEvents: {
            pointermove(view, event) {
              if (dragging) return false;
              if (!view.editable) {
                view.dom.classList.remove("row-resize-cursor");
                return false;
              }
              const hit = findRowResizeHit(view, event);
              view.dom.classList.toggle("row-resize-cursor", Boolean(hit));
              return false;
            },
            mouseleave(view) {
              if (!dragging) view.dom.classList.remove("row-resize-cursor");
              return false;
            },
            pointerdown(view, event) {
              if (!view.editable || event.button !== 0) return false;
              const hit = findRowResizeHit(view, event);
              if (!hit) return false;

              event.preventDefault();
              dragging = true;
              const { row } = hit;
              const tableEl = row.closest("table");
              const tableRect = tableEl?.getBoundingClientRect();
              const startY = event.clientY;
              const startHeight = row.getBoundingClientRect().height;
              const startBottom = row.getBoundingClientRect().bottom;
              let currentHeight = clampRowHeight(startHeight);

              const guide = document.createElement("div");
              guide.style.position = "fixed";
              guide.style.left = `${tableRect?.left ?? row.getBoundingClientRect().left}px`;
              guide.style.width = `${tableRect?.width ?? row.getBoundingClientRect().width}px`;
              guide.style.height = "2px";
              guide.style.background = "hsl(var(--primary) / 0.7)";
              guide.style.pointerEvents = "none";
              guide.style.zIndex = "50";
              guide.style.top = `${row.getBoundingClientRect().bottom}px`;
              document.body.appendChild(guide);

              const cleanup = () => {
                dragging = false;
                view.dom.classList.remove("row-resize-cursor");
                guide.remove();
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
                window.removeEventListener("pointercancel", onCancel);
                window.removeEventListener("keydown", onKeyDown);
              };

              const onMove = (moveEvent: PointerEvent) => {
                // Preview with the guide line only. Writing to the row's DOM here would
                // make ProseMirror redraw the table and replace the row element.
                currentHeight = clampRowHeight(startHeight + (moveEvent.clientY - startY));
                guide.style.top = `${startBottom + (currentHeight - startHeight)}px`;
              };

              const onCancel = () => {
                cleanup();
              };

              const onKeyDown = (keyEvent: KeyboardEvent) => {
                if (keyEvent.key === "Escape") {
                  keyEvent.preventDefault();
                  onCancel();
                }
              };

              const onUp = () => {
                cleanup();
                if (Math.abs(currentHeight - startHeight) >= 1) commitRowHeight(view, row, currentHeight);
              };

              window.addEventListener("pointermove", onMove);
              window.addEventListener("pointerup", onUp);
              window.addEventListener("pointercancel", onCancel);
              window.addEventListener("keydown", onKeyDown);
              return true;
            },
          },
        },
      }),
    ];
  },
});
