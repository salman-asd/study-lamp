"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bell, ChevronsUpDown, Compass, Download, Keyboard, KeyRound, LogOut, RotateCcw, Settings, User as UserIcon } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/components/auth/AuthProvider";
import { ChangePasswordDialog } from "@/components/auth/ChangePasswordDialog";
import { SyncStatusChip } from "@/components/pwa/SyncStatusChip";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { useShortcuts } from "@/components/shortcuts/ShortcutsProvider";
import { useTour } from "@/components/tour/TourProvider";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { countUnreadNotifications, listNotifications, markAllNotificationsRead, markNotificationRead } from "@/lib/firestore/notifications";
import { formatUnreadBadge, recentNotifications, relativeTimeLabel } from "@/lib/notificationUtils";
import { shouldShowHeaderInstallOption } from "@/lib/pwa";
import { tourForPath } from "@/lib/tour/tours";
import { cn } from "@/lib/utils";
import type { AppNotification } from "@/types";
import { useAppChrome } from "./AppChromeContext";

const footerRow = "flex min-h-[var(--nav-row)] w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-(length:--nav-text) font-medium leading-[var(--nav-line)] text-foreground/80 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary";

/** Everything the old header held (except search and the add/import actions), pinned to the sidebar bottom. */
export function SidebarFooter({ rail, mobile }: { rail: boolean; mobile: boolean }) {
  const { user, profile, logout, isAdmin, hasPasswordProvider } = useAuth();
  const [changePasswordOpen, setChangePasswordOpen] = React.useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const { startTour, resetAll } = useTour();
  const pageTour = tourForPath(pathname);
  const { openHelp } = useShortcuts();
  const { setMenuAttention } = useAppChrome();
  const pwa = usePwaInstall();
  const side = mobile ? "top" : "right";
  const [notifications, setNotifications] = React.useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [notificationsBusy, setNotificationsBusy] = React.useState(false);
  const uid = user?.uid;

  // Lightweight on-load query (no live listener, matching the free-tier
  // convention used by the rest of this app). The unread count is a separate
  // aggregation-style query so the badge stays correct even when older unread
  // notifications fall outside the fetched window.
  const refreshNotifications = React.useCallback(async () => {
    if (!uid) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    const [items, unread] = await Promise.all([
      listNotifications(uid).catch(() => [] as AppNotification[]),
      countUnreadNotifications(uid),
    ]);
    setNotifications(items);
    setUnreadCount(unread);
  }, [uid]);

  React.useEffect(() => {
    void refreshNotifications();
  }, [refreshNotifications]);

  async function handleNotificationClick(notification: AppNotification) {
    if (!uid) return;
    if (notification.read) return;

    // Optimistic: the badge should clear the instant it's clicked, not after
    // a round trip. Reverting on failure keeps it honest if the write fails.
    setNotifications((prev) => prev.map((n) => (n.id === notification.id ? { ...n, read: true } : n)));
    setUnreadCount((count) => Math.max(0, count - 1));
    try {
      await markNotificationRead(uid, notification.id);
    } catch {
      setNotifications((prev) => prev.map((n) => (n.id === notification.id ? { ...n, read: false } : n)));
      setUnreadCount((count) => count + 1);
    }
  }

  async function handleNotificationNavigate(notification: AppNotification) {
    await handleNotificationClick(notification);
    if (notification.linkHref) router.push(notification.linkHref);
  }

  async function handleMarkAllRead() {
    if (!uid || unreadCount === 0) return;
    setNotificationsBusy(true);
    const previous = notifications;
    setNotifications((prev) => prev.map((n) => (n.read ? n : { ...n, read: true })));
    setUnreadCount(0);
    try {
      await markAllNotificationsRead(uid);
      await refreshNotifications();
    } catch {
      setNotifications(previous);
      await refreshNotifications();
    } finally {
      setNotificationsBusy(false);
    }
  }

  const recent = React.useMemo(() => recentNotifications(notifications), [notifications]);

  async function handleLogout() {
    const signedOut = await logout();
    if (!signedOut) return;
    router.push("/login");
    toast.success("Logged out");
  }


  React.useEffect(() => { setMenuAttention(unreadCount > 0); }, [unreadCount, setMenuAttention]);

  const initials = (profile?.displayName || profile?.email || "?").slice(0, 2).toUpperCase();

  return (
    <div className={cn("flex shrink-0 flex-col gap-1 border-t border-border p-2", rail && "items-center")}>
      <div className={cn("flex", rail ? "justify-center" : "px-0.5")}>
        <SyncStatusChip compact={rail} />
      </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={cn(footerRow, rail && "w-[var(--nav-row)] justify-center px-0")} data-tour="header-bell" title={rail ? "Notifications" : undefined}
              aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}>
              <span className="relative flex shrink-0">
                <Bell className="h-[var(--nav-icon)] w-[var(--nav-icon)]" />
                {rail && unreadCount > 0 && <span aria-hidden className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-accent" />}
              </span>
              {!rail && <span className="truncate">Notifications</span>}
              {!rail && unreadCount > 0 && (
                <span className="ml-auto rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-foreground">{formatUnreadBadge(unreadCount)}</span>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side={side} align="end" className="w-80 p-0">
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-sm font-semibold">Notifications</span>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={notificationsBusy}
                  className="text-xs font-medium text-accent hover:underline disabled:opacity-50"
                >
                  {notificationsBusy ? "Marking…" : "Mark all read"}
                </button>
              )}
            </div>
            <DropdownMenuSeparator className="my-0" />
            {recent.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>
            ) : (
              <div className="max-h-96 overflow-y-auto py-1">
                {recent.map((notification) => (
                  <button
                    key={notification.id}
                    type="button"
                    onClick={() => handleNotificationNavigate(notification)}
                    className={cn(
                      "flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-secondary",
                      !notification.read && "bg-accent/5"
                    )}
                  >
                    <span className="flex items-start gap-2">
                      <span
                        className={cn(
                          "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                          notification.read ? "bg-transparent" : "bg-accent"
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-sm", notification.read ? "font-normal" : "font-medium")}>
                          {notification.title}
                        </span>
                        {notification.body && (
                          <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                            {notification.body}
                          </span>
                        )}
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {relativeTimeLabel(notification.createdAt)}
                        </span>
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            <DropdownMenuSeparator className="my-0" />
            <DropdownMenuItem
              onClick={() => router.push("/notifications")}
              className="justify-center px-3 py-2 text-xs font-medium text-accent"
            >
              View all notifications
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className={cn("flex items-center gap-1", rail ? "flex-col" : "w-full")}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={cn(footerRow, "min-w-0 flex-1 px-1.5", rail && "w-[var(--nav-row)] justify-center px-0")} data-tour="header-user" aria-label="Account menu">
              <Avatar className="h-7 w-7 shrink-0"><AvatarFallback className="text-xs">{initials}</AvatarFallback></Avatar>
              {!rail && (
                <>
                  <span className="min-w-0 flex-1 text-left leading-tight">
                    <span className="block truncate">{profile?.displayName || profile?.email}</span>
                    {isAdmin && <span className="block text-xs font-normal text-accent">Admin</span>}
                  </span>
                  <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side={side} align="end">
            <DropdownMenuLabel className="flex flex-col">
              <span className="font-medium text-foreground">{profile?.displayName}</span>
              <span className="font-normal text-muted-foreground">{profile?.email}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => router.push("/notifications")}>
              <Bell className="h-4 w-4" /> Notifications
              {unreadCount > 0 && (
                <span className="ml-auto rounded-full bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-foreground">
                  {formatUnreadBadge(unreadCount)}
                </span>
              )}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push("/dashboard")}>
              <UserIcon className="h-4 w-4" /> My Dashboard
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push("/settings")}>
              <Settings className="h-4 w-4" /> Settings
            </DropdownMenuItem>
            {shouldShowHeaderInstallOption(pwa) && (
              <DropdownMenuItem onSelect={() => { void pwa.promptInstall(); }}>
                <Download className="h-4 w-4" /> Install app
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => { setTimeout(openHelp, 0); }}>
              <Keyboard className="h-4 w-4" /> Keyboard shortcuts
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => startTour("welcome", { force: true })}>
              <Compass className="h-4 w-4" /> Take the welcome tour
            </DropdownMenuItem>
            {pageTour && pageTour.id !== "welcome" && (
              <DropdownMenuItem onClick={() => startTour(pageTour.id, { force: true })}>
                <Compass className="h-4 w-4" /> {pageTour.label}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => { void resetAll().then(() => toast.success("Tours reset — they'll be offered again.")); }}>
              <RotateCcw className="h-4 w-4" /> Replay all tours
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {/* Only email+password accounts have a password to change (Google-only accounts do not). */}
            {hasPasswordProvider && (
              <DropdownMenuItem onSelect={() => { setTimeout(() => setChangePasswordOpen(true), 0); }}>
                <KeyRound className="h-4 w-4" /> Change password
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={handleLogout}>
              <LogOut className="h-4 w-4" /> Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
          <ThemeToggle />
        </div>
      {hasPasswordProvider && <ChangePasswordDialog open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />}
    </div>
  );
}
