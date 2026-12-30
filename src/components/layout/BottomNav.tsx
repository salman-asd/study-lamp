"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { bottomNavItems, isNavActive } from "@/lib/navigation/navConfig";
import { cn } from "@/lib/utils";
import {
  Bookmark,
  BookOpenText,
  House,
  Library,
  ListVideo,
  Menu,
  NotebookPen,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { useAppChrome } from "./AppChromeContext";
import { useCreateSheet } from "./CreateSheet";

const BAR_ICONS: Record<string, LucideIcon> = {
  "/dashboard": House,
  "/playlists": ListVideo,
  "/library": Library,
  "/study-materials": BookOpenText,
  "/notes": NotebookPen,
  "/bookmarks": Bookmark,
};

/**
 * Phone bottom bar: six destinations plus a sidebar menu button in a floating pill,
 * alongside the floating + button. Hidden from 768px up and in print. It adds no
 * safe-area padding: body already pads for the home indicator.
 */
export function BottomNav({
  hidden = false,
  navRef: externalNavRef,
  fabRef: externalFabRef,
}: {
  hidden?: boolean;
  navRef?: React.RefCallback<HTMLElement>;
  fabRef?: React.RefCallback<HTMLButtonElement>;
}) {
  const pathname = usePathname();
  const { openMenu, menuAttention } = useAppChrome();
  const { open, close, openState } = useCreateSheet();
  const navRef = React.useRef<HTMLElement>(null);
  const setNavNode = React.useCallback(
    (node: HTMLElement | null) => {
      navRef.current = node;
      externalNavRef?.(node);
    },
    [externalNavRef],
  );
  const openRef = React.useRef(openState);
  React.useEffect(() => {
    openRef.current = openState;
  }, [openState]);

  // At narrow widths six tabs can overflow the pill; keep the active destination in view.
  React.useEffect(() => {
    const keepActiveInView = () => {
      const nav = navRef.current;
      const active = nav?.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!nav || !active) return;
      const edge = 6;
      const navRect = nav.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      if (activeRect.left < navRect.left + edge) {
        nav.scrollLeft -= navRect.left + edge - activeRect.left;
      } else if (activeRect.right > navRect.right - edge) {
        nav.scrollLeft += activeRect.right - (navRect.right - edge);
      }
    };
    keepActiveInView();
    window.addEventListener("resize", keepActiveInView);
    return () => window.removeEventListener("resize", keepActiveInView);
  }, [pathname]);

  React.useEffect(() => {
    if (hidden && openState) close();
  }, [hidden, openState, close]);

  React.useEffect(() => {
    return () => {
      if (openRef.current) close();
    };
  }, [close]);

  return (
    <>
      <nav
        ref={setNavNode}
        aria-label="Primary"
        data-chrome-bar="nav"
        className="absolute inset-x-[10px] bottom-[10px] z-30 h-16 overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-[28px] bg-card p-1.5 shadow-[0_10px_26px_-6px_hsl(160_32%_22%/0.22),0_2px_6px_hsl(160_32%_22%/0.08)] ring-1 ring-inset ring-black/[0.04] [scrollbar-width:none] dark:shadow-[0_12px_30px_-6px_hsl(150_40%_2%/0.65),0_2px_8px_hsl(150_40%_2%/0.4)] dark:ring-white/10 md:hidden print:hidden [&::-webkit-scrollbar]:hidden"
      >
        <ul className="m-0 flex h-full w-max min-w-full list-none items-center justify-between gap-0 p-0">
          {bottomNavItems.map((item) => {
            const active = isNavActive(pathname, item.href, item.aliases);
            const Icon = BAR_ICONS[item.href] ?? item.icon;
            const label = item.shortLabel ?? item.label;
            return (
              <li key={item.href} className="flex shrink-0 items-center justify-center">
                <Link
                  href={item.href}
                  data-tour={item.href === "/playlists" ? "bottom-playlists" : item.tour}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-12 min-w-10 items-center justify-center rounded-full px-1.5 transition-[background-color,color] duration-[220ms] ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none min-[360px]:min-w-11",
                    active
                      ? "bg-primary/12 text-primary"
                      : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
                  )}
                >
                  <Icon
                    className="h-[26px] w-[26px] shrink-0"
                    strokeWidth={active ? 2.4 : 1.8}
                    aria-hidden="true"
                  />
                </Link>
              </li>
            );
          })}
          <li className="flex shrink-0 items-center justify-center">
            <button
              type="button"
              onClick={openMenu}
              aria-label={menuAttention ? "Open menu, new notifications" : "Open menu"}
              data-tour="bottom-menu"
              className="relative flex h-12 min-w-10 cursor-pointer items-center justify-center rounded-full px-1.5 text-muted-foreground transition-[background-color,color] duration-[220ms] ease-out hover:bg-secondary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none min-[360px]:min-w-11"
            >
              <Menu className="h-[26px] w-[26px] shrink-0" strokeWidth={1.8} aria-hidden="true" />
              {menuAttention && (
                <span aria-hidden="true" className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-accent" />
              )}
            </button>
          </li>
        </ul>
      </nav>

      <button
        ref={externalFabRef}
        type="button"
        onClick={() => {
          if (openState) close();
          else open();
        }}
        aria-label="Create"
        aria-haspopup="menu"
        aria-expanded={openState}
        aria-controls="create-menu"
        data-tour="bottom-create"
        data-chrome-bar="fab"
        data-chrome-hidden={hidden ? "true" : undefined}
        className="group absolute bottom-[86px] right-[14px] z-[45] flex h-12 w-12 items-center justify-center rounded-[16px] focus-visible:outline-none md:hidden print:hidden"
      >
        <span
          aria-hidden="true"
          className="absolute inset-0 rotate-45 rounded-[16px] bg-fab shadow-[0_8px_18px_hsl(var(--fab)/0.35)] transition-transform duration-150 ease-out group-active:scale-95 group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background motion-reduce:transition-none"
        />
        {openState && (
          <span
            aria-hidden="true"
            className="sl-fab-ripple pointer-events-none absolute inset-0 rounded-full border-2 border-fab/70 bg-fab/20"
          />
        )}
        <Plus
          aria-hidden="true"
          strokeWidth={2.4}
          className={cn(
            "relative z-10 h-[26px] w-[26px] text-fab-foreground transition-transform motion-reduce:transition-none",
            openState
              ? "rotate-[135deg] duration-[320ms] ease-[cubic-bezier(0.34,1.56,0.64,1)]"
              : "rotate-0 duration-200 ease-out",
          )}
        />
      </button>
    </>
  );
}
