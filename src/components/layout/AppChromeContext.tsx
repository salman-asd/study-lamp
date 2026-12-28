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
}

const AppChromeContext = React.createContext<AppChromeValue>({
  focusMode: false,
  setFocusMode: () => undefined,
  openMenu: () => undefined,
  menuAttention: false,
  setMenuAttention: () => undefined,
  headerSlot: null,
  setHeaderSlot: () => undefined,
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
  const openMenu = React.useCallback(() => onOpenMenu?.(), [onOpenMenu]);
  const value = React.useMemo(
    () => ({ focusMode, setFocusMode, openMenu, menuAttention, setMenuAttention, headerSlot, setHeaderSlot }),
    [focusMode, openMenu, menuAttention, headerSlot],
  );
  return <AppChromeContext.Provider value={value}>{children}</AppChromeContext.Provider>;
}

export function useAppChrome(): AppChromeValue {
  return React.useContext(AppChromeContext);
}
