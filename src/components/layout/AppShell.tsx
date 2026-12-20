"use client";

import * as React from "react";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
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
  children, onSearch, focusMode = false, flush = false,
}: {
  children: React.ReactNode;
  onSearch?: (q: string) => void;
  /** Hides the sidebar and header (document reader focus mode). */
  focusMode?: boolean;
  /** Full-bleed content with no padding and no page scroll; the page manages its own scrolling (Note). */
  flush?: boolean;
}) {
  return (
    <AppChromeProvider initialFocus={focusMode}>
      <AppShellInner onSearch={onSearch} focusMode={focusMode} flush={flush}>
        {children}
      </AppShellInner>
    </AppChromeProvider>
  );
}

function AppShellInner({
  children, onSearch, focusMode, flush,
}: {
  children: React.ReactNode;
  onSearch?: (q: string) => void;
  focusMode: boolean;
  flush: boolean;
}) {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const collapsed = React.useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const { focusMode: requestedFocus } = useAppChrome();
  const chromeHidden = focusMode || requestedFocus;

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
  }, []);

  return (
    // h-screen + overflow-hidden turns this into a fixed "app shell": the
    // sidebar and header stay in place, and only <main> scrolls. Previously
    // this was min-h-screen with no overflow control, so a tall page (a
    // playlist with hundreds of videos) scrolled the *whole* layout —
    // sidebar and header included — out of view.
    <div className="flex h-screen overflow-hidden print:block print:h-auto print:overflow-visible">
      <div className="contents print:hidden">
        <RouteProgressBar />
        {!chromeHidden && (
          <React.Suspense fallback={null}>
            <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
          </React.Suspense>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col print:block print:overflow-visible">
        <div className="contents print:hidden">
          {!chromeHidden && <Header onMenuClick={() => setMobileOpen(true)} onSearch={onSearch} />}
          {!chromeHidden && <VerifyEmailBanner />}
        </div>
        <main
          className={
            flush && !chromeHidden
              ? "min-h-0 flex-1 overflow-hidden print:h-auto print:overflow-visible"
              : chromeHidden
                ? "flex-1 overflow-y-auto overflow-x-hidden p-3 print:h-auto print:overflow-visible print:p-0"
                : "flex-1 overflow-y-auto overflow-x-hidden p-4 md:p-6 print:h-auto print:overflow-visible print:p-0"
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
