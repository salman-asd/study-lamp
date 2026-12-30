"use client";
import * as React from "react";
import { useTheme } from "next-themes";
import { Moon, Sun, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const emptySubscribe = () => () => {};

export function ThemeToggle({
  sidebarRow = false,
  rail = false,
}: {
  sidebarRow?: boolean;
  rail?: boolean;
} = {}) {
  const { setTheme, theme } = useTheme();
  const mounted = React.useSyncExternalStore(emptySubscribe, () => true, () => false);

  const icon = !mounted ? (
    <Monitor className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
  ) : theme === "dark" ? (
    <Moon className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
  ) : theme === "light" ? (
    <Sun className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
  ) : (
    <Monitor className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
  );

  if (!mounted && !sidebarRow) {
    return <Button variant="ghost" size="icon" aria-label="Toggle theme" />;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {sidebarRow ? (
          <button
            type="button"
            aria-label="Theme"
            title={rail ? "Theme" : undefined}
            className={cn(
              "flex min-h-[var(--nav-row)] w-full cursor-pointer items-center gap-2.5 overflow-hidden rounded-md px-[11px] text-(length:--nav-text) font-medium leading-[var(--nav-line)] text-foreground/80 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary",
            )}
          >
            {icon}
            <span className="sl-sidebar-label min-w-0 flex-1 whitespace-nowrap text-left">Theme</span>
          </button>
        ) : (
          <Button variant="ghost" size="icon" className="data-[state=open]:bg-secondary" aria-label="Toggle theme">
            {theme === "dark" ? <Moon /> : theme === "light" ? <Sun /> : <Monitor />}
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side={sidebarRow ? "right" : "bottom"}>
        <DropdownMenuItem onClick={() => setTheme("light")}><Sun className="h-4 w-4" /> Light</DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme("dark")}><Moon className="h-4 w-4" /> Dark</DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme("system")}><Monitor className="h-4 w-4" /> System</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
