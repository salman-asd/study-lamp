"use client";

import * as React from "react";

const HOLD_MS = 500;
const MOVE_TOLERANCE_PX = 10;

/**
 * Touch-and-hold. Returns handlers to spread on the element. The click that follows a hold is
 * swallowed, so holding a row that contains links does not also open them. Mouse input is ignored.
 */
export function useLongPress(onLongPress: () => void) {
  const timer = React.useRef<number | null>(null);
  const start = React.useRef({ x: 0, y: 0 });
  const fired = React.useRef(false);

  const cancel = React.useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);
  React.useEffect(() => cancel, [cancel]);

  return {
    onPointerDown: (event: React.PointerEvent) => {
      fired.current = false;
      cancel();
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      // Holding a control (or a portalled menu item) is not a hold on the row.
      const target = event.target as Element;
      if (!event.currentTarget.contains(target) || target.closest("button,[data-no-hold]")) return;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = window.setTimeout(() => {
        fired.current = true;
        onLongPress();
      }, HOLD_MS);
    },
    onPointerMove: (event: React.PointerEvent) => {
      if (Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > MOVE_TOLERANCE_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onClickCapture: (event: React.MouseEvent) => {
      if (!fired.current) return;
      fired.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    onContextMenu: (event: React.MouseEvent) => {
      if (timer.current !== null || fired.current) event.preventDefault();
    },
  };
}
