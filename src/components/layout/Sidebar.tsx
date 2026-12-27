"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, ListVideo, Library, GraduationCap, BookOpenCheck, Share2,
  ShieldCheck, Users, FolderKanban, Tags, Target, Compass, X, Settings, ChevronDown, Sparkles,
  FileText, DatabaseBackup, CalendarRange, Database, SlidersHorizontal, NotebookPen, Bookmark,
  PanelLeftClose, PanelLeftOpen, type LucideIcon,
} from "lucide-react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth/AuthProvider";
import { SidebarFooter } from "./SidebarFooter";

const studentNav = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard, tour: "nav-home" },
  { href: "/playlists", label: "Playlists", icon: ListVideo, tour: "nav-playlists" },
  { href: "/library", label: "Library", icon: Library, tour: "nav-library" },
  { href: "/study-materials", label: "Study Materials", icon: FileText },
  { href: "/notes", label: "Note", icon: NotebookPen, tour: "nav-notes" },
  { href: "/shared", label: "Shared", icon: Share2 },
  { href: "/learning", label: "My Learning", icon: GraduationCap, tour: "nav-continue" },
  { href: "/goals", label: "Goals", icon: Target, tour: "nav-goals" },
  { href: "/roadmap", label: "Roadmap", icon: BookOpenCheck, tour: "nav-roadmap" },
  { href: "/bookmarks", label: "Bookmarks", icon: Bookmark, tour: "nav-saved" },
];

