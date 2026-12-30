"use client";

import * as React from "react";
import { Sidebar } from "./Sidebar";
// The top header was replaced by the sidebar footer (SidebarFooter). Kept for reference:
// import { Header } from "./Header";
import { QuickActions } from "./QuickActions";
import { useScrollRestoration } from "./useScrollRestoration";
import { RouteProgressBar } from "./RouteProgressBar";
import { AppChromeProvider, useAppChrome } from "./AppChromeContext";
import { BottomFab } from "./BottomNav";
import {
  publishBottomNavState,
  unpublishBottomNavState,
  useBottomNavState,
} from "@/lib/navigation/bottomNavStore";
import { useAutoHideChrome, useKeyboardOpen } from "./useAutoHideChrome";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { VerifyEmailBanner } from "@/components/auth/VerifyEmailBanner";
import { CreateSheetProvider, useCreateSheet } from "./CreateSheet";

const SIDEBAR_COLLAPSED_KEY = "sl:sidebar-collapsed";
const SIDEBAR_COLLAPSED_EVENT = "sl:sidebar-collapsed-change";
const TABLET_SIDEBAR_QUERY = "(min-width: 768px) and (max-width: 1023.98px)";

// A saved choice wins. With none, tablet portrait starts as the icon rail; desktop is expanded.
// The server snapshot is "expanded", so hydration matches before the viewport rule applies.
function readCollapsed(): boolean {
  try {
    const saved = window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
    if (saved === "1") return true;
    if (saved === "0") return false;
  } catch {
    // storage can be blocked: fall back to the viewport default
  }
  return window.matchMedia(TABLET_SIDEBAR_QUERY).matches;
}

function subscribeCollapsed(onChange: () => void): () => void {
  const tablet = window.matchMedia(TABLET_SIDEBAR_QUERY);
  window.addEventListener(SIDEBAR_COLLAPSED_EVENT, onChange);
  window.addEventListener("storage", onChange); // other tabs
  tablet.addEventListener("change", onChange);
  return () => {
    window.removeEventListener(SIDEBAR_COLLAPSED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
    tablet.removeEventListener("change", onChange);
  };
}

export function AppShell({
  children, focusMode = false, flush = false,
}: {
  children: React.ReactNode;
  /** Hides the sidebar (document reader focus mode). */
  focusMode?: boolean;
  /** Full-bleed content with no padding and no page scroll; the page manages its own scrolling (Note). */
  flush?: boolean;
}) {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const openMenu = React.useCallback(() => setMobileOpen(true), []);
  return (
    <AppChromeProvider initialFocus={focusMode} onOpenMenu={openMenu}>
      <QuickActions>
        <CreateSheetProvider>
          <AppShellInner mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} focusMode={focusMode} flush={flush}>
            {children}
          </AppShellInner>
        </CreateSheetProvider>
      </QuickActions>
    </AppChromeProvider>
  );
}

