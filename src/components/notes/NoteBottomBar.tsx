"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  CornerDownRight,
  FilePlus2,
  LayoutTemplate,
  Menu,
  NotebookPen,
  Plus,
  Replace,
  type LucideIcon,
} from "lucide-react";
import { computeNewMenuCenterX } from "@/lib/notes/noteBottomBarLayout";
import { cn } from "@/lib/utils";

const NEW_MENU_ID = "note-new-menu";
const CLOSE_ANIMATION_MS = 180;

export interface NoteBottomBarProps {
  navRef: React.RefCallback<HTMLElement>;
  hidden?: boolean;
  resetKey?: string | null;
  menuAttention?: boolean;
  newPageDisabled?: boolean;
  newPageDisabledReason?: string | null;
  newSubpageDisabled?: boolean;
  newSubpageDisabledReason?: string | null;
  onMenu: () => void;
  onNotes: () => void;
  onNewPage: () => void;
  onNewSubpage: () => void;
  onFromTemplate: () => void;
  onReplace?: () => void;
  onRead: () => void;
}

interface NewMenuOption {
  key: string;
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  reason?: string | null;
  onSelect: () => void;
}

/**
 * Phone bottom action bar for an open note.
 * Kept mounted across keyboard, reading, and focus hides so it slides out
 * with CSS `translate` (independent of scroll-hide `transform`) and `inert`.
 */
