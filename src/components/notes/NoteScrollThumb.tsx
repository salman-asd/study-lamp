"use client";

import * as React from "react";
import {
  computeScrollThumb,
  computeScrollTopFromThumbDelta,
} from "@/lib/notes/scrollThumb";

const SCROLL_HOLD_MS = 900;

export interface NoteScrollThumbProps {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  hasToolbar: boolean;
}

interface DragState {
  pointerId: number;
  startY: number;
  startScrollTop: number;
  maxTravel: number;
}

/**
 * Custom scrollbar thumb for the note editor's scroll container.
 * Positioned over the scroll viewport so its track starts at the bottom edge of
 * the sticky toolbar (or 0 when there is no toolbar) and follows it as it slides.
 * Updates directly via DOM refs in a single rAF per frame with no per-scroll state.
 */
export function NoteScrollThumb({ scrollRef, hasToolbar }: NoteScrollThumbProps) {
  const thumbRef = React.useRef<HTMLDivElement | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const hideTimerRef = React.useRef<number | null>(null);
  const hoveredRef = React.useRef(false);
  const scrollableRef = React.useRef(false);
  const pendingScrollRevealRef = React.useRef(false);
  const dragRef = React.useRef<DragState | null>(null);
  const hasToolbarRef = React.useRef(hasToolbar);

  const clearHideTimer = React.useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const setVisible = React.useCallback((next: boolean) => {
    const thumb = thumbRef.current;
    if (!thumb) return;
    thumb.dataset.visible = next && scrollableRef.current ? "true" : "false";
  }, []);

  const scheduleHide = React.useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      if (!hoveredRef.current && !dragRef.current) {
        setVisible(false);
      }
    }, SCROLL_HOLD_MS);
  }, [clearHideTimer, setVisible]);

  const measureTopInset = React.useCallback((container: HTMLElement): number => {
    if (!hasToolbarRef.current) return 0;
    const toolbar = container.querySelector<HTMLElement>("[data-note-toolbar]");
    if (!toolbar) return 0;
    return Math.max(
      0,
      toolbar.getBoundingClientRect().bottom - container.getBoundingClientRect().top,
    );
  }, []);

  const applyGeometry = React.useCallback(() => {
    const container = scrollRef.current;
    const thumb = thumbRef.current;
    if (!container || !thumb) return;

    const topInset = measureTopInset(container);
    const rect = computeScrollThumb({
      scrollTop: container.scrollTop,
      scrollHeight: container.scrollHeight,
      clientHeight: container.clientHeight,
      topInset,
    });

    if (!rect) {
      scrollableRef.current = false;
      pendingScrollRevealRef.current = false;
      thumb.dataset.scrollable = "false";
      thumb.dataset.visible = "false";
      thumb.style.visibility = "hidden";
      thumb.style.height = "0px";
      thumb.style.transform = "translate3d(0, 0, 0)";
      return;
    }

    scrollableRef.current = true;
    thumb.dataset.scrollable = "true";
    thumb.style.visibility = "visible";
    thumb.style.height = `${rect.height}px`;
    thumb.style.transform = `translate3d(0, ${rect.top}px, 0)`;

    if (hoveredRef.current || dragRef.current || pendingScrollRevealRef.current) {
      thumb.dataset.visible = "true";
      if (pendingScrollRevealRef.current && !dragRef.current) {
        scheduleHide();
      }
    }
    pendingScrollRevealRef.current = false;
  }, [measureTopInset, scheduleHide, scrollRef]);

  const scheduleUpdate = React.useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      applyGeometry();
    });
  }, [applyGeometry]);

  React.useEffect(() => {
    hasToolbarRef.current = hasToolbar;
    scheduleUpdate();
  }, [hasToolbar, scheduleUpdate]);

  React.useEffect(() => {
    const container = scrollRef.current;
    const thumb = thumbRef.current;
    if (!container || !thumb) return;
    const wrapper = thumb.parentElement;

    const cancelRaf = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const onScroll = () => {
      pendingScrollRevealRef.current = true;
      scheduleUpdate();
    };

    const onPointerEnter = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      hoveredRef.current = true;
      clearHideTimer();
      if (scrollableRef.current) setVisible(true);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || hoveredRef.current) return;
      hoveredRef.current = true;
      clearHideTimer();
      if (scrollableRef.current) setVisible(true);
    };

    const onPointerLeave = () => {
      hoveredRef.current = false;
      if (!dragRef.current && hideTimerRef.current === null) {
        setVisible(false);
      }
    };

    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleUpdate);
    const observeContent = () => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
      resizeObserver.observe(container);
      const column = container.querySelector(".note-column");
      if (column) resizeObserver.observe(column);
      const content = container.querySelector(".note-content");
      if (content) resizeObserver.observe(content);
      const toolbar = container.querySelector("[data-note-toolbar]");
      if (toolbar) resizeObserver.observe(toolbar);
    };
    observeContent();

    const mutationObserver =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver((mutations) => {
            if (mutations.some((m) => m.type === "childList")) {
              observeContent();
            }
            scheduleUpdate();
          });
    mutationObserver?.observe(container, {
      attributes: true,
      attributeFilter: ["style"],
      childList: true,
    });

    container.addEventListener("scroll", onScroll, { passive: true });
    wrapper?.addEventListener("pointerenter", onPointerEnter);
    wrapper?.addEventListener("pointermove", onPointerMove);
    wrapper?.addEventListener("pointerleave", onPointerLeave);
    window.visualViewport?.addEventListener("resize", scheduleUpdate);
    window.addEventListener("resize", scheduleUpdate, { passive: true });

    scheduleUpdate();

    return () => {
      cancelRaf();
      clearHideTimer();
      container.removeEventListener("scroll", onScroll);
      wrapper?.removeEventListener("pointerenter", onPointerEnter);
      wrapper?.removeEventListener("pointermove", onPointerMove);
      wrapper?.removeEventListener("pointerleave", onPointerLeave);
      window.visualViewport?.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [
    clearHideTimer,
    hasToolbar,
    scheduleUpdate,
    scrollRef,
    setVisible,
  ]);

  const finishDrag = React.useCallback(
    (pointerId: number) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;
      const thumb = thumbRef.current;
      dragRef.current = null;
      if (thumb) {
        delete thumb.dataset.dragging;
        try {
          if (thumb.hasPointerCapture?.(pointerId)) {
            thumb.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore if capture was already released.
        }
      }
      if (!hoveredRef.current) {
        scheduleHide();
      }
    },
    [scheduleHide],
  );

  return (
    <div
      ref={thumbRef}
      aria-hidden="true"
      data-visible="false"
      data-scrollable="false"
      onPointerDown={(event) => {
        const container = scrollRef.current;
        const thumb = thumbRef.current;
        if (!container || !thumb || !scrollableRef.current) return;
        if (thumb.dataset.visible !== "true") return;
        if (event.pointerType === "mouse" && event.button !== 0) return;

        event.preventDefault();
        event.stopPropagation();
        clearHideTimer();

        const topInset = measureTopInset(container);
        const rect = computeScrollThumb({
          scrollTop: container.scrollTop,
          scrollHeight: container.scrollHeight,
          clientHeight: container.clientHeight,
          topInset,
        });
        if (!rect) return;

        const maxTravel = Math.max(0, container.clientHeight - topInset - rect.height);
        dragRef.current = {
          pointerId: event.pointerId,
          startY: event.clientY,
          startScrollTop: container.scrollTop,
          maxTravel,
        };
        thumb.dataset.dragging = "true";
        thumb.dataset.visible = "true";
        try {
          thumb.setPointerCapture?.(event.pointerId);
        } catch {
          // Ignore synthetic pointer events without active capture.
        }
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        const container = scrollRef.current;
        if (!drag || !container || drag.pointerId !== event.pointerId) return;

        const topInset = measureTopInset(container);
        container.scrollTop = computeScrollTopFromThumbDelta({
          startScrollTop: drag.startScrollTop,
          deltaY: event.clientY - drag.startY,
          scrollHeight: container.scrollHeight,
          clientHeight: container.clientHeight,
          topInset,
          maxTravel: drag.maxTravel,
        });
      }}
      onPointerUp={(event) => finishDrag(event.pointerId)}
      onPointerCancel={(event) => finishDrag(event.pointerId)}
      onLostPointerCapture={(event) => finishDrag(event.pointerId)}
      className="note-scroll-thumb print:hidden"
    >
      <div className="note-scroll-thumb-pill" />
    </div>
  );
}
