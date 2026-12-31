"use client";

import * as React from "react";

const ATTR = "data-sb-hover";
const VAR = "--sb-a";
const FADE_IN_MS = 160;
const FADE_OUT_MS = 320;
const SCROLL_HOLD_MS = 900;

function isScrollable(el: Element): boolean {
  const style = getComputedStyle(el);
  const scrollsY =
    /(auto|scroll|overlay)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
  const scrollsX =
    /(auto|scroll|overlay)/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1;
  return scrollsY || scrollsX;
}

interface Fade {
  alpha: number;
  from: number;
  target: 0 | 1;
  start: number;
  raf: number | null;
}

/**
 * Scrollbars are hidden until the pointer is over their scroll area or the
 * area is actively scrolling, then fade out smoothly.
 *
 * Browsers do not apply the element's `:hover` to `::-webkit-scrollbar-thumb`,
 * and Chrome does not run CSS transitions on scrollbar parts. So this marks every
 * scrollable ancestor of the hovered/scrolled element with `data-sb-hover` and
 * animates the `--sb-a` (alpha 0..1) variable itself; globals.css paints the
 * track and thumb with it. Renders nothing.
 */
export function ScrollbarHover() {
  React.useEffect(() => {
    const fades = new Map<Element, Fade>();
    const scrollTimers = new Map<Element, number>();
    let hovered = new Set<Element>();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const paint = (el: Element, fade: Fade) => {
      (el as HTMLElement).style.setProperty(VAR, fade.alpha.toFixed(3));
    };

    const finish = (el: Element, fade: Fade) => {
      fade.raf = null;
      if (fade.target === 0) {
        el.removeAttribute(ATTR);
        (el as HTMLElement).style.removeProperty(VAR);
        fades.delete(el);
      }
    };

    const step = (el: Element, fade: Fade) => (now: number) => {
      const duration = fade.target === 1 ? FADE_IN_MS : FADE_OUT_MS;
      const t = reduced ? 1 : Math.min(1, (now - fade.start) / duration);
      const eased = 1 - Math.pow(1 - t, 3); // ease-out
      fade.alpha = fade.from + (fade.target - fade.from) * eased;
      paint(el, fade);
      if (t < 1) fade.raf = requestAnimationFrame(step(el, fade));
      else finish(el, fade);
    };

    const fadeTo = (el: Element, target: 0 | 1) => {
      let fade = fades.get(el);
      if (!fade) {
        if (target === 0) return;
        fade = { alpha: 0, from: 0, target: 0, start: 0, raf: null };
        fades.set(el, fade);
      }
      if (fade.target === target && (fade.raf !== null || target === 1)) return;
      fade.target = target;
      fade.from = fade.alpha;
      fade.start = performance.now();
      if (target === 1 && !el.hasAttribute(ATTR)) {
        el.setAttribute(ATTR, "");
        paint(el, fade);
      }
      if (fade.raf !== null) cancelAnimationFrame(fade.raf);
      fade.raf = requestAnimationFrame(step(el, fade));
    };

    const update = (target: EventTarget | null) => {
      const next = new Set<Element>();
      let el = target instanceof Element ? target : null;
      while (el) {
        if (isScrollable(el)) next.add(el);
        if (el.classList.contains("sl-codeblock")) {
          const pre = el.querySelector(":scope > pre");
          if (pre && isScrollable(pre)) next.add(pre);
        }
        el = el.parentElement;
      }
      const root = document.documentElement;
      if (target && root.scrollHeight > root.clientHeight + 1) next.add(root);
      hovered.forEach((item) => {
        if (!next.has(item) && !scrollTimers.has(item)) fadeTo(item, 0);
      });
      next.forEach((item) => fadeTo(item, 1));
      hovered = next;
    };

    const onOver = (event: PointerEvent) => {
      // A tap fires pointerover on touch devices; only scrolling should reveal the bar there.
      if (event.pointerType === "touch") return;
      update(event.target);
    };
    const onLeaveWindow = () => update(null);
    const onScroll = (event: Event) => {
      const raw = event.target;
      const el =
        raw === document ? document.documentElement : raw instanceof Element ? raw : null;
      if (!el || !isScrollable(el)) return;
      fadeTo(el, 1);
      const prevTimer = scrollTimers.get(el);
      if (prevTimer !== undefined) window.clearTimeout(prevTimer);
      const timer = window.setTimeout(() => {
        scrollTimers.delete(el);
        if (!hovered.has(el)) fadeTo(el, 0);
      }, SCROLL_HOLD_MS);
      scrollTimers.set(el, timer);
    };

    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.documentElement.addEventListener("mouseleave", onLeaveWindow);
    window.addEventListener("blur", onLeaveWindow);
    return () => {
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("scroll", onScroll, true);
      document.documentElement.removeEventListener("mouseleave", onLeaveWindow);
      window.removeEventListener("blur", onLeaveWindow);
      scrollTimers.forEach((timer) => window.clearTimeout(timer));
      scrollTimers.clear();
      fades.forEach((fade, item) => {
        if (fade.raf !== null) cancelAnimationFrame(fade.raf);
        item.removeAttribute(ATTR);
        (item as HTMLElement).style.removeProperty(VAR);
      });
      fades.clear();
    };
  }, []);

  return null;
}
