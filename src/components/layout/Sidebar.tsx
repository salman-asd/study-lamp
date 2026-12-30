"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ShieldCheck, X, Settings, ChevronDown, PanelLeftClose, PanelLeftOpen, type LucideIcon,
} from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  adminNav, drawerStudentNav, isNavActive, settingsNav, studentNav,
} from "@/lib/navigation/navConfig";
import { useAppChrome } from "./AppChromeContext";
import { SidebarFooter } from "./SidebarFooter";

export const SIDEBAR_SHORTCUT_LABEL = "Ctrl+\\";

interface SidebarProps {
  mobileOpen?: boolean;
  onClose?: () => void;
  /** Desktop only: show the narrow icon rail. The mobile drawer is always expanded. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

export function Sidebar({ mobileOpen, onClose, collapsed = false, onToggleCollapsed }: SidebarProps) {
  const pathname = usePathname();
  const { isAdmin } = useAuth();
  const { bottomNavHidden } = useAppChrome();
  const settingsActive = pathname === "/settings" || pathname.startsWith("/settings/");
  const [settingsOpen, setSettingsOpen] = React.useState(settingsActive);
  // Width animation is switched on after the first paint so a saved "collapsed" state does not animate on load.
  const [animate, setAnimate] = React.useState(false);
  const [drawerMounted, setDrawerMounted] = React.useState(Boolean(mobileOpen));
  const [drawerVisible, setDrawerVisible] = React.useState(Boolean(mobileOpen));
  const drawerPanelRef = React.useRef<HTMLDivElement | null>(null);

  if (mobileOpen && !drawerMounted) {
    setDrawerMounted(true);
  }
  if (!mobileOpen && drawerVisible) {
    setDrawerVisible(false);
  }

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  React.useEffect(() => {
    if (!drawerMounted) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (mobileOpen) {
      if (reduced) {
        const id = requestAnimationFrame(() => setDrawerVisible(true));
        return () => cancelAnimationFrame(id);
      }
      let frame2 = 0;
      const frame1 = requestAnimationFrame(() => {
        frame2 = requestAnimationFrame(() => setDrawerVisible(true));
      });
      return () => {
        cancelAnimationFrame(frame1);
        if (frame2) cancelAnimationFrame(frame2);
      };
    }

    const delay = reduced ? 0 : 300;
    const timer = window.setTimeout(() => setDrawerMounted(false), delay);
    return () => window.clearTimeout(timer);
  }, [mobileOpen, drawerMounted]);

  const renderContent = (rail: boolean, showClose: boolean) => {
    // The phone drawer leaves out the four bottom-bar destinations while the bar is on screen.
    const studentItems = showClose ? drawerStudentNav(!bottomNavHidden) : studentNav;
    return (
      <div className="flex h-full min-h-0 flex-col">
      <div className={cn("flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden py-3", rail ? "items-stretch px-1.5" : "px-2")}>
        {rail ? (
          <div className="flex flex-col items-center gap-3">
            <Link href="/dashboard" aria-label="Study Lamp home" className="flex h-[var(--nav-row)] w-[var(--nav-row)] items-center justify-center rounded-md hover:bg-secondary">
              <BrandMark />
            </Link>
            <RailTip label={`Expand sidebar (${SIDEBAR_SHORTCUT_LABEL})`} enabled>
              <button
                type="button"
                onClick={onToggleCollapsed}
                aria-label="Expand sidebar"
                aria-expanded={false}
                aria-controls="app-sidebar"
                className="flex h-[var(--nav-row)] w-[var(--nav-row)] cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <PanelLeftOpen className="h-[var(--nav-icon)] w-[var(--nav-icon)]" />
              </button>
            </RailTip>
          </div>
        ) : (
          <div className={cn("flex items-center justify-between gap-2 px-2", showClose && "pr-10")}>
            <Link href="/dashboard" className="flex min-w-0 items-center gap-2" onClick={onClose}>
              <BrandMark />
              <span className="truncate font-display text-base font-semibold tracking-tight">Study Lamp</span>
            </Link>
            {onToggleCollapsed && !showClose && (
              <RailTip label={`Collapse sidebar (${SIDEBAR_SHORTCUT_LABEL})`} enabled side="bottom">
                <button
                  type="button"
                  onClick={onToggleCollapsed}
                  aria-label="Collapse sidebar"
                  aria-expanded
                  aria-controls="app-sidebar"
                  className="hidden h-[var(--nav-row)] w-[var(--nav-row)] shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground md:flex"
                >
                  <PanelLeftClose className="h-[var(--nav-icon)] w-[var(--nav-icon)]" />
                </button>
              </RailTip>
            )}
          </div>
        )}

        <nav aria-label="Main" className={cn("flex flex-col gap-0.5", rail && "items-center")}>
          {studentItems.map((item) => (
            <SidebarLink
              key={item.href}
              href={item.href}
              label={item.label}
              icon={item.icon}
              tour={item.tour}
              rail={rail}
              active={isNavActive(pathname, item.href, item.aliases)}
              onClick={onClose}
            />
          ))}
        </nav>

        <div className={cn("w-full border-t border-border pt-3", rail && "flex justify-center")}>
          {rail ? (
            <RailTip label="Settings" enabled>
              <button
                type="button"
                onClick={() => {
                  // The submenu needs room, so open the sidebar and show it.
                  setSettingsOpen(true);
                  onToggleCollapsed?.();
                }}
                aria-label="Settings"
                data-tour="nav-settings"
                className={cn(
                  "flex h-[var(--nav-row)] w-[var(--nav-row)] cursor-pointer items-center justify-center rounded-md transition-colors",
                  settingsActive ? "bg-primary/20 text-primary" : "text-foreground/80 hover:bg-secondary"
                )}
              >
                <Settings className="h-[var(--nav-icon)] w-[var(--nav-icon)]" />
              </button>
            </RailTip>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setSettingsOpen((open) => !open)}
                className={cn(
                  "flex h-[var(--nav-row)] w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-(length:--nav-text) font-medium leading-[var(--nav-line)] transition-colors",
                  settingsActive ? "bg-primary/20 text-primary" : "text-foreground/80 hover:bg-secondary"
                )}
                aria-expanded={settingsOpen}
                aria-controls="settings-navigation"
                data-tour="nav-settings"
              >
                <Settings className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
                <span className="flex-1 text-left">Settings</span>
                <ChevronDown className={cn("h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0 transition-transform", settingsOpen && "rotate-180")} />
              </button>
              {settingsOpen && (
                <div id="settings-navigation" className="ml-4 mt-1 flex flex-col gap-0.5 border-l border-border pl-2">
                  {settingsNav.filter((item) => !item.adminOnly || isAdmin).map((item) => (
                    <SidebarLink
                      key={item.href}
                      href={item.href}
                      label={item.label}
                      icon={item.icon}
                      active={isNavActive(pathname, item.href, item.aliases)}
                      onClick={onClose}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {isAdmin && (
          <div className={cn("flex w-full flex-col gap-3 border-t border-border pt-3", rail && "items-center")}>
            {!rail && (
              <div className="flex items-center gap-2 px-2 text-xs font-semibold uppercase tracking-wide text-accent">
                <ShieldCheck className="h-3.5 w-3.5" /> Admin
              </div>
            )}
            {adminNav.map((group, index) => (
              <div key={group.section} className={cn("flex flex-col gap-0.5", rail && "items-center")}>
                {rail ? (
                  index > 0 && <div className="h-px w-[var(--nav-row)] mb-1 border-t border-border/60" />
                ) : (
                  <div className="px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {group.section}
                  </div>
                )}
                {group.items.map((item) => (
                  <SidebarLink
                    key={item.href}
                    href={item.href}
                    label={item.label}
                    icon={item.icon}
                    rail={rail}
                    active={isNavActive(pathname, item.href, item.aliases)}
                    onClick={onClose}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      <SidebarFooter rail={rail} mobile={showClose} />
      </div>
    );
  };

  // Escape closes the phone drawer.
  React.useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, onClose]);

  return (
    <>
      {/* Desktop: expanded (w-56) or icon rail (w-14) */}
      <aside
        id="app-sidebar"
        data-collapsed={collapsed ? "true" : "false"}
        className={cn(
          "hidden shrink-0 overflow-hidden border-r border-border bg-card/60 md:block",
          animate && "transition-[width] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          collapsed ? "w-14" : "w-56"
        )}
      >
        {renderContent(collapsed, false)}
      </aside>

      {/* Mobile drawer: always expanded */}
      {drawerMounted && (
        <div
          aria-hidden={!drawerVisible}
          inert={!drawerVisible}
          className={cn(
            "fixed inset-0 z-40 md:hidden",
            !drawerVisible && "pointer-events-none",
          )}
        >
          <div
            onClick={onClose}
            className={cn(
              "absolute inset-0 cursor-pointer bg-black/50 backdrop-blur-[1px] transition-opacity duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
              drawerVisible ? "opacity-100" : "opacity-0",
            )}
          />
          <div
            ref={drawerPanelRef}
            onTransitionEnd={(event) => {
              if (
                !mobileOpen &&
                event.target === drawerPanelRef.current &&
                event.propertyName === "transform"
              ) {
                setDrawerMounted(false);
              }
            }}
            className={cn(
              "absolute left-0 top-0 flex h-dvh w-72 max-w-[85vw] flex-col overflow-hidden rounded-r-2xl border-r border-border bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-xl will-change-transform transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
              drawerVisible ? "translate-x-0" : "-translate-x-full",
            )}
          >
            <button className="absolute right-3 top-[calc(env(safe-area-inset-top)+1rem)] z-10 cursor-pointer p-1" onClick={onClose} aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            {renderContent(false, true)}
          </div>
        </div>
      )}
    </>
  );
}

