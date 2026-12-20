"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import { AppTooltip } from "@/components/ui/tooltip";
import { commitRowHeight } from "@/lib/notes/noteTable";
import { clampRowHeight } from "@/lib/notes/tableSize";

/** How close (px) the pointer must be to a row border to show the handle. */
const NEAR = 7;
/** Keep clear of the column-resize zone at the left/right edge of a cell. */
const SIDE_INSET = 8;
/** Handle height. Smaller than TableAddHandles' offset so the two never overlap. */
const STRIP = 8;

interface Handle {
  row: HTMLTableRowElement;
  top: number;
  left: number;
  width: number;
}

/**
 * A real, grabbable row-resize handle on the bottom border of a table row.
 * Hover the border between two rows (or the bottom border of the table): a
 * thin bar appears; drag it up or down. Works with mouse, pen and touch
 * (pointer capture), Escape cancels, one undo step per drag.
 */
export function TableRowResizeHandle({ editor }: { editor: Editor }) {
  const [handle, setHandle] = React.useState<Handle | null>(null);
  const [active, setActive] = React.useState(false);
  const dragRef = React.useRef<{
    row: HTMLTableRowElement;
    startY: number;
    startHeight: number;
    startBottom: number;
    current: number;
    pointerId: number;
  } | null>(null);
  const stripRef = React.useRef<HTMLDivElement | null>(null);
  const overStripRef = React.useRef(false);

  React.useEffect(() => {
    const editorDom = editor.view.dom;

    const compute = (event: PointerEvent): Handle | null => {
      if (!editor.isEditable) return null;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return null;
      const cell = target.closest("td, th");
      if (!(cell instanceof HTMLTableCellElement) || !editorDom.contains(cell)) return null;
      const table = cell.closest("table");
      if (!(table instanceof HTMLTableElement)) return null;

      // The pointer may sit in the top half of the NEXT row while being near the
      // border of the previous one, so look at every row of this table.
      let best: HTMLTableRowElement | null = null;
      let bestDistance = NEAR + 1;
      for (const row of Array.from(table.rows)) {
        const distance = Math.abs(row.getBoundingClientRect().bottom - event.clientY);
        if (distance < bestDistance) {
          best = row;
          bestDistance = distance;
        }
      }
      if (!best) return null;

      // Pick the cell under the pointer in that row.
      const cells = Array.from(best.cells);
      const hit =
        cells.find((c) => {
          const r = c.getBoundingClientRect();
          return event.clientX >= r.left && event.clientX <= r.right;
        }) ?? null;
      if (!hit) return null;
      const rect = hit.getBoundingClientRect();
      if (event.clientX - rect.left < SIDE_INSET || rect.right - event.clientX < SIDE_INSET) {
        return null; // column-resize wins at the vertical borders
      }
      const rowRect = best.getBoundingClientRect();
      return {
        row: best,
        top: rowRect.bottom,
        left: rect.left + SIDE_INSET,
        width: Math.max(24, rect.width - SIDE_INSET * 2),
      };
    };

    const onMove = (event: PointerEvent) => {
      if (dragRef.current || overStripRef.current) return;
      if (event.pointerType === "touch") return;
      const next = compute(event);
      setHandle((prev) => {
        if (!next && !prev) return prev;
        if (
          next &&
          prev &&
          prev.row === next.row &&
          Math.abs(prev.top - next.top) < 0.5 &&
          Math.abs(prev.left - next.left) < 0.5 &&
          Math.abs(prev.width - next.width) < 0.5
        ) {
          return prev;
        }
        return next;
      });
    };
    const onLeave = () => {
      if (!dragRef.current && !overStripRef.current) setHandle(null);
    };
    const onScroll = () => {
      if (!dragRef.current) setHandle(null);
    };

    editorDom.addEventListener("pointermove", onMove);
    editorDom.addEventListener("pointerleave", onLeave);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      editorDom.removeEventListener("pointermove", onMove);
      editorDom.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [editor]);

  // The bar unmounts without a pointerleave when the handle clears: reset the flag.
  React.useEffect(() => {
    if (!handle) overStripRef.current = false;
  }, [handle]);
  if (!handle || !editor.isEditable) return null;

  const finish = (commit: boolean) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    overStripRef.current = false; // the bar unmounts, so no pointerleave will reset this
    setActive(false);
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
    // Never write to the row's DOM while dragging: ProseMirror would see the
    // mutation, redraw the table and replace the row element under us.
    if (commit && Math.abs(drag.current - drag.startHeight) >= 1) {
      commitRowHeight(editor.view, drag.row, drag.current);
    }
    setHandle(null);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const row = handle.row;
    event.currentTarget.setPointerCapture(event.pointerId);
    const startHeight = row.getBoundingClientRect().height;
    dragRef.current = {
      row,
      startY: event.clientY,
      startHeight,
      startBottom: row.getBoundingClientRect().bottom,
      current: clampRowHeight(startHeight),
      pointerId: event.pointerId,
    };
    setActive(true);
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    drag.current = clampRowHeight(drag.startHeight + (event.clientY - drag.startY));
    // Preview only: move the handle bar; the table itself is updated on release.
    const top = drag.startBottom + (drag.current - drag.startHeight);
    setHandle((prev) => (prev ? { ...prev, top } : prev));
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    finish(true);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && dragRef.current) {
      event.preventDefault();
      finish(false);
    }
  };

  return (
    <AppTooltip label="Drag to resize row" side="top" disabled={active}>
      <div
        ref={stripRef}
        role="separator"
        aria-orientation="horizontal"
        aria-label="Drag to resize row height"
        tabIndex={-1}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => finish(false)}
        onKeyDown={onKeyDown}
        onPointerEnter={() => {
          overStripRef.current = true;
        }}
        onPointerLeave={() => {
          overStripRef.current = false;
          if (!dragRef.current) setHandle(null);
        }}
        style={{ top: handle.top - STRIP / 2, left: handle.left, width: handle.width, height: STRIP, touchAction: "none" }}
        className="fixed z-30 flex cursor-row-resize items-center"
      >
        <div
          className={
            "pointer-events-none h-[3px] w-full rounded-full transition-colors " +
            (active ? "bg-primary" : "bg-primary/60")
          }
        />
      </div>
    </AppTooltip>
  );
}
