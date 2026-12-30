"use client";

import * as React from "react";

/**
 * Lets a page ask the app shell to hide its sidebar (v11.3 N5), and lets page headers
 * open the phone menu now that there is no top header bar.
 */
interface AppChromeValue {
  focusMode: boolean;
  setFocusMode: (value: boolean) => void;
  openMenu: () => void;
  /** True when something in the menu needs a look (unread notifications). Drives the dot on the menu button. */
  menuAttention: boolean;
  setMenuAttention: (value: boolean) => void;
  /** Phones: the spot above <main> where the page title bar is placed, so it never scrolls. */
  headerSlot: HTMLElement | null;
  setHeaderSlot: (element: HTMLElement | null) => void;
  /** True while at least one mounted caller has asked to hide the phone bottom bar. */
  bottomNavHidden: boolean;
  setBottomNavHidden: (key: string, hidden: boolean) => void;
  scrollElement: HTMLElement | null;
  setScrollElement: (element: HTMLElement | null) => void;
  noteNavElement: HTMLElement | null;
  setNoteNavElement: (element: HTMLElement | null) => void;
}

const AppChromeContext = React.createContext<AppChromeValue>({
  focusMode: false,
  setFocusMode: () => undefined,
  openMenu: () => undefined,
  menuAttention: false,
  setMenuAttention: () => undefined,
  headerSlot: null,
  setHeaderSlot: () => undefined,
  bottomNavHidden: false,
  setBottomNavHidden: () => undefined,
  scrollElement: null,
  setScrollElement: () => undefined,
  noteNavElement: null,
  setNoteNavElement: () => undefined,
});

export function AppChromeProvider({
  children,
  initialFocus = false,
  onOpenMenu,
}: {
  children: React.ReactNode;
  initialFocus?: boolean;
  onOpenMenu?: () => void;
}) {
  const [focusMode, setFocusMode] = React.useState(initialFocus);
  const [menuAttention, setMenuAttention] = React.useState(false);
  const [headerSlot, setHeaderSlot] = React.useState<HTMLElement | null>(null);
  const [scrollElement, setScrollElement] = React.useState<HTMLElement | null>(null);
  const [noteNavElement, setNoteNavElement] = React.useState<HTMLElement | null>(null);
  // Each caller gets its own key, so two components hiding the bar never release each other's request.
  const [bottomNavHiders, setBottomNavHiders] = React.useState<ReadonlySet<string>>(() => new Set());
  const setBottomNavHidden = React.useCallback((key: string, hidden: boolean) => {
    setBottomNavHiders((prev) => {
      const has = prev.has(key);
      if (hidden === has) return prev;
      const next = new Set(prev);
      if (hidden) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const bottomNavHidden = bottomNavHiders.size > 0;
  const openMenu = React.useCallback(() => onOpenMenu?.(), [onOpenMenu]);
  const value = React.useMemo(
    () => ({
      focusMode,
      setFocusMode,
      openMenu,
      menuAttention,
      setMenuAttention,
      headerSlot,
      setHeaderSlot,
      bottomNavHidden,
      setBottomNavHidden,
      scrollElement,
      setScrollElement,
      noteNavElement,
      setNoteNavElement,
    }),
    [
      focusMode,
      openMenu,
      menuAttention,
      headerSlot,
      bottomNavHidden,
      setBottomNavHidden,
      scrollElement,
      noteNavElement,
    ],
  );
  return <AppChromeContext.Provider value={value}>{children}</AppChromeContext.Provider>;
}

export function useAppChrome(): AppChromeValue {
  return React.useContext(AppChromeContext);
}

/**
 * Ask the shell to hide the phone bottom bar while `hidden` is true. Safe to
 * call from several components at once: each caller registers its own key.
 */
export function useHideBottomNav(hidden: boolean): void {
  const { setBottomNavHidden } = useAppChrome();
  const key = React.useId();
  React.useEffect(() => {
    setBottomNavHidden(key, hidden);
    return () => setBottomNavHidden(key, false);
  }, [hidden, key, setBottomNavHidden]);
}

/** Renders nothing; hides the phone bottom bar while mounted (or while `when` is true). */
export function HideBottomNav({ when = true }: { when?: boolean }) {
  useHideBottomNav(when);
  return null;
}
