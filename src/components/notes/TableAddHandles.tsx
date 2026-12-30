"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { Plus } from "lucide-react";
import { AppTooltip } from "@/components/ui/tooltip";

type EdgeHandle =
  | { kind: "col"; cell: HTMLTableCellElement; top: number; left: number; height: number }
  | { kind: "row"; cell: HTMLTableCellElement; top: number; left: number; width: number };

const EDGE_MARGIN = 12;

/**
 * Edge "+" handles for tables (v11.4 P5.1 Part B):
 * hovering near the right edge of the last column shows a vertical "+" to add
 * a column; hovering near the bottom edge of the last row shows a horizontal
 * "+" to add a row. Hidden in reading mode and on coarse-pointer devices.
 */
export function TableAddHandles({ editor }: { editor: Editor }) {
  const [handle, setHandle] = React.useState<EdgeHandle | null>(null);
  const hoveringHandleRef = React.useRef(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(pointer: coarse)").matches) return;

    const editorDom = editor.view.dom;

    const computeHandle = (event: MouseEvent): EdgeHandle | null => {
      if (!editor.isEditable) return null;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return null;
      const cell = target.closest("td, th");
      if (!(cell instanceof HTMLTableCellElement) || !editorDom.contains(cell)) return null;
      const row = cell.closest("tr");
      const table = cell.closest("table");
      if (!(row instanceof HTMLTableRowElement) || !(table instanceof HTMLTableElement)) return null;

      const cellRect = cell.getBoundingClientRect();
      const tableRect = table.getBoundingClientRect();
      const isLastCol = cell === row.lastElementChild;
      const tbody = row.parentElement;
      const isLastRow = tbody ? row === tbody.lastElementChild : false;

      if (isLastCol && Math.abs(cellRect.right - event.clientX) <= EDGE_MARGIN) {
        return {
          kind: "col",
          cell,
          top: tableRect.top,
          left: tableRect.right + 4,
          height: tableRect.height,
        };
      }
      if (isLastRow && Math.abs(cellRect.bottom - event.clientY) <= EDGE_MARGIN) {
        return {
          kind: "row",
          cell,
          top: tableRect.bottom + 4,
          left: tableRect.left,
          width: tableRect.width,
        };
      }
      return null;
    };

    const onMouseMove = (event: MouseEvent) => {
      if (hoveringHandleRef.current) return;
      const next = computeHandle(event);
      if (!next) {
        setHandle(null);
        return;
      }
      // Keep the edge handle above the docked selection toolbar.
      const dock = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue("--note-dock-height"),
      );
      const clearance = Number.isFinite(dock) && dock > 0 ? dock : 0;
      if (next.top + 24 > window.innerHeight - clearance) {
        setHandle(null);
        return;
      }
      setHandle(next);
    };

    const onClear = () => {
      if (!hoveringHandleRef.current) setHandle(null);
    };

    editorDom.addEventListener("mousemove", onMouseMove);
    editorDom.addEventListener("mouseleave", onClear);
    window.addEventListener("scroll", onClear, true);
    window.addEventListener("resize", onClear);
    return () => {
      editorDom.removeEventListener("mousemove", onMouseMove);
      editorDom.removeEventListener("mouseleave", onClear);
      window.removeEventListener("scroll", onClear, true);
      window.removeEventListener("resize", onClear);
    };
  }, [editor]);

  if (!handle || !editor.isEditable) return null;

  const runAdd = () => {
    try {
      const pos = editor.view.posAtDOM(handle.cell, 0);
      const chain = editor
        .chain()
        .focus()
        .command(({ tr }) => {
          const safePos = Math.min(Math.max(0, pos), tr.doc.content.size);
          tr.setSelection(TextSelection.near(tr.doc.resolve(safePos)));
          return true;
        });
      if (handle.kind === "col") chain.addColumnAfter().run();
      else chain.addRowAfter().run();
    } catch {
      // Cell may have detached before click.
    } finally {
      hoveringHandleRef.current = false;
      setHandle(null);
    }
  };

  if (handle.kind === "col") {
    return (
      <AppTooltip label="Add column" side="right">
        <button
          type="button"
          aria-label="Add column after"
          onMouseDown={(event) => event.preventDefault()}
          onMouseEnter={() => {
            hoveringHandleRef.current = true;
          }}
          onMouseLeave={() => {
            hoveringHandleRef.current = false;
            setHandle(null);
          }}
          onClick={runAdd}
          style={{ top: handle.top, left: handle.left, height: Math.max(24, handle.height) }}
          className="fixed z-30 flex w-5 cursor-pointer items-center justify-center rounded border border-border bg-popover/95 text-muted-foreground shadow-sm transition-colors hover:bg-secondary hover:text-foreground"
        >
          <Plus className="pointer-events-none h-3.5 w-3.5" aria-hidden />
        </button>
      </AppTooltip>
    );
  }

  return (
    <AppTooltip label="Add row" side="bottom">
      <button
        type="button"
        aria-label="Add row after"
        onMouseDown={(event) => event.preventDefault()}
        onMouseEnter={() => {
          hoveringHandleRef.current = true;
        }}
        onMouseLeave={() => {
          hoveringHandleRef.current = false;
          setHandle(null);
        }}
        onClick={runAdd}
        style={{ top: handle.top, left: handle.left, width: Math.max(24, handle.width) }}
        className="fixed z-30 flex h-5 cursor-pointer items-center justify-center rounded border border-border bg-popover/95 text-muted-foreground shadow-sm transition-colors hover:bg-secondary hover:text-foreground"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
      </button>
    </AppTooltip>
  );
}
