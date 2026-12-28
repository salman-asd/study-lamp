"use client";

import * as React from "react";
import { Sidebar } from "./Sidebar";
// The top header was replaced by the sidebar footer (SidebarFooter). Kept for reference:
// import { Header } from "./Header";
import { QuickActions } from "./QuickActions";
import { MobileMenuButton } from "./MobileMenuButton";
import { useScrollRestoration } from "./useScrollRestoration";
import { RouteProgressBar } from "./RouteProgressBar";
import { AppChromeProvider, useAppChrome } from "./AppChromeContext";
import { VerifyEmailBanner } from "@/components/auth/VerifyEmailBanner";

const SIDEBAR_COLLAPSED_KEY = "sl:sidebar-collapsed";
const SIDEBAR_COLLAPSED_EVENT = "sl:sidebar-collapsed-change";

// The saved choice lives in localStorage; the server snapshot is "expanded", so hydration matches.
function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeCollapsed(onChange: () => void): () => void {
  window.addEventListener(SIDEBAR_COLLAPSED_EVENT, onChange);
  window.addEventListener("storage", onChange); // other tabs
  return () => {
    window.removeEventListener(SIDEBAR_COLLAPSED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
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
      <AppShellInner mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} focusMode={focusMode} flush={flush}>
        {children}
      </AppShellInner>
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
  const { focusMode: requestedFocus, setHeaderSlot } = useAppChrome();
  const chromeHidden = focusMode || requestedFocus;
  const mainRef = useScrollRestoration<HTMLElement>();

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

  return (
    // h-screen + overflow-hidden turns this into a fixed "app shell": the
    // sidebar stays in place, and only <main> scrolls. Previously
    // this was min-h-screen with no overflow control, so a tall page (a
    // playlist with hundreds of videos) scrolled the *whole* layout —
    // sidebar and header included — out of view.
    <div className="flex h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-hidden print:block print:h-auto print:overflow-visible">
      <div className="contents print:hidden">
        <RouteProgressBar />
        {!chromeHidden && (
          <React.Suspense fallback={null}>
            <Sidebar mobileOpen={mobileOpen} onClose={closeMenu} collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
          </React.Suspense>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col print:block print:overflow-visible">
        <div className="contents print:hidden">
          {/* {!chromeHidden && <Header onMenuClick={openMenu} onSearch={onSearch} />} */}
          {!chromeHidden && <QuickActions />}
          {!chromeHidden && <VerifyEmailBanner />}
        </div>
        {flush && !chromeHidden && (
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-1 md:hidden print:hidden">
            <MobileMenuButton />
            <span className="font-display text-lg font-semibold leading-8">Note</span>
          </div>
        )}
        {!flush && !chromeHidden && (
          <div ref={setHeaderSlot} className="relative z-30 shrink-0 md:hidden print:hidden" />
        )}
        <main
          ref={mainRef}
          className={
            flush && !chromeHidden
              ? "min-h-0 flex-1 overflow-hidden print:h-auto print:overflow-visible"
              : chromeHidden
                ? "flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain p-3 print:h-auto print:overflow-visible print:p-0"
                : "flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain px-3 py-3 [scrollbar-gutter:stable] md:px-4 print:h-auto print:overflow-visible print:p-0"
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
