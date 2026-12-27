"use client";
import * as React from "react";
import { usePathname } from "next/navigation";
import { ThemeProvider as NextThemesProvider, useTheme, type ThemeProviderProps } from "next-themes";

/** Keeps the phone's status bar the same colour as the app, even when the app theme differs from the system. */
function ThemeColorSync() {
  const { resolvedTheme } = useTheme();
  const pathname = usePathname();

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const color = getComputedStyle(document.body).backgroundColor;
      document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", color));
    });
    return () => cancelAnimationFrame(frame);
  }, [resolvedTheme, pathname]);

  return null;
}

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  return (
    <NextThemesProvider {...props}>
      <ThemeColorSync />
      {children}
    </NextThemesProvider>
  );
}
