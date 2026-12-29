"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { bottomNavItems, isNavActive } from "@/lib/navigation/navConfig";
import { cn } from "@/lib/utils";
import { Plus } from "lucide-react";
import { useCreateSheet } from "./CreateSheet";

/**
 * Phone bottom bar: four primary destinations, overlaid on <main>.
 * Hidden from 768px up and in print. It adds no safe-area padding:
 * body already pads for the home indicator.
 */
export function BottomNav({ hidden = false }: { hidden?: boolean }) {
  const pathname = usePathname();
  const { open } = useCreateSheet();
  const left = bottomNavItems.slice(0, 2);
  const right = bottomNavItems.slice(2);

  return (
    <nav
      aria-label="Primary"
      data-chrome-bar
      className={cn(
        "absolute inset-x-0 bottom-0 z-30 h-[3.75rem] border-t border-border bg-card/95 backdrop-blur-sm transition-transform duration-200 ease-out motion-reduce:transition-none md:hidden print:hidden",
        hidden ? "translate-y-[calc(100%+env(safe-area-inset-bottom))]" : "translate-y-0",
      )}
    >
      <ul className="m-0 grid h-full list-none grid-cols-5 p-0">
        {[...left, null, ...right].map((item, index) => {
          if (!item) {
            return (
              <li key="create" className="flex h-full items-center justify-center">
                <button
                  type="button"
                  onClick={open}
                  aria-label="Create"
                  aria-haspopup="dialog"
                  data-tour="bottom-create"
                  className="flex h-[52px] w-[52px] -translate-y-1 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-lg transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <Plus className="h-6 w-6" aria-hidden="true" />
                </button>
              </li>
            );
          }
          const active = isNavActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <li key={item.href} className="min-w-0">
              <Link
                href={item.href}
                data-tour={item.href === "/playlists" ? "bottom-playlists" : item.tour}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-full min-w-0 flex-col items-center justify-center gap-1 px-1 text-xs font-medium leading-none transition-colors active:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-12 max-w-full items-center justify-center rounded-full transition-colors",
                    active && "bg-primary/15",
                  )}
                >
                  <Icon className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" aria-hidden="true" />
                </span>
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
