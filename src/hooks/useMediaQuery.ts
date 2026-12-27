"use client";

import * as React from "react";

/** Live CSS media query. `serverValue` is used while rendering on the server and during hydration. */
export function useMediaQuery(query: string, serverValue = false): boolean {
  const subscribe = React.useCallback((onChange: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);
  return React.useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => serverValue);
}
