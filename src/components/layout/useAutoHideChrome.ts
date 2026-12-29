"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import {
  initialChromeScrollState,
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

/**
 * Scroll-driven chrome visibility for phones. The reducer is pure; this hook owns
 * the scroll listener, the user-input gate and route resets.
 */
export function useAutoHideChrome(
  mainRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
): { hidden: boolean; reveal: () => void } {
  const pathname = usePathname();
  const [visibility, setVisibility] = React.useState({ hidden: false, path: pathname });
  const stateRef = React.useRef<ChromeScrollState>(initialChromeScrollState());
  const armedRef = React.useRef(false);

  const reveal = React.useCallback(() => {
    const element = mainRef.current;
    stateRef.current = initialChromeScrollState(element?.scrollTop ?? 0);
    setVisibility((current) => (current.hidden ? { hidden: false, path: pathname } : current));
  }, [mainRef, pathname]);

  // Route changes and viewport eligibility always start with the bars shown.
  React.useEffect(() => {
    stateRef.current = initialChromeScrollState(mainRef.current?.scrollTop ?? 0);
    armedRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show the bars again on route/enable changes
    setVisibility((current) =>
      !current.hidden && current.path === pathname ? current : { hidden: false, path: pathname },
    );
  }, [enabled, mainRef, pathname]);

  React.useEffect(() => {
    const element = mainRef.current;
    if (!element || !enabled) return;

    let frame = 0;

    // Scroll restoration and code-driven scrolling are ignored until the person uses the page.
    const arm = () => {
      if (armedRef.current) return;
      armedRef.current = true;
      stateRef.current = {
        ...stateRef.current,
        lastScrollTop: element.scrollTop,
        direction: 0,
        distance: 0,
      };
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (SCROLL_KEYS.has(event.key)) arm();
    };

    const applyScroll = () => {
      frame = 0;
      if (!armedRef.current) return;
      const next = nextChromeScrollState(stateRef.current, {
        scrollTop: element.scrollTop,
        maxScroll: element.scrollHeight - element.clientHeight,
      });
      if (next === stateRef.current) return;
      const changed = next.visible !== stateRef.current.visible;
      stateRef.current = next;
      if (changed) {
        setVisibility({ hidden: !next.visible, path: pathname });
      }
    };

    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(applyScroll);
    };

    // Focus entering either bar brings it back so keyboard and screen-reader users can use it.
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-chrome-bar]")) {
        stateRef.current = initialChromeScrollState(element.scrollTop);
        setVisibility((current) => (current.hidden ? { hidden: false, path: pathname } : current));
      }
    };

    element.addEventListener("scroll", onScroll, { passive: true });
    element.addEventListener("wheel", arm, { passive: true });
    element.addEventListener("touchstart", arm, { passive: true });
    element.addEventListener("pointerdown", arm, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);

    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("wheel", arm);
      element.removeEventListener("touchstart", arm);
      element.removeEventListener("pointerdown", arm);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [enabled, mainRef, pathname]);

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
