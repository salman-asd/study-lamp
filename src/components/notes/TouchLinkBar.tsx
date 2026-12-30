"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import { getMarkRange } from "@tiptap/core";
import { autoUpdate, flip, offset, shift, useFloating } from "@floating-ui/react-dom";
import { Copy, ExternalLink, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { askForUrl } from "@/lib/notes/urlPrompt";
import {
  LONG_PRESS_DELAY_MS,
  formatLinkPreviewLabel,
  getSafeAnchorHref,
  isWithinTouchTolerance,
  shouldTriggerTouchLinkTap,
} from "@/lib/notes/touchLink";

interface ActiveTouchLink {
  anchorEl: HTMLAnchorElement;
  href: string;
  from: number | null;
  to: number | null;
}

interface TouchGestureState {
  pointerId: number;
  startX: number;
  startY: number;
  startTime: number;
  anchorEl: HTMLAnchorElement;
  href: string;
  moved: boolean;
  longPressTriggered: boolean;
  timerId: number | null;
}

function resolveLinkMarkRange(
  editor: Editor,
  anchorEl: HTMLAnchorElement,
): { from: number; to: number } | null {
  try {
    const linkType = editor.state.schema.marks.link;
    if (!linkType) return null;
    const basePos = editor.view.posAtDOM(anchorEl, 0);
    const maxPos = editor.state.doc.content.size;
    for (const candidate of [basePos, basePos + 1, Math.max(0, basePos - 1)]) {
      if (candidate < 0 || candidate > maxPos) continue;
      const $pos = editor.state.doc.resolve(candidate);
      const range = getMarkRange($pos, linkType);
      if (range) return range;
    }
  } catch {
    // Ignore detached DOM nodes
  }
  return null;
}

/**
 * Floating touch bar for links inside the note editor, reading mode, and shared view:
 * - Touch tap on a link in edit mode shows Open, Copy link, Edit, Remove.
 * - Touch long-press on a link in reading mode / shared view shows Open, Copy link.
 * - Desktop mouse clicks and desktop right-click context menus remain untouched.
 */
export function TouchLinkBar({
  editor,
  editable,
}: {
  editor: Editor | null;
  editable: boolean;
}) {
  const [active, setActive] = React.useState<ActiveTouchLink | null>(null);
  const barRef = React.useRef<HTMLDivElement | null>(null);
  const gestureRef = React.useRef<TouchGestureState | null>(null);
  const suppressClickUntilRef = React.useRef(0);
  const suppressContextUntilRef = React.useRef(0);

  const { refs, floatingStyles } = useFloating({
    open: active !== null,
    placement: "top",
    strategy: "fixed",
    middleware: [offset(8), flip({ padding: 12 }), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });

  const close = React.useCallback(() => {
    setActive(null);
  }, []);

  React.useEffect(() => {
    if (!active) return;
    refs.setReference(active.anchorEl);
  }, [active, refs]);

  React.useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;

    const clearTimer = (gesture: TouchGestureState | null) => {
      if (gesture?.timerId != null) {
        window.clearTimeout(gesture.timerId);
        gesture.timerId = null;
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      const target = event.target instanceof Element ? event.target : null;
      const anchorEl = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchorEl || !dom.contains(anchorEl)) return;

      const safeHref = getSafeAnchorHref(anchorEl.getAttribute("href"));
      if (!safeHref) return;

      clearTimer(gestureRef.current);
      const gesture: TouchGestureState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startTime: Date.now(),
        anchorEl,
        href: safeHref,
        moved: false,
        longPressTriggered: false,
        timerId: null,
      };

      if (!editable) {
        gesture.timerId = window.setTimeout(() => {
          gesture.timerId = null;
          if (gesture.moved || !anchorEl.isConnected) return;
          gesture.longPressTriggered = true;
          const now = Date.now();
          suppressClickUntilRef.current = now + 700;
          suppressContextUntilRef.current = now + 700;
          setActive({ anchorEl, href: safeHref, from: null, to: null });
        }, LONG_PRESS_DELAY_MS);
      }

      gestureRef.current = gesture;
    };

    const onPointerMove = (event: PointerEvent) => {
      const gesture = gestureRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      if (!isWithinTouchTolerance(gesture.startX, gesture.startY, event.clientX, event.clientY)) {
        gesture.moved = true;
        clearTimer(gesture);
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const gesture = gestureRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      clearTimer(gesture);
      const elapsedMs = Date.now() - gesture.startTime;

      if (
        shouldTriggerTouchLinkTap({
          pointerType: event.pointerType,
          moved: gesture.moved,
          elapsedMs,
          longPressTriggered: gesture.longPressTriggered,
          editable,
        })
      ) {
        suppressClickUntilRef.current = Date.now() + 450;
        const range = resolveLinkMarkRange(editor, gesture.anchorEl);
        setActive({
          anchorEl: gesture.anchorEl,
          href: gesture.href,
          from: range?.from ?? null,
          to: range?.to ?? null,
        });
      }

      gestureRef.current = null;
    };

    const onPointerCancel = (event: PointerEvent) => {
      const gesture = gestureRef.current;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      clearTimer(gesture);
      gestureRef.current = null;
    };

    const onClickCapture = (event: MouseEvent) => {
      if (Date.now() <= suppressClickUntilRef.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const onContextMenuCapture = (event: MouseEvent) => {
      if (!editable && Date.now() <= suppressContextUntilRef.current) {
        event.preventDefault();
      }
    };

    dom.addEventListener("pointerdown", onPointerDown, true);
    dom.addEventListener("pointermove", onPointerMove, true);
    dom.addEventListener("pointerup", onPointerUp, true);
    dom.addEventListener("pointercancel", onPointerCancel, true);
    dom.addEventListener("click", onClickCapture, true);
    dom.addEventListener("contextmenu", onContextMenuCapture, true);

    return () => {
      clearTimer(gestureRef.current);
      gestureRef.current = null;
      dom.removeEventListener("pointerdown", onPointerDown, true);
      dom.removeEventListener("pointermove", onPointerMove, true);
      dom.removeEventListener("pointerup", onPointerUp, true);
      dom.removeEventListener("pointercancel", onPointerCancel, true);
      dom.removeEventListener("click", onClickCapture, true);
      dom.removeEventListener("contextmenu", onContextMenuCapture, true);
    };
  }, [editor, editable]);

  React.useEffect(() => {
    if (!active) return;

    const onOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (barRef.current?.contains(target)) return;
      if (active.anchorEl.contains(target)) return;
      close();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };

    const onScroll = () => {
      close();
    };

    document.addEventListener("pointerdown", onOutsidePointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);

    return () => {
      document.removeEventListener("pointerdown", onOutsidePointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [active, close]);

  React.useEffect(() => {
    if (!active || !editor) return;
    const onTransaction = () => {
      if (!active.anchorEl.isConnected) {
        close();
      }
    };
    editor.on("transaction", onTransaction);
    return () => {
      editor.off("transaction", onTransaction);
    };
  }, [active, editor, close]);

  if (!active || !editor) return null;

  const handleOpen = () => {
    const safe = getSafeAnchorHref(active.href);
    close();
    if (!safe) {
      toast.error("Blocked unsafe link.");
      return;
    }
    window.open(safe, "_blank", "noopener,noreferrer");
  };

  const handleCopy = async () => {
    const href = active.href;
    close();
    try {
      await navigator.clipboard.writeText(href);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy link.");
    }
  };

  const selectTargetLink = () => {
    const range =
      active.from != null && active.to != null
        ? { from: active.from, to: active.to }
        : resolveLinkMarkRange(editor, active.anchorEl);
    if (range) {
      editor.chain().focus().setTextSelection(range).extendMarkRange("link").run();
      return true;
    }
    return false;
  };

  const handleEdit = async () => {
    const currentHref = active.href;
    close();
    const url = await askForUrl("link", currentHref);
    if (url === null) return;
    selectTargetLink();
    if (url) {
      editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
    } else {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
    }
  };

  const handleRemove = () => {
    selectTargetLink();
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    close();
    toast.success("Link removed");
  };

  const setFloatingRef = (node: HTMLDivElement | null) => {
    barRef.current = node;
    refs.setFloating(node);
  };

  return (
    <div
      ref={setFloatingRef}
      style={floatingStyles}
      role="toolbar"
      aria-label="Link actions"
      className="z-50 flex max-w-[calc(100vw-1rem)] flex-wrap items-center gap-1 rounded-lg border border-border bg-popover/95 p-1 text-popover-foreground shadow-lg backdrop-blur"
    >
      <span className="hidden max-w-[11rem] truncate px-2 text-xs text-muted-foreground sm:inline">
        {formatLinkPreviewLabel(active.href)}
      </span>
      <button
        type="button"
        onClick={handleOpen}
        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary active:bg-secondary pointer-coarse:min-h-11"
      >
        <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        <span>Open</span>
      </button>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary active:bg-secondary pointer-coarse:min-h-11"
      >
        <Copy className="h-3.5 w-3.5" aria-hidden />
        <span>Copy link</span>
      </button>
      {editable && (
        <>
          <button
            type="button"
            onClick={() => void handleEdit()}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary active:bg-secondary pointer-coarse:min-h-11"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden />
            <span>Edit</span>
          </button>
          <button
            type="button"
            onClick={handleRemove}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 active:bg-destructive/10 pointer-coarse:min-h-11"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
            <span>Remove</span>
          </button>
        </>
      )}
    </div>
  );
}
