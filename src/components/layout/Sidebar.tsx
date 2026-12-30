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
import {
  clampDrawerSwipeOffset,
  computeDrawerBackdropOpacity,
  shouldCloseDrawerOnSwipe,
} from "@/lib/navigation/drawerSwipe";
import { useAppChrome } from "./AppChromeContext";
import { SidebarFooter } from "./SidebarFooter";

export const SIDEBAR_SHORTCUT_LABEL = "Ctrl+\\";

interface SidebarProps {
  mobileOpen?: boolean;
  onClose?: () => void;
  /** Desktop only: show the narrow icon rail. The mobile drawer is always expanded. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** Focus mode: keep mounted on desktop with width animated to 0 and inert. */
  hidden?: boolean;
}

const NAV_ROW_CLASS =
  "flex h-[var(--nav-row)] w-full shrink-0 items-center gap-2.5 overflow-hidden rounded-md px-[11px] text-(length:--nav-text) font-medium leading-[var(--nav-line)] transition-colors";

export function Sidebar({
  mobileOpen,
  onClose,
  collapsed = false,
  onToggleCollapsed,
  hidden = false,
}: SidebarProps) {
  const pathname = usePathname();
  const { isAdmin } = useAuth();
  const { bottomNavHidden } = useAppChrome();
  const settingsActive = pathname === "/settings" || pathname.startsWith("/settings/");
  const [settingsOpen, setSettingsOpen] = React.useState(settingsActive);
  const [adminOpen, setAdminOpen] = React.useState(true);
  // Width and section transitions are enabled after the first paint so route changes never animate.
  const [animate, setAnimate] = React.useState(false);
  const [drawerMounted, setDrawerMounted] = React.useState(Boolean(mobileOpen));
  const [drawerVisible, setDrawerVisible] = React.useState(Boolean(mobileOpen));
  const drawerPanelRef = React.useRef<HTMLDivElement | null>(null);
  const backdropRef = React.useRef<HTMLDivElement | null>(null);
  const swipeRef = React.useRef<{
    startX: number;
    startY: number;
    lastX: number;
    startTime: number;
    lockedAxis: "x" | "y" | null;
    width: number;
  } | null>(null);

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
    if (hidden && mobileOpen) {
      onClose?.();
    }
  }, [hidden, mobileOpen, onClose]);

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
    // The phone drawer leaves out the bottom-bar destinations while the bar is on screen.
    const studentItems = showClose ? drawerStudentNav(!bottomNavHidden) : studentNav;
    const sectionTransitionClass = animate
      ? "transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
      : "";

    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden px-2 py-3">
          <div className="flex flex-col gap-1">
            <div className={cn("flex items-center", showClose && "pr-9")}>
              <Link
                href="/dashboard"
                onClick={onClose}
                className="flex h-[var(--nav-row)] min-w-0 flex-1 items-center gap-2.5 overflow-hidden rounded-md px-[6px] hover:bg-secondary"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center">
                  <BrandMark />
                </span>
                <span className="sl-sidebar-label truncate whitespace-nowrap font-display text-base font-semibold tracking-tight">
                  Study Lamp
                </span>
              </Link>
            </div>
            {onToggleCollapsed && !showClose && (
              <RailTip
                label={
                  collapsed
                    ? `Expand sidebar (${SIDEBAR_SHORTCUT_LABEL})`
                    : `Collapse sidebar (${SIDEBAR_SHORTCUT_LABEL})`
                }
                enabled={rail}
              >
                <button
                  type="button"
                  onClick={onToggleCollapsed}
                  aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                  aria-expanded={!collapsed}
                  aria-controls="app-sidebar"
                  className={cn(
                    NAV_ROW_CLASS,
                    "hidden cursor-pointer text-muted-foreground hover:bg-secondary hover:text-foreground md:flex",
                  )}
                >
                  {collapsed ? (
                    <PanelLeftOpen className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
                  ) : (
                    <PanelLeftClose className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
                  )}
                  <span className="sl-sidebar-label truncate whitespace-nowrap">
                    {collapsed ? "Expand" : "Collapse"}
                  </span>
                </button>
              </RailTip>
            )}
          </div>

          <nav aria-label="Main" className="flex flex-col gap-0.5">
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

          <div className="w-full border-t border-border pt-3">
            <RailTip label="Settings" enabled={rail}>
              <button
                type="button"
                onClick={() => {
                  if (rail) {
                    setSettingsOpen(true);
                    onToggleCollapsed?.();
                  } else {
                    setSettingsOpen((open) => !open);
                  }
                }}
                className={cn(
                  NAV_ROW_CLASS,
                  "cursor-pointer",
                  settingsActive ? "bg-primary/20 text-primary" : "text-foreground/80 hover:bg-secondary",
                )}
                aria-expanded={!rail && settingsOpen}
                aria-controls="settings-navigation"
                data-tour="nav-settings"
              >
                <Settings className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
                <span className="sl-sidebar-label flex-1 truncate whitespace-nowrap text-left">
                  Settings
                </span>
                <ChevronDown
                  className={cn(
                    "sl-sidebar-label h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0 transition-transform",
                    settingsOpen && "rotate-180",
                  )}
                />
              </button>
            </RailTip>
            <div
              id="settings-navigation"
              inert={rail || !settingsOpen || undefined}
              aria-hidden={rail || !settingsOpen || undefined}
              className={cn(
                "grid",
                sectionTransitionClass,
                !rail && settingsOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
              )}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="ml-4 mt-1 flex flex-col gap-0.5 border-l border-border pl-2">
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
              </div>
            </div>
          </div>

          {isAdmin && (
            <div className="flex w-full flex-col gap-1 border-t border-border pt-3">
              <RailTip label="Admin" enabled={rail}>
                <button
                  type="button"
                  onClick={() => {
                    if (rail) {
                      setAdminOpen(true);
                      onToggleCollapsed?.();
                    } else {
                      setAdminOpen((open) => !open);
                    }
                  }}
                  aria-expanded={adminOpen}
                  aria-controls="admin-navigation"
                  className={cn(
                    NAV_ROW_CLASS,
                    "cursor-pointer text-accent hover:bg-secondary",
                  )}
                >
                  <ShieldCheck className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
                  <span className="sl-sidebar-label flex-1 truncate whitespace-nowrap text-left text-xs font-semibold uppercase tracking-wide">
                    Admin
                  </span>
                  <ChevronDown
                    className={cn(
                      "sl-sidebar-label h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0 transition-transform",
                      adminOpen && "rotate-180",
                    )}
                  />
                </button>
              </RailTip>
              <div
                id="admin-navigation"
                inert={!adminOpen || undefined}
                aria-hidden={!adminOpen || undefined}
                className={cn(
                  "grid",
                  sectionTransitionClass,
                  adminOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                )}
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="flex flex-col gap-3 pt-1">
                    {adminNav.map((group, index) => (
                      <div key={group.section} className="flex flex-col gap-0.5">
                        {index > 0 && rail && (
                          <div className="mx-[11px] mb-1 h-px border-t border-border/60" />
                        )}
                        <div className="sl-sidebar-label overflow-hidden px-[11px] text-xs font-semibold uppercase tracking-wide text-muted-foreground whitespace-nowrap">
                          {group.section}
                        </div>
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
                </div>
              </div>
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

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!mobileOpen || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const panel = drawerPanelRef.current;
    swipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      startTime: performance.now(),
      lockedAxis: null,
      width: panel?.offsetWidth || 288,
    };
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const swipe = swipeRef.current;
    if (!swipe || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - swipe.startX;
    const dy = touch.clientY - swipe.startY;
    swipe.lastX = touch.clientX;

    if (swipe.lockedAxis === null) {
      if (Math.hypot(dx, dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        swipe.lockedAxis = "y";
        return;
      }
      if (dx < 0) {
        swipe.lockedAxis = "x";
      } else {
        return;
      }
    }

    if (swipe.lockedAxis !== "x") return;
    const offset = clampDrawerSwipeOffset(dx);
    const panel = drawerPanelRef.current;
    const backdrop = backdropRef.current;
    if (panel) {
      panel.style.transition = "none";
      panel.style.transform = `translate3d(${offset}px, 0, 0)`;
    }
    if (backdrop) {
      backdrop.style.transition = "none";
      backdrop.style.opacity = String(computeDrawerBackdropOpacity(offset, swipe.width));
    }
  };

  const finishSwipe = () => {
    const swipe = swipeRef.current;
    swipeRef.current = null;
    if (!swipe || swipe.lockedAxis !== "x") return;

    const panel = drawerPanelRef.current;
    const backdrop = backdropRef.current;
    const offset = clampDrawerSwipeOffset(swipe.lastX - swipe.startX);
    const elapsed = Math.max(1, performance.now() - swipe.startTime);
    const velocity = (swipe.lastX - swipe.startX) / elapsed;

    if (panel) {
      panel.style.transition = "";
      panel.style.transform = "";
    }
    if (backdrop) {
      backdrop.style.transition = "";
      backdrop.style.opacity = "";
    }

    if (shouldCloseDrawerOnSwipe({ offsetPx: offset, widthPx: swipe.width, velocityPxPerMs: velocity })) {
      onClose?.();
    }
  };

  const desktopRail = collapsed && !hidden;

  return (
    <>
      {/* Desktop: expanded (w-56), icon rail (w-14), or focus-hidden (w-0 + inert) */}
      <aside
        id="app-sidebar"
        data-animate={animate ? "true" : "false"}
        data-collapsed={collapsed ? "true" : "false"}
        data-hidden={hidden ? "true" : "false"}
        inert={hidden || undefined}
        aria-hidden={hidden || undefined}
        className={cn(
          "sl-sidebar-desktop hidden shrink-0 overflow-hidden border-r border-border bg-card/60 md:block",
          hidden ? "w-0 border-r-0 pointer-events-none" : collapsed ? "w-14" : "w-56",
        )}
      >
        {renderContent(desktopRail, false)}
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
            ref={backdropRef}
            onClick={onClose}
            className={cn(
              "absolute inset-0 cursor-pointer bg-black/50 backdrop-blur-[1px] transition-opacity duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
              drawerVisible ? "opacity-100" : "opacity-0",
            )}
          />
          <div
            ref={drawerPanelRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={finishSwipe}
            onTouchCancel={finishSwipe}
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
              "touch-pan-y absolute left-0 top-0 flex h-dvh w-72 max-w-[85vw] flex-col overflow-hidden rounded-r-2xl border-r border-border bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-xl will-change-transform transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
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
      aria-current={active ? "page" : undefined}
      title={rail ? undefined : label}
      className={cn(
        NAV_ROW_CLASS,
        active ? "bg-primary/20 text-primary" : "text-foreground/80 hover:bg-secondary",
      )}
    >
      <Icon className="h-[var(--nav-icon)] w-[var(--nav-icon)] shrink-0" />
      <span className="sl-sidebar-label min-w-0 flex-1 truncate whitespace-nowrap">{label}</span>
    </Link>
  );
  return rail ? <RailTip label={label} enabled>{link}</RailTip> : link;
}
