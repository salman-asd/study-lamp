"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { rememberScroll, takeRestoreTarget, markHistoryNavigation } from "@/lib/scrollMemory";

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => markHistoryNavigation(window.location.pathname, Date.now()));
}

/** How long to wait for a list to load enough to reach the old position. */
const GIVE_UP_MS = 3000;

/**
 * <main> is the scroller (not the window), so the browser cannot restore the position on Back.
 * This remembers it per path and puts it back after Back/Forward only.
 */
export function useScrollRestoration<T extends HTMLElement>() {
  const ref = React.useRef<T>(null);
  const pathname = usePathname();

  React.useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const target = takeRestoreTarget(pathname, Date.now());
    let frame = 0;
    let restoring = target !== null;
    const stop = () => {
      restoring = false;
      cancelAnimationFrame(frame);
    };

    if (target !== null) {
      const startedAt = Date.now();
      const attempt = () => {
        element.scrollTop = target;
        const reached = Math.abs(element.scrollTop - target) < 2;
        if (reached || Date.now() - startedAt > GIVE_UP_MS) restoring = false;
        else frame = requestAnimationFrame(attempt);
      };
      attempt();
    }

    // While restoring, the short loading page must not overwrite the saved position.
    const onScroll = () => {
      if (!restoring) rememberScroll(pathname, element.scrollTop);
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    // The person's own scrolling wins over restoring.
    element.addEventListener("wheel", stop, { passive: true });
    element.addEventListener("touchstart", stop, { passive: true });
    element.addEventListener("pointerdown", stop, { passive: true });
    window.addEventListener("keydown", stop);

    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("wheel", stop);
      element.removeEventListener("touchstart", stop);
      element.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
    };
  }, [pathname]);

  return ref;
}
