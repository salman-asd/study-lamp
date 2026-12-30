"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bookmark,
  BookOpenText,
  House,
  Library,
  ListVideo,
  Menu,
  NotebookPen,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { bottomNavItems, isNavActive } from "@/lib/navigation/navConfig";
import {
  hideBottomNavImmediately,
  setBottomNavElement,
  useBottomNavState,
} from "@/lib/navigation/bottomNavStore";
import {
  getIndicatorDirection,
  isPlainLeftClick,
  resolveVisualIndex,
  shouldAnimateIndicator,
  type IndicatorDirection,
} from "@/lib/navigation/bottomNavIndicator";
import { cn } from "@/lib/utils";

const BAR_ICONS: Record<string, LucideIcon> = {
  "/dashboard": House,
  "/playlists": ListVideo,
  "/library": Library,
  "/study-materials": BookOpenText,
  "/notes": NotebookPen,
  "/bookmarks": Bookmark,
};

const PENDING_TIMEOUT_MS = 8000;

/**
 * Persistent phone navigation pill mounted once in RootLayout so route changes
 * keep the same `<nav>` DOM node and smoothly slide the active pill on tap.
 */
export function PersistentBottomNav() {
  const pathname = usePathname();
  const { user, loading } = useAuth();
  const state = useBottomNavState();

  const isPublicRoute =
    pathname === "/" ||
    pathname === "/login" ||
    pathname === "/offline" ||
    (pathname.startsWith("/share/") && !user);
  const signedOut = !loading && !user;
  const shouldRender = state.visible && !signedOut && !isPublicRoute;

  const [pendingHref, setPendingHref] = React.useState<string | null>(null);
  const [prevPathname, setPrevPathname] = React.useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    if (pendingHref !== null) setPendingHref(null);
  }

  const navRef = React.useRef<HTMLElement | null>(null);
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const indicatorRef = React.useRef<HTMLSpanElement | null>(null);
  const linkRefs = React.useRef<Array<HTMLAnchorElement | null>>([]);
  const iconPopRefs = React.useRef<Array<HTMLSpanElement | null>>([]);
  const prevVisualIndexRef = React.useRef<number>(-1);
  const visualIndexRef = React.useRef<number>(-1);

  const setNavNode = React.useCallback((node: HTMLElement | null) => {
    navRef.current = node;
    setBottomNavElement(node);
  }, []);

  React.useLayoutEffect(() => {
    if (signedOut || isPublicRoute) {
      hideBottomNavImmediately();
    }
  }, [signedOut, isPublicRoute]);

  React.useEffect(() => {
    if (!pendingHref) return;
    const timer = window.setTimeout(() => setPendingHref(null), PENDING_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [pendingHref]);

  const visualIndex = React.useMemo(
    () =>
      resolveVisualIndex({
        pathname,
        pendingHref,
        items: bottomNavItems,
      }),
    [pathname, pendingHref],
  );

  const applyIndicator = React.useCallback(
    (index: number, animate: boolean, direction: IndicatorDirection) => {
      const track = trackRef.current;
      const indicator = indicatorRef.current;
      if (!track || !indicator) return;

      if (index < 0) {
        indicator.dataset.animate = "false";
        indicator.dataset.direction = "none";
        indicator.style.opacity = "0";
        return;
      }

      const link = linkRefs.current[index];
      if (!link) return;

      const trackRect = track.getBoundingClientRect();
      const linkRect = link.getBoundingClientRect();
      if (trackRect.width <= 0 || linkRect.width <= 0) return;

      const left = linkRect.left - trackRect.left;
      const right = linkRect.right - trackRect.left;

      track.dataset.indicatorReady = "true";
      indicator.dataset.animate = animate ? "true" : "false";
      indicator.dataset.direction = direction;
      indicator.style.setProperty("--sl-ind-l", `${left}px`);
      indicator.style.setProperty("--sl-ind-r", `${right}px`);
      indicator.style.opacity = "1";
    },
    [],
  );

  const scrollTargetIntoView = React.useCallback((index: number, reducedMotion: boolean) => {
    if (index < 0) return;
    const nav = navRef.current;
    const link = linkRefs.current[index];
    if (!nav || !link) return;
    const edge = 6;
    const navRect = nav.getBoundingClientRect();
    const linkRect = link.getBoundingClientRect();
    let delta = 0;
    if (linkRect.left < navRect.left + edge) {
      delta = -(navRect.left + edge - linkRect.left);
    } else if (linkRect.right > navRect.right - edge) {
      delta = linkRect.right - (navRect.right - edge);
    }
    if (delta !== 0) {
      if (typeof nav.scrollBy === "function") {
        nav.scrollBy({ left: delta, behavior: reducedMotion ? "auto" : "smooth" });
      } else {
        nav.scrollLeft += delta;
      }
    }
  }, []);

  React.useLayoutEffect(() => {
    visualIndexRef.current = visualIndex;
    if (!shouldRender) {
      prevVisualIndexRef.current = -1;
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const prevIndex = prevVisualIndexRef.current;
    const animate = shouldAnimateIndicator({
      prevIndex,
      nextIndex: visualIndex,
      reducedMotion,
    });
    const direction = animate ? getIndicatorDirection(prevIndex, visualIndex) : "none";

    applyIndicator(visualIndex, animate, direction);

    if (animate && visualIndex >= 0) {
      for (const el of iconPopRefs.current) {
        el?.classList.remove("sl-nav-icon-pop");
      }
      const targetPop = iconPopRefs.current[visualIndex];
      if (targetPop) {
        void targetPop.getBoundingClientRect();
        targetPop.classList.add("sl-nav-icon-pop");
      }
    }

    scrollTargetIntoView(visualIndex, reducedMotion);
    prevVisualIndexRef.current = visualIndex;
  }, [shouldRender, visualIndex, applyIndicator, scrollTargetIntoView]);

  React.useEffect(() => {
    if (!shouldRender) return;
    const remeasure = () => {
      applyIndicator(visualIndexRef.current, false, "none");
      scrollTargetIntoView(visualIndexRef.current, true);
    };
    const track = trackRef.current;
    const observer =
      typeof ResizeObserver === "undefined" || !track
        ? null
        : new ResizeObserver(remeasure);
    if (observer && track) {
      observer.observe(track);
      for (const link of linkRefs.current) {
        if (link) observer.observe(link);
      }
    }
    window.addEventListener("resize", remeasure, { passive: true });
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) remeasure();
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      window.removeEventListener("resize", remeasure);
    };
  }, [shouldRender, applyIndicator, scrollTargetIntoView]);

  if (!shouldRender) {
    return null;
  }

  return (
    <nav
      ref={setNavNode}
      aria-label="Primary"
      data-chrome-bar="nav"
      className="fixed inset-x-[10px] bottom-[calc(10px+env(safe-area-inset-bottom))] z-30 h-16 overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-[28px] bg-card p-1.5 shadow-[0_10px_26px_-6px_hsl(160_32%_22%/0.22),0_2px_6px_hsl(160_32%_22%/0.08)] ring-1 ring-inset ring-black/[0.04] [scrollbar-width:none] dark:shadow-[0_12px_30px_-6px_hsl(150_40%_2%/0.65),0_2px_8px_hsl(150_40%_2%/0.4)] dark:ring-white/10 md:hidden print:hidden [&::-webkit-scrollbar]:hidden"
    >
      <div
        ref={trackRef}
        className="group/nav relative flex h-full w-max min-w-full items-center"
      >
        <span
          ref={indicatorRef}
          aria-hidden="true"
          data-animate="false"
          data-direction="none"
          className="sl-nav-indicator z-0 opacity-0"
        />
        <ul className="relative z-10 m-0 flex h-full w-full list-none items-center justify-between gap-0 p-0">
          {bottomNavItems.map((item, index) => {
            const realActive = isNavActive(pathname, item.href, item.aliases);
            const visualActive = visualIndex === index;
            const Icon = BAR_ICONS[item.href] ?? item.icon;
            const label = item.shortLabel ?? item.label;
            return (
              <li key={item.href} className="flex shrink-0 items-center justify-center">
                <Link
                  ref={(el) => {
                    linkRefs.current[index] = el;
                  }}
                  href={item.href}
                  onClick={(event) => {
                    if (!isPlainLeftClick(event)) return;
                    if (visualIndex === index) return;
                    setPendingHref(item.href);
                  }}
                  data-tour={item.href === "/playlists" ? "bottom-playlists" : item.tour}
                  aria-label={label}
                  aria-current={realActive ? "page" : undefined}
                  className={cn(
                    "group flex h-12 min-w-10 items-center justify-center rounded-full px-1.5 transition-colors duration-[220ms] ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none min-[360px]:min-w-11 min-[390px]:min-w-12",
                    visualActive
                      ? "bg-primary/14 text-primary group-data-[indicator-ready=true]/nav:bg-transparent"
                      : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
                  )}
                >
                  <span className="inline-flex transition-transform duration-150 ease-out group-active:scale-90 motion-reduce:transition-none">
                    <span
                      ref={(el) => {
                        iconPopRefs.current[index] = el;
                      }}
                      onAnimationEnd={(event) => {
                        event.currentTarget.classList.remove("sl-nav-icon-pop");
                      }}
                      className="inline-flex"
                    >
                      <Icon
                        className="h-[26px] w-[26px] shrink-0"
                        strokeWidth={visualActive ? 2.4 : 1.8}
                        aria-hidden="true"
                      />
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
          <li className="flex shrink-0 items-center justify-center">
            <button
              type="button"
              onClick={state.openMenu}
              aria-label={state.menuAttention ? "Open menu, new notifications" : "Open menu"}
              data-tour="bottom-menu"
              className="group relative flex h-12 min-w-10 cursor-pointer items-center justify-center rounded-full px-1.5 text-muted-foreground transition-colors duration-[220ms] ease-out hover:bg-secondary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none min-[360px]:min-w-11 min-[390px]:min-w-12"
            >
              <span className="inline-flex transition-transform duration-150 ease-out group-active:scale-90 motion-reduce:transition-none">
                <Menu className="h-[26px] w-[26px] shrink-0" strokeWidth={1.8} aria-hidden="true" />
              </span>
              {state.menuAttention && (
                <span aria-hidden="true" className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-accent" />
              )}
            </button>
          </li>
        </ul>
      </div>
    </nav>
  );
}