/** Tooltip that is rendered in a portal, so the sidebar's overflow clipping cannot hide it. */
function RailTip({
  label, enabled, side = "right", children,
}: { label: string; enabled: boolean; side?: "right" | "bottom"; children: React.ReactElement }) {
  if (!enabled) return children;
  return (
    <TooltipPrimitive.Provider delayDuration={150} skipDelayDuration={0}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            sideOffset={6}
            className="z-50 max-w-xs overflow-hidden rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs font-medium text-popover-foreground shadow-md animate-fade-in select-none"
          >
            {label}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}

function SidebarLink({
  href, label, icon: Icon, active, onClick, tour, rail = false,
}: { href: string; label: string; icon: LucideIcon; active: boolean; onClick?: () => void; tour?: string; rail?: boolean }) {
  const link = (
    <Link
      href={href}
      onClick={onClick}
      data-tour={tour}
      aria-label={rail ? label : undefined}
      aria-current={active ? "page" : undefined}
      title={rail ? undefined : label}
      className={cn(
        "flex shrink-0 items-center rounded-md text-(length:--nav-text) font-medium leading-[var(--nav-line)] transition-colors",
        rail ? "h-[var(--nav-row)] w-[var(--nav-row)] justify-center" : "h-[var(--nav-row)] w-full gap-2.5 px-2.5",
        active ? "bg-primary/20 text-primary" : "text-foreground/80 hover:bg-secondary"
      )}
    >
      <Icon className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
      {!rail && <span className="truncate">{label}</span>}
    </Link>
  );
  return rail ? <RailTip label={label} enabled>{link}</RailTip> : link;
}