function AppShellInner({
  children, mobileOpen, setMobileOpen, focusMode, flush,
}: {
  children: React.ReactNode;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  focusMode: boolean;
  flush: boolean;
}) {
  const collapsed = React.useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const {
    focusMode: requestedFocus,
    headerSlot,
    setHeaderSlot,
    bottomNavHidden,
    scrollElement,
    noteNavElement,
    menuAttention,
    openMenu,
  } = useAppChrome();
  const chromeHidden = focusMode || requestedFocus;
  const bottomNavVisible = !chromeHidden && !bottomNavHidden;
  const mainRef = useScrollRestoration<HTMLElement>();
  const phone = useMediaQuery("(max-width: 767.98px)");
  const keyboardOpen = useKeyboardOpen();
  const { openState: plusMenuOpen } = useCreateSheet();
  const { navElement: navEl } = useBottomNavState();
  const [fabEl, setFabEl] = React.useState<HTMLButtonElement | null>(null);
  const [toolbarMenuOpen, setToolbarMenuOpen] = React.useState(false);
  const ownerToken = React.useState(() => Symbol("app-shell-bottom-nav"))[0];
  React.useEffect(() => {
    if (!flush) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- non-flush pages have no note toolbar
      setToolbarMenuOpen(false);
      return;
    }
    const sync = () => {
      const open =
        Array.from(
          document.querySelectorAll<HTMLElement>("[data-note-toolbar] [aria-expanded='true']"),
        ).some((element) => element.getAttribute("aria-expanded") === "true") ||
        Boolean(document.querySelector("[data-note-find-open='true']"));
      setToolbarMenuOpen(open);
    };
    sync();
    const observer = new MutationObserver((mutations) => {
      if (
        mutations.some(
          (m) =>
            m.target instanceof Element &&
            (Boolean(m.target.closest("[data-note-toolbar]")) ||
              m.target.hasAttribute("data-note-find-panel")),
        )
      ) {
        sync();
      }
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["aria-expanded", "data-note-find-open"],
      subtree: true,
    });
    return () => observer.disconnect();
  }, [flush]);
  const { hidden: autoHidden } = useAutoHideChrome(mainRef, phone && !chromeHidden, {
    headerEl: headerSlot,
    navEl,
    fabEl,
    freezeOpen: plusMenuOpen || toolbarMenuOpen,
    bottomHidden: phone && keyboardOpen,
    scrollElement,
    extraBarEl: noteNavElement,
  });
  const titleBarShifted = phone && !chromeHidden && autoHidden;
  const bottomBarShifted = titleBarShifted || (phone && keyboardOpen);
  const [hasTitleBar, setHasTitleBar] = React.useState(false);
  const titleBarPresent = !flush && !chromeHidden && hasTitleBar;

  // The title bar is portaled into the slot by PageHeader; reserve space only while it is actually there.
  React.useEffect(() => {
    if (!headerSlot) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no slot means no title bar
      setHasTitleBar(false);
      return;
    }
    const sync = () => setHasTitleBar(headerSlot.childElementCount > 0);
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(headerSlot, { childList: true });
    return () => observer.disconnect();
  }, [headerSlot]);

  // CSS reads these tokens from :root, so fixed overlays outside the shell (PwaInstallHint) follow them too.
  React.useEffect(() => {
    const root = document.documentElement;
    if (bottomNavVisible) root.setAttribute("data-bottom-nav", "shown");
    else root.removeAttribute("data-bottom-nav");
    if (titleBarPresent) root.setAttribute("data-header-bar", titleBarShifted ? "hidden" : "shown");
    else root.removeAttribute("data-header-bar");
    return () => {
      root.removeAttribute("data-bottom-nav");
      root.removeAttribute("data-header-bar");
    };
  }, [bottomNavVisible, titleBarPresent, titleBarShifted]);

  const toggleCollapsed = React.useCallback(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, readCollapsed() ? "0" : "1");
    } catch {
      // storage can be blocked: the choice just is not remembered
    }
    window.dispatchEvent(new Event(SIDEBAR_COLLAPSED_EVENT));
  }, []);

  // Ctrl/Cmd + \ collapses or expands the sidebar (Ctrl+B is already "bold" in the editors).
  React.useEffect(() => {
    if (chromeHidden) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key === "\\") {
        event.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chromeHidden, toggleCollapsed]);

  // Lets the guided tour open/close the mobile drawer (see components/tour/TourProvider).
  React.useEffect(() => {
    const onSidebar = (event: Event) => setMobileOpen((event as CustomEvent<"open" | "close">).detail === "open");
    window.addEventListener("sl:sidebar", onSidebar);
    return () => window.removeEventListener("sl:sidebar", onSidebar);
  }, [setMobileOpen]);

  const closeMenu = React.useCallback(() => setMobileOpen(false), [setMobileOpen]);

  React.useLayoutEffect(() => {
    publishBottomNavState(ownerToken, {
      visible: bottomNavVisible,
      hidden: bottomBarShifted,
      menuAttention,
      openMenu,
    });
  }, [ownerToken, bottomNavVisible, bottomBarShifted, menuAttention, openMenu]);

  React.useLayoutEffect(() => {
    return () => {
      unpublishBottomNavState(ownerToken);
    };
  }, [ownerToken]);

  return (
    // h-screen + overflow-hidden turns this into a fixed "app shell": the
    // sidebar stays in place, and only <main> scrolls. Previously
    // this was min-h-screen with no overflow control, so a tall page (a
    // playlist with hundreds of videos) scrolled the *whole* layout —
    // sidebar and header included — out of view.
    <div className="flex h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-hidden print:block print:h-auto print:overflow-visible">
      <div className="contents print:hidden">
        <RouteProgressBar />
        <React.Suspense fallback={null}>
          <Sidebar
            mobileOpen={mobileOpen}
            onClose={closeMenu}
            collapsed={collapsed}
            onToggleCollapsed={toggleCollapsed}
            hidden={chromeHidden}
          />
        </React.Suspense>
      </div>
      <div className="relative flex min-w-0 flex-1 flex-col print:block print:overflow-visible">
        <div className="contents print:hidden">
          {/* {!chromeHidden && <Header onMenuClick={openMenu} onSearch={onSearch} />} */}
          {!chromeHidden && <VerifyEmailBanner />}
        </div>
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {!flush && !chromeHidden && (
            <div
              ref={setHeaderSlot}
              data-chrome-bar="header"
              className="absolute inset-x-0 top-0 z-30 md:hidden print:hidden"
            />
          )}
          <main
            ref={mainRef}
            className={
              flush && !chromeHidden
                ? "min-h-0 flex-1 overflow-hidden pb-[calc(var(--bottom-nav-space)+var(--bottom-nav-extra))] print:h-auto print:overflow-visible print:pb-0"
                : chromeHidden
                  ? "flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain p-3 print:h-auto print:overflow-visible print:p-0"
                  : "min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain px-3 pt-[calc(0.75rem+var(--app-header-space))] pb-[calc(0.75rem+var(--bottom-nav-space)+var(--bottom-nav-extra))] [scrollbar-gutter:stable] md:px-4 print:h-auto print:overflow-visible print:p-0"
            }
          >
            {children}
          </main>
        </div>
        {bottomNavVisible && (
          <BottomFab hidden={bottomBarShifted} fabRef={setFabEl} />
        )}
      </div>
    </div>
  );
}
