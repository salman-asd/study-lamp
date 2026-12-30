"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import {
  CHROME_IDLE_MS,
  CHROME_SNAP_DURATION_MS,
  chromeSnapTarget,
  initialChromeScrollState,
  interpolateChromeSnap,
  isKeyboardHeightDelta,
  nextChromeScrollState,
  type ChromeScrollState,
} from "@/lib/navigation/chromeVisibility";

const SCROLL_KEYS = new Set([
  "ArrowDown",
  "ArrowUp",
  "PageDown",
  "PageUp",
  "Home",
  "End",
  " ",
]);

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export interface UseAutoHideChromeOptions {
  headerEl: HTMLElement | null;
  navEl: HTMLElement | null;
  fabEl: HTMLElement | null;
  /** Freezes scroll progress at 0 while true (e.g. + menu open). */
  freezeOpen?: boolean;
  /** Forces the bottom bar and + button fully hidden while true (e.g. software keyboard open). */
  bottomHidden?: boolean;
  scrollElement?: HTMLElement | null;
  extraBarEl?: HTMLElement | null;
}

function applyBarElement(el: HTMLElement | null, progress: number) {
  if (!el) return;
  el.style.setProperty("--chrome-progress", String(progress));
  if (progress > 0.5) el.setAttribute("data-chrome-inert", "true");
  else el.removeAttribute("data-chrome-inert");
}

function applyMainElement(el: HTMLElement | null, progress: number) {
  if (!el) return;
  el.style.setProperty("--chrome-progress", String(progress));
  const noteToolbar = el.querySelector<HTMLElement>("[data-note-toolbar]");
  if (noteToolbar) {
    if (progress > 0.5) noteToolbar.setAttribute("data-chrome-inert", "true");
    else noteToolbar.removeAttribute("data-chrome-inert");
  }
}

function readClampedScrollSample(element: HTMLElement): { scrollTop: number; maxScroll: number } {
  const maxScroll = Math.max(0, element.scrollHeight - element.clientHeight);
  const scrollTop = Math.min(Math.max(element.scrollTop, 0), maxScroll);
  return { scrollTop, maxScroll };
}

/**
 * Scroll-driven chrome progress for phones. Pure maths live in chromeVisibility.ts;
 * this hook drives --chrome-progress on the chrome elements and <main> in rAF without
 * per-frame React state updates, snapping on scrollend / idle fallback.
 */
