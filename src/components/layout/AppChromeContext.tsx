"use client";

import * as React from "react";

/**
 * Lets a page ask the app shell to hide its sidebar and header (v11.3 N5).
 * The existing `focusMode` prop on AppShell keeps working; this is just an
 * in-tree way for a child such as the Note reader to request the same state.
 */
interface AppChromeValue {
  focusMode: boolean;
  setFocusMode: (value: boolean) => void;
}

const AppChromeContext = React.createContext<AppChromeValue>({
  focusMode: false,
  setFocusMode: () => undefined,
});

export function AppChromeProvider({
  children,
  initialFocus = false,
}: {
  children: React.ReactNode;
  initialFocus?: boolean;
}) {
  const [focusMode, setFocusMode] = React.useState(initialFocus);
  const value = React.useMemo(() => ({ focusMode, setFocusMode }), [focusMode]);
  return <AppChromeContext.Provider value={value}>{children}</AppChromeContext.Provider>;
}

export function useAppChrome(): AppChromeValue {
  return React.useContext(AppChromeContext);
}