export function NoteBottomBar({
  navRef,
  hidden = false,
  resetKey = null,
  menuAttention = false,
  newPageDisabled = false,
  newPageDisabledReason = null,
  newSubpageDisabled = false,
  newSubpageDisabledReason = null,
  onMenu,
  onNotes,
  onNewPage,
  onNewSubpage,
  onFromTemplate,
  onReplace,
  onRead,
}: NoteBottomBarProps) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [rendered, setRendered] = React.useState(false);
  const [menuCenterX, setMenuCenterX] = React.useState<number | null>(null);

  const newButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const restoreFocusRef = React.useRef(false);
  const wasOpenRef = React.useRef(false);
  const openFocusIndexRef = React.useRef<"first" | "last">("first");

  const hasReplace = Boolean(onReplace);
  const mounted = menuOpen || rendered;
  const state = menuOpen ? "open" : "closing";

  const updateMenuPosition = React.useCallback(() => {
    const button = newButtonRef.current;
    const menu = menuRef.current;
    if (!button || !menu || typeof window === "undefined") return;
    const rect = button.getBoundingClientRect();
    setMenuCenterX(
      computeNewMenuCenterX({
        buttonLeft: rect.left,
        buttonWidth: rect.width,
        menuWidth: menu.offsetWidth,
        viewportWidth: window.innerWidth,
      }),
    );
  }, []);

  React.useLayoutEffect(() => {
    if (!mounted) return;
    updateMenuPosition();
    window.addEventListener("resize", updateMenuPosition, { passive: true });
    return () => window.removeEventListener("resize", updateMenuPosition);
  }, [mounted, hasReplace, updateMenuPosition]);

  const openNewMenu = React.useCallback(
    (focusTarget: "first" | "last" = "first") => {
      if (hidden) return;
      openFocusIndexRef.current = focusTarget;
      restoreFocusRef.current = false;
      setRendered(true);
      setMenuOpen(true);
    },
    [hidden],
  );

  const closeNewMenu = React.useCallback((restoreFocus: boolean) => {
    restoreFocusRef.current = restoreFocus;
    setMenuOpen(false);
  }, []);

  // Unmount after the closing animation completes; rapid reopen cancels the timer.
  React.useEffect(() => {
    if (menuOpen) {
      if (!rendered) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- keep mounted while opening
        setRendered(true);
      }
      return;
    }
    if (!rendered) return;
    const timer = window.setTimeout(() => setRendered(false), CLOSE_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [menuOpen, rendered]);

  // Close immediately when the bar hides or the route changes.
  React.useEffect(() => {
    if (hidden && menuOpen) {
      restoreFocusRef.current = false;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hide bar closes menu cleanly
      setMenuOpen(false);
    }
  }, [hidden, menuOpen]);

  React.useEffect(() => {
    restoreFocusRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- route or page change resets menu state
    setMenuOpen(false);
    setRendered(false);
  }, [pathname, resetKey]);

  // Move focus into the menu on open, and restore to New when dismissed without an action.
  React.useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = menuOpen;

    if (menuOpen && mounted) {
      const items = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
      );
      const enabled = items.filter((item) => item.getAttribute("aria-disabled") !== "true");
      const list = enabled.length > 0 ? enabled : items;
      const target = openFocusIndexRef.current === "last" ? list[list.length - 1] : list[0];
      target?.focus({ preventScroll: true });
      return;
    }

    if (wasOpen && !menuOpen && restoreFocusRef.current && !hidden) {
      restoreFocusRef.current = false;
      newButtonRef.current?.focus({ preventScroll: true });
    }
  }, [menuOpen, mounted, hidden]);

  // Global Escape handler while open.
  React.useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      closeNewMenu(true);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [menuOpen, closeNewMenu]);

  const options: NewMenuOption[] = [
    {
      key: "new-page",
      label: "New page",
      icon: FilePlus2,
      disabled: newPageDisabled,
      reason: newPageDisabledReason,
      onSelect: onNewPage,
    },
    {
      key: "new-subpage",
      label: "New subpage",
      icon: CornerDownRight,
      disabled: newSubpageDisabled,
      reason: newSubpageDisabledReason,
      onSelect: onNewSubpage,
    },
    {
      key: "from-template",
      label: "From template",
      icon: LayoutTemplate,
      onSelect: onFromTemplate,
    },
  ];

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const active = document.activeElement as HTMLButtonElement | null;
      const currentIndex = items.indexOf(active as HTMLButtonElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const nextIndex =
        currentIndex < 0
          ? step > 0
            ? 0
            : items.length - 1
          : (currentIndex + step + items.length) % items.length;
      items[nextIndex]?.focus({ preventScroll: true });
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus({ preventScroll: true });
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus({ preventScroll: true });
      return;
    }

    if (event.key === "Tab") {
      closeNewMenu(false);
    }
  };

  const count = options.length;

  return (
    <>
      {mounted && (
        <>
          <div
            aria-hidden="true"
            data-state={state}
            onClick={() => {
              if (menuOpen) closeNewMenu(true);
            }}
            className={cn(
              "sl-fab-dim fixed inset-0 z-[35] bg-black/[0.12] dark:bg-black/25 md:hidden print:hidden",
              state === "closing" && "pointer-events-none",
            )}
          />
          <div
            id={NEW_MENU_ID}
            ref={menuRef}
            role="menu"
            aria-label="New note options"
            data-state={state}
            onKeyDown={handleMenuKeyDown}
            style={menuCenterX !== null ? { left: `${menuCenterX}px` } : undefined}
            className={cn(
              "sl-fab-menu fixed bottom-[calc(4.9rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-stretch gap-2 md:hidden print:hidden",
              state === "closing" && "pointer-events-none",
            )}
          >
            {options.map((option, index) => {
              const Icon = option.icon;
              const distanceFromButton = count - 1 - index;
              const style = {
                "--open-delay": `${distanceFromButton * 40}ms`,
                "--close-delay": `${index * 40}ms`,
              } as React.CSSProperties;
              return (
                <button
                  key={option.key}
                  type="button"
                  role="menuitem"
                  aria-disabled={option.disabled ? "true" : undefined}
                  onClick={() => {
                    if (option.disabled) return;
                    closeNewMenu(false);
                    option.onSelect();
                  }}
                  style={style}
                  className={cn(
                    "sl-fab-option flex min-h-12 items-center gap-3 rounded-full border border-border/70 bg-card py-1.5 pl-2 pr-4 text-left text-sm font-semibold text-card-foreground shadow-[0_8px_18px_-6px_hsl(160_30%_20%/0.18)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                    option.disabled
                      ? "cursor-not-allowed opacity-60"
                      : "cursor-pointer hover:bg-secondary/60 active:bg-secondary",
                  )}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block whitespace-nowrap">{option.label}</span>
                    {option.disabled && option.reason && (
                      <span className="block whitespace-nowrap text-[11px] font-normal text-muted-foreground">
                        {option.reason}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}

      <nav
        ref={navRef}
        aria-label="Note"
        data-chrome-bar="note-nav"
        data-chrome-hidden={hidden ? "true" : undefined}
        inert={hidden || undefined}
        aria-hidden={hidden || undefined}
        className={cn(
          "sl-note-nav fixed inset-x-0 bottom-0 z-30 grid h-[calc(4.25rem+env(safe-area-inset-bottom))] border-t border-border bg-card px-4 pb-[env(safe-area-inset-bottom)] md:hidden print:hidden",
          hasReplace ? "grid-cols-5" : "grid-cols-4",
          hidden && "pointer-events-none",
        )}
      >
        <button
          type="button"
          onClick={onNotes}
          aria-label="Notes"
          className="sl-note-nav-btn relative flex h-16 min-w-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className="relative flex h-[26px] w-11 items-center justify-center">
            <span
              aria-hidden="true"
              className="sl-note-nav-pill pointer-events-none absolute inset-0 rounded-full bg-primary/14"
            />
            <span className="sl-note-nav-icon relative flex items-center justify-center">
              <NotebookPen className="h-5 w-5" aria-hidden="true" />
            </span>
          </span>
          <span>Notes</span>
        </button>

        {onReplace && (
          <button
            type="button"
            onClick={onReplace}
            aria-label="Replace"
            className="sl-note-nav-btn relative flex h-16 min-w-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span className="relative flex h-[26px] w-11 items-center justify-center">
              <span
                aria-hidden="true"
                className="sl-note-nav-pill pointer-events-none absolute inset-0 rounded-full bg-primary/14"
              />
              <span className="sl-note-nav-icon relative flex items-center justify-center">
                <Replace className="h-5 w-5" aria-hidden="true" />
              </span>
            </span>
            <span>Replace</span>
          </button>
        )}

        <button
          ref={newButtonRef}
          type="button"
          aria-label="New"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? NEW_MENU_ID : undefined}
          onClick={() => {
            if (menuOpen) closeNewMenu(true);
            else openNewMenu("first");
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              openNewMenu("first");
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              openNewMenu("last");
            }
          }}
          className="sl-note-nav-btn relative flex h-16 min-w-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className="relative flex h-[26px] w-12 items-center justify-center">
            <span
              aria-hidden="true"
              className="sl-note-nav-pill pointer-events-none absolute -top-2.5 h-10 w-12 rounded-full bg-primary/20"
            />
            <span className="sl-note-nav-icon relative -mt-3 flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_6px_14px_-4px_hsl(var(--primary)/0.45)] ring-2 ring-card">
              <Plus
                className={cn(
                  "h-5 w-5 transition-transform duration-200 ease-out motion-reduce:transition-none",
                  menuOpen ? "rotate-45" : "rotate-0",
                )}
                strokeWidth={2.4}
                aria-hidden="true"
              />
            </span>
          </span>
          <span className="font-medium text-foreground">New</span>
        </button>

        <button
          type="button"
          onClick={onRead}
          aria-label="Read"
          className="sl-note-nav-btn relative flex h-16 min-w-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className="relative flex h-[26px] w-11 items-center justify-center">
            <span
              aria-hidden="true"
              className="sl-note-nav-pill pointer-events-none absolute inset-0 rounded-full bg-primary/14"
            />
            <span className="sl-note-nav-icon relative flex items-center justify-center">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </span>
          </span>
          <span>Read</span>
        </button>

        <button
          type="button"
          onClick={onMenu}
          aria-label={menuAttention ? "Menu, new notifications" : "Menu"}
          className="sl-note-nav-btn relative flex h-16 w-10 min-[360px]:w-11 min-[390px]:w-12 justify-self-end cursor-pointer flex-col items-center justify-center gap-1 rounded-lg text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className="relative flex h-[26px] w-full max-w-11 items-center justify-center">
            <span
              aria-hidden="true"
              className="sl-note-nav-pill pointer-events-none absolute inset-0 rounded-full bg-primary/14"
            />
            <span className="sl-note-nav-icon relative flex items-center justify-center">
              <Menu className="h-[26px] w-[26px] shrink-0" strokeWidth={1.8} aria-hidden="true" />
              {menuAttention && (
                <span
                  aria-hidden="true"
                  className="absolute -right-px -top-px h-2 w-2 rounded-full bg-accent"
                />
              )}
            </span>
          </span>
          <span>Menu</span>
        </button>
      </nav>
    </>
  );
}