export function useAutoHideChrome(
  mainRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  options: UseAutoHideChromeOptions,
): { hidden: boolean; reveal: () => void } {
  const { headerEl, navEl, fabEl, freezeOpen = false, bottomHidden = false } = options;
  const { scrollElement, extraBarEl } = options;
  const pathname = usePathname();
  const [visibility, setVisibility] = React.useState({ hidden: false, path: pathname });

  const stateRef = React.useRef<ChromeScrollState>(initialChromeScrollState());
  const displayProgressRef = React.useRef(0);
  const armedRef = React.useRef(false);
  const touchingRef = React.useRef(false);
  const scrollFrameRef = React.useRef(0);
  const snapFrameRef = React.useRef(0);
  const idleTimerRef = React.useRef(0);

  const elementsRef = React.useRef({ headerEl, navEl, fabEl, extraBarEl });
  const freezeRef = React.useRef(freezeOpen);
  const bottomHiddenRef = React.useRef(bottomHidden);
  const reducedMotionRef = React.useRef(false);

  const cancelTimers = React.useCallback(() => {
    if (scrollFrameRef.current) {
      cancelAnimationFrame(scrollFrameRef.current);
      scrollFrameRef.current = 0;
    }
    if (snapFrameRef.current) {
      cancelAnimationFrame(snapFrameRef.current);
      snapFrameRef.current = 0;
    }
    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = 0;
    }
  }, []);

  const syncDOM = React.useCallback(
    (progress: number) => {
      const effectiveHeader =
        enabled && !freezeRef.current && !bottomHiddenRef.current ? progress : 0;
      const effectiveBottom = enabled && bottomHiddenRef.current ? 1 : effectiveHeader;
      displayProgressRef.current = effectiveHeader;
      const { headerEl: header, navEl: nav, fabEl: fab } = elementsRef.current;
      applyMainElement(scrollElement ?? mainRef.current, effectiveHeader);
      applyBarElement(header, effectiveHeader);
      applyBarElement(nav, effectiveBottom);
      applyBarElement(fab, effectiveBottom);
      applyBarElement(extraBarEl ?? null, effectiveBottom);
    },
    [enabled, mainRef, scrollElement, extraBarEl],
  );

  const commitVisibility = React.useCallback(
    (progress: number) => {
      if (progress >= 1) {
        setVisibility((current) =>
          current.hidden && current.path === pathname ? current : { hidden: true, path: pathname },
        );
      } else if (progress <= 0) {
        setVisibility((current) =>
          !current.hidden && current.path === pathname ? current : { hidden: false, path: pathname },
        );
      }
    },
    [pathname],
  );

  const syncProgress = React.useCallback(
    (progress: number) => {
      syncDOM(progress);
      commitVisibility(progress);
    },
    [syncDOM, commitVisibility],
  );

  const reveal = React.useCallback(() => {
    cancelTimers();
    const element = scrollElement ?? mainRef.current;
    const scrollTop = element ? readClampedScrollSample(element).scrollTop : 0;
    stateRef.current = initialChromeScrollState(scrollTop);
    syncProgress(0);
  }, [cancelTimers, mainRef, scrollElement, syncProgress]);

  // Keep latest refs and sync newly mounted bar elements or special-case flags.
  React.useEffect(() => {
    const wasBottomHidden = bottomHiddenRef.current;
    elementsRef.current = { headerEl, navEl, fabEl, extraBarEl };
    bottomHiddenRef.current = bottomHidden;
    if (bottomHidden && !wasBottomHidden) {
      cancelTimers();
      const element = scrollElement ?? mainRef.current;
      const scrollTop = element ? readClampedScrollSample(element).scrollTop : 0;
      stateRef.current = initialChromeScrollState(scrollTop);
      syncDOM(0);
      return;
    }
    syncDOM(displayProgressRef.current);
  }, [headerEl, navEl, fabEl, extraBarEl, bottomHidden, scrollElement, mainRef, cancelTimers, syncDOM]);

  // Plus menu open freezes progress at 0; closing re-syncs lastScrollTop so scrolling restarts cleanly.
  React.useEffect(() => {
    freezeRef.current = freezeOpen;
    if (!enabled) return;
    const element = scrollElement ?? mainRef.current;
    const scrollTop = element ? readClampedScrollSample(element).scrollTop : 0;
    if (freezeOpen) {
      cancelTimers();
      stateRef.current = initialChromeScrollState(scrollTop);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- freeze progress at 0 while the + menu is open
      syncProgress(0);
    } else {
      stateRef.current = { ...stateRef.current, lastScrollTop: scrollTop };
      syncDOM(displayProgressRef.current);
    }
  }, [enabled, freezeOpen, mainRef, scrollElement, cancelTimers, syncDOM, syncProgress]);

  // Track prefers-reduced-motion dynamically and snap instantly to 0 or 1 when enabled.
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const update = () => {
      reducedMotionRef.current = query.matches;
      if (query.matches && enabled) {
        if (snapFrameRef.current) {
          cancelAnimationFrame(snapFrameRef.current);
          snapFrameRef.current = 0;
        }
        const element = scrollElement ?? mainRef.current;
        const sample = element ? readClampedScrollSample(element) : { scrollTop: 0, maxScroll: 0 };
        const target = chromeSnapTarget(stateRef.current, sample);
        stateRef.current = { ...stateRef.current, progress: target };
        syncProgress(target);
      }
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [enabled, mainRef, scrollElement, syncProgress]);

  // Route changes and viewport eligibility always start with the bars shown (progress 0).
  React.useEffect(() => {
    cancelTimers();
    armedRef.current = false;
    touchingRef.current = false;
    const element = scrollElement ?? mainRef.current;
    const scrollTop = element ? readClampedScrollSample(element).scrollTop : 0;
    stateRef.current = initialChromeScrollState(scrollTop);
    syncDOM(0);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset visibility when route or phone mode changes
    setVisibility((current) =>
      !current.hidden && current.path === pathname ? current : { hidden: false, path: pathname },
    );
  }, [enabled, mainRef, scrollElement, pathname, cancelTimers, syncDOM]);

  React.useEffect(() => {
    const element = scrollElement ?? mainRef.current;
    if (!element || !enabled) return;

    const cancelSnap = () => {
      if (snapFrameRef.current) {
        cancelAnimationFrame(snapFrameRef.current);
        snapFrameRef.current = 0;
      }
    };

    const clearIdleTimer = () => {
      if (idleTimerRef.current) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = 0;
      }
    };

    // Scroll restoration and code-driven scrolling are ignored until the person interacts with the page.
    const arm = () => {
      if (armedRef.current) return;
      armedRef.current = true;
      const { scrollTop } = readClampedScrollSample(element);
      stateRef.current = { ...stateRef.current, lastScrollTop: scrollTop };
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (SCROLL_KEYS.has(event.key)) arm();
    };

    const applyScroll = () => {
      scrollFrameRef.current = 0;
      if (!armedRef.current || freezeRef.current) return;
      const next = nextChromeScrollState(stateRef.current, {
        scrollTop: element.scrollTop,
        maxScroll: element.scrollHeight - element.clientHeight,
      });
      if (next === stateRef.current) return;
      const prevProgress = stateRef.current.progress;
      stateRef.current = next;
      if (reducedMotionRef.current) {
        if (next.progress === 0 || next.progress === 1) {
          syncProgress(next.progress);
        }
        return;
      }
      if (next.progress !== prevProgress) {
        syncProgress(next.progress);
      }
    };

    const startSnap = () => {
      clearIdleTimer();
      if (!armedRef.current || touchingRef.current || freezeRef.current) return;
      if (scrollFrameRef.current) {
        cancelAnimationFrame(scrollFrameRef.current);
        applyScroll();
      }
      const sample = readClampedScrollSample(element);
      const target = chromeSnapTarget(stateRef.current, sample);
      const startProgress = stateRef.current.progress;

      if (reducedMotionRef.current) {
        stateRef.current = { ...stateRef.current, progress: target };
        if (displayProgressRef.current !== target) {
          syncProgress(target);
        }
        return;
      }

      if (startProgress === target) {
        if (displayProgressRef.current !== target) {
          syncProgress(target);
        }
        return;
      }

      cancelSnap();
      const startedAt = performance.now();
      const step = (now: number) => {
        const elapsed = now - startedAt;
        const nextProgress = interpolateChromeSnap(
          startProgress,
          target,
          elapsed,
          CHROME_SNAP_DURATION_MS,
        );
        stateRef.current = { ...stateRef.current, progress: nextProgress };
        syncProgress(nextProgress);
        if (elapsed < CHROME_SNAP_DURATION_MS && nextProgress !== target) {
          snapFrameRef.current = requestAnimationFrame(step);
        } else {
          snapFrameRef.current = 0;
          stateRef.current = { ...stateRef.current, progress: target };
          syncProgress(target);
        }
      };
      snapFrameRef.current = requestAnimationFrame(step);
    };

    const scheduleIdleSnap = () => {
      clearIdleTimer();
      if (!armedRef.current || touchingRef.current || freezeRef.current) return;
      idleTimerRef.current = window.setTimeout(() => {
        idleTimerRef.current = 0;
        startSnap();
      }, CHROME_IDLE_MS);
    };

    const onScroll = () => {
      if (!armedRef.current || freezeRef.current) return;
      cancelSnap();
      scheduleIdleSnap();
      if (scrollFrameRef.current) return;
      scrollFrameRef.current = requestAnimationFrame(applyScroll);
    };

    const onScrollEnd = () => {
      if (!armedRef.current || freezeRef.current) return;
      clearIdleTimer();
      if (!touchingRef.current) startSnap();
    };

    const onElementTouchStart = () => {
      cancelSnap();
      clearIdleTimer();
      arm();
    };

    const onWindowTouchStart = (event: TouchEvent) => {
      touchingRef.current = event.touches.length > 0;
      if (touchingRef.current) {
        cancelSnap();
        clearIdleTimer();
      }
    };

    const onWindowTouchEnd = (event: TouchEvent) => {
      touchingRef.current = event.touches.length > 0;
      if (!touchingRef.current && armedRef.current && !freezeRef.current) {
        scheduleIdleSnap();
      }
    };

    // Focus entering any chrome bar brings it back so keyboard and screen-reader users can use it.
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-chrome-bar], [data-note-toolbar]")) {
        cancelTimers();
        stateRef.current = initialChromeScrollState(readClampedScrollSample(element).scrollTop);
        syncProgress(0);
      }
    };

    const supportsScrollEnd = "onscrollend" in element;
    element.addEventListener("scroll", onScroll, { passive: true });
    if (supportsScrollEnd) {
      element.addEventListener("scrollend", onScrollEnd, { passive: true });
    }
    element.addEventListener("wheel", arm, { passive: true });
    element.addEventListener("touchstart", onElementTouchStart, { passive: true });
    element.addEventListener("pointerdown", arm, { passive: true });
    window.addEventListener("touchstart", onWindowTouchStart, { passive: true });
    window.addEventListener("touchend", onWindowTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onWindowTouchEnd, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);

    return () => {
      cancelTimers();
      element.removeEventListener("scroll", onScroll);
      if (supportsScrollEnd) {
        element.removeEventListener("scrollend", onScrollEnd);
      }
      element.removeEventListener("wheel", arm);
      element.removeEventListener("touchstart", onElementTouchStart);
      element.removeEventListener("pointerdown", arm);
      window.removeEventListener("touchstart", onWindowTouchStart);
      window.removeEventListener("touchend", onWindowTouchEnd);
      window.removeEventListener("touchcancel", onWindowTouchEnd);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [enabled, mainRef, scrollElement, pathname, cancelTimers, syncProgress]);

  // A route change suppresses the previous route's hidden state immediately, before effects run.
  return { hidden: visibility.hidden && visibility.path === pathname, reveal };
}

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === "TEXTAREA") return true;
  if (target.tagName !== "INPUT") return false;
  const type = (target as HTMLInputElement).type.toLowerCase();
  return !["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"].includes(type);
}

/** True while a text field is focused and the visual viewport shows an open keyboard. */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    let editing = false;
    const update = () => {
      const next = editing && isKeyboardHeightDelta(window.innerHeight, viewport.height);
      setOpen((current) => (current === next ? current : next));
    };
    const onFocusIn = (event: FocusEvent) => {
      editing = isTextEntry(event.target);
      update();
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!isTextEntry(event.target)) return;
      if (isTextEntry(event.relatedTarget)) return;
      editing = false;
      update();
    };

    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    viewport.addEventListener("resize", update);
    window.addEventListener("resize", update);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      viewport.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return open;
}
