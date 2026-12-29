"use client";

import {
  Bookmark,
  BookOpenCheck,
  CalendarRange,
  Compass,
  Database,
  DatabaseBackup,
  FileText,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  Library,
  ListVideo,
  NotebookPen,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Target,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  /** Guided-tour anchor id (`data-tour`). */
  tour?: string;
  /** Extra route prefixes that mark this item active. */
  aliases?: readonly string[];
  /** Only shown to admins. */
  adminOnly?: boolean;
}

export interface AdminNavGroup {
  section: string;
  items: NavItem[];
}

/** The six phone bottom-bar destinations, in bar order. */
const BOTTOM_NAV_HREFS = ["/dashboard", "/playlists", "/library", "/study-materials", "/notes", "/bookmarks"] as const;

/**
 * Check whether a pathname is active for a nav href.
 * Exact match, a nested route under the item, or one of its aliases.
 * `/admin` and `/settings` are index pages, so their sub-routes do not mark them active.
 */
export function isNavActive(pathname: string, href: string, aliases: readonly string[] = []): boolean {
  if (pathname === href) return true;
  if (href !== "/admin" && href !== "/settings" && pathname.startsWith(href + "/")) return true;
  return aliases.some((alias) => pathname === alias || pathname.startsWith(alias + "/"));
}

/** Full student navigation list. */
export const studentNav: NavItem[] = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard, tour: "nav-home" },
  { href: "/playlists", label: "Playlists", icon: ListVideo, tour: "nav-playlists" },
  { href: "/library", label: "Library", icon: Library, tour: "nav-library" },
  { href: "/bookmarks", label: "Bookmarks", icon: Bookmark, tour: "nav-saved" },
  { href: "/study-materials", label: "Study Materials", shortLabel: "Materials", icon: FileText },
  { href: "/notes", label: "Note", shortLabel: "Notes", icon: NotebookPen, tour: "nav-notes" },
  { href: "/shared", label: "Shared", icon: Share2 },
  { href: "/learning", label: "My Learning", icon: GraduationCap, tour: "nav-continue" },
  { href: "/goals", label: "Goals", icon: Target, tour: "nav-goals" },
  { href: "/roadmap", label: "Roadmap", icon: BookOpenCheck, tour: "nav-roadmap" },
];

/** The six phone bottom-bar destinations, in bar order rather than sidebar order. */
export const bottomNavItems: NavItem[] = BOTTOM_NAV_HREFS.flatMap((href) => {
  const item = studentNav.find((entry) => entry.href === href);
  return item ? [item] : [];
});

export function isBottomNavItem(href: string): boolean {
  return (BOTTOM_NAV_HREFS as readonly string[]).includes(href);
}

/** Settings submenu items (the admin-only one is filtered in the Sidebar). */
export const settingsNav: NavItem[] = [
  { href: "/settings", label: "General", icon: SlidersHorizontal, aliases: ["/settings/general", "/settings/ai"] },
  { href: "/settings/interests", label: "Interests", icon: Compass },
  { href: "/settings/categories", label: "Categories", icon: FolderKanban },
  { href: "/settings/google", label: "Google", icon: CalendarRange, aliases: ["/settings/drive"] },
  { href: "/settings/backup", label: "Backups", icon: DatabaseBackup },
  { href: "/settings/storage", label: "Storage", icon: Database },
  { href: "/settings/tags", label: "Tags", icon: Tags, adminOnly: true },
];

/** Admin navigation groups. */
export const adminNav: AdminNavGroup[] = [
  {
    section: "Admin Dashboard",
    items: [
      { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/admin", label: "All Users", icon: Users, aliases: ["/admin/users"] },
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

/** All navigation items (used for active state on the mobile drawer). */
export const allNavItems: NavItem[] = [
  ...studentNav,
  ...settingsNav,
  ...adminNav.flatMap((group) => group.items),
];

/**
 * Student items for the phone drawer. When the bottom bar is on screen the
 * six bar items are omitted, so nothing appears twice.
 */
export function drawerStudentNav(bottomBarVisible: boolean): NavItem[] {
  if (!bottomBarVisible) return studentNav;
  return studentNav.filter((item) => !isBottomNavItem(item.href));
}