const adminNav = [
  {
    section: "Admin Dashboard",
    items: [
      { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/admin", label: "All Users", icon: Users },
    ],
  },
  {
    section: "Content",
    items: [
      { href: "/admin/playlists", label: "Playlists", icon: FolderKanban },
      { href: "/admin/categories", label: "Categories & Tags", icon: Tags },
    ],
  },
  {
    section: "Management",
    items: [
      { href: "/admin/ai-settings", label: "Default AI Connection", icon: Sparkles },
    ],
  },
];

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
  const settingsActive = pathname === "/settings" || pathname.startsWith("/settings/");
  const [settingsOpen, setSettingsOpen] = React.useState(settingsActive);
  // Width animation is switched on after the first paint so a saved "collapsed" state does not animate on load.
  const [animate, setAnimate] = React.useState(false);
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const renderContent = (rail: boolean, showClose: boolean) => (
    <div className="flex h-full min-h-0 flex-col">
    <div className={cn("flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden py-3", rail ? "items-stretch px-2" : "px-2")}>
      {rail ? (
        <div className="flex flex-col items-center gap-3">
          <Link href="/dashboard" aria-label="Study Lamp home" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-secondary">
            <BookOpenCheck className="h-6 w-6 text-accent" />
          </Link>
          <RailTip label={`Expand sidebar (${SIDEBAR_SHORTCUT_LABEL})`} enabled>
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label="Expand sidebar"
              aria-expanded={false}
              aria-controls="app-sidebar"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </RailTip>
        </div>
      ) : (
        <div className={cn("flex items-center justify-between gap-2 px-2", showClose && "pr-10")}>
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2" onClick={onClose}>
            <BookOpenCheck className="h-6 w-6 shrink-0 text-accent" />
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
                className="hidden h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground md:flex"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </RailTip>
          )}
        </div>
      )}

      <nav className="flex flex-col gap-0.5">
        {studentNav.map((item) => (
          <SidebarLink
            key={item.href}
            {...item}
            rail={rail}
            active={pathname === item.href || ((item.href === "/study-materials" || item.href === "/notes" || item.href === "/learning") && pathname.startsWith(item.href + "/"))}
            onClick={onClose}
          />
        ))}
      </nav>

      <div className="border-t border-border pt-3">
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
                "flex h-8 w-full cursor-pointer items-center justify-center rounded-md transition-colors",
                settingsActive ? "bg-primary/20 text-primary" : "text-foreground/80 hover:bg-secondary"
              )}
            >
              <Settings className="h-4 w-4" />
            </button>
          </RailTip>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setSettingsOpen((open) => !open)}
              className={cn(
                "flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 h-[1.875rem] text-(length:--control-text) font-medium transition-colors",
                settingsActive ? "bg-primary/20 text-primary" : "text-foreground/80 hover:bg-secondary"
              )}
              aria-expanded={settingsOpen}
              aria-controls="settings-navigation"
              data-tour="nav-settings"
            >
              <Settings className="h-4 w-4 shrink-0" />
              <span className="flex-1 text-left">Settings</span>
              <ChevronDown className={cn("h-4 w-4 transition-transform", settingsOpen && "rotate-180")} />
            </button>
            {settingsOpen && (
              <div id="settings-navigation" className="ml-4 mt-1 flex flex-col gap-0.5 border-l border-border pl-2">
                <SidebarLink
                  href="/settings"
                  label="General"
                  icon={SlidersHorizontal}
                  active={pathname === "/settings" || pathname.startsWith("/settings/general") || pathname.startsWith("/settings/ai")}
                  onClick={onClose}
                />
                <SidebarLink href="/settings/interests" label="Interests" icon={Compass} active={pathname.startsWith("/settings/interests")} onClick={onClose} />
                <SidebarLink href="/settings/categories" label="Categories" icon={FolderKanban} active={pathname.startsWith("/settings/categories")} onClick={onClose} />
                <SidebarLink href="/settings/google" label="Google" icon={CalendarRange} active={pathname.startsWith("/settings/google") || pathname.startsWith("/settings/drive")} onClick={onClose} />
                <SidebarLink href="/settings/backup" label="Backups" icon={DatabaseBackup} active={pathname.startsWith("/settings/backup")} onClick={onClose} />
                <SidebarLink href="/settings/storage" label="Storage" icon={Database} active={pathname.startsWith("/settings/storage")} onClick={onClose} />
                {isAdmin && (
                  <SidebarLink href="/settings/tags" label="Tags" icon={Tags} active={pathname.startsWith("/settings/tags")} onClick={onClose} />
                )}
              </div>
            )}
          </>
        )}
      </div>

      {isAdmin && (
        <div className="flex flex-col gap-3 border-t border-border pt-3">
          {!rail && (
            <div className="flex items-center gap-2 px-2 text-xs font-semibold uppercase tracking-wide text-accent">
              <ShieldCheck className="h-3.5 w-3.5" /> Admin
            </div>
          )}
          {adminNav.map((group, index) => (
            <div key={group.section} className="flex flex-col gap-0.5">
              {rail ? (
                index > 0 && <div className="mx-2 mb-1 border-t border-border/60" />
              ) : (
                <div className="px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {group.section}
                </div>
              )}
              {group.items.map((item) => (
                <SidebarLink key={item.href} {...item} rail={rail} active={pathname === item.href || pathname.startsWith(item.href + "/")} onClick={onClose} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
    <SidebarFooter rail={rail} mobile={showClose} />
    </div>
  );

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
          animate && "transition-[width] duration-200 ease-out motion-reduce:transition-none",
          collapsed ? "w-14" : "w-56"
        )}
      >
        {renderContent(collapsed, false)}
      </aside>

      {/* Mobile drawer: always expanded */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 cursor-pointer bg-black/50 motion-safe:animate-in motion-safe:fade-in" onClick={onClose} />
          <div className="absolute left-0 top-0 flex h-dvh w-72 max-w-[85vw] flex-col overflow-hidden rounded-r-2xl border-r border-border bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-xl motion-safe:animate-in motion-safe:slide-in-from-left motion-safe:duration-200">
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
      className={cn(
        "flex shrink-0 items-center rounded-md text-(length:--control-text) font-medium transition-colors",
        rail ? "h-8 w-full justify-center" : "h-[1.875rem] gap-2.5 px-2.5",
        active ? "bg-primary/20 text-primary" : "text-foreground/80 hover:bg-secondary"
      )}
    >
      <Icon className={cn("shrink-0", rail ? "h-[18px] w-[18px]" : "h-4 w-4")} />
      {!rail && <span className="truncate">{label}</span>}
    </Link>
  );
  return rail ? <RailTip label={label} enabled>{link}</RailTip> : link;
}
