"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BookmarkPlus,
  FilePlus2,
  Link2,
  ListPlus,
  NotebookPen,
  Target,
  Upload,
  Youtube,
  type LucideIcon,
} from "lucide-react";
import { useConnectivity } from "@/hooks/useConnectivity";
import { useQuickActions } from "./QuickActions";
import { cn } from "@/lib/utils";

const MENU_ID = "create-menu";
const CLOSE_ANIMATION_MS = 180;

interface CreateSheetContextValue {
  open: () => void;
  close: () => void;
  openState: boolean;
}

const CreateSheetContext = React.createContext<CreateSheetContextValue>({
  open: () => undefined,
  close: () => undefined,
  openState: false,
});

export function CreateSheetProvider({ children }: { children: React.ReactNode }) {
  const [openState, setOpenState] = React.useState(false);
  const openRef = React.useRef(false);
  React.useEffect(() => {
    openRef.current = openState;
  }, [openState]);
  const closingRef = React.useRef(false);

  const open = React.useCallback(() => {
    closingRef.current = false;
    if (typeof window !== "undefined" && !window.history.state?.slCreateSheet) {
      window.history.pushState({ ...window.history.state, slCreateSheet: true }, "");
    }
    openRef.current = true;
    setOpenState(true);
  }, []);

  const close = React.useCallback(() => {
    if (!openRef.current || closingRef.current) return;
    closingRef.current = true;
    if (typeof window !== "undefined" && window.history.state?.slCreateSheet) {
      window.history.back();
    } else {
      openRef.current = false;
      setOpenState(false);
    }
  }, []);

  const value = React.useMemo(() => ({ open, close, openState }), [open, close, openState]);
  return (
    <CreateSheetContext.Provider value={value}>
      {children}
      <CreateSheet open={openState} onOpenChange={setOpenState} onClose={close} />
    </CreateSheetContext.Provider>
  );
}

export function useCreateSheet(): CreateSheetContextValue {
  return React.useContext(CreateSheetContext);
}

interface CreateSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onClose?: () => void;
}

export function CreateSheet({ open, onOpenChange, onClose }: CreateSheetProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { isOnline } = useConnectivity();
  const quick = useQuickActions();
  const menuRef = React.useRef<HTMLDivElement>(null);

  const [rendered, setRendered] = React.useState(open);
  const mounted = open || rendered;

  const requestClose = React.useCallback(() => {
    if (onClose) {
      onClose();
      return;
    }
    if (typeof window !== "undefined" && window.history.state?.slCreateSheet) window.history.back();
    else onOpenChange(false);
  }, [onClose, onOpenChange]);

  React.useEffect(() => {
    if (!open) return;
    const onPop = () => onOpenChange(false);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open, onOpenChange]);

  // Let the chips finish their closing animation before unmounting the menu.
  React.useEffect(() => {
    if (open) {
      if (!rendered) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- keep the menu mounted after closing
        setRendered(true);
      }
      return;
    }
    if (!rendered) return;
    const timer = window.setTimeout(() => setRendered(false), CLOSE_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  // Focus the first available action when the menu opens.
  React.useEffect(() => {
    if (!open || !mounted) return;
    const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    first?.focus({ preventScroll: true });
  }, [open, mounted]);

  // Return focus to + when the menu closes.
  const wasOpenRef = React.useRef(open);
  React.useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!wasOpen || open) return;
    const trigger = document.querySelector<HTMLButtonElement>('[data-tour="bottom-create"]');
    if (trigger && trigger.dataset.chromeHidden !== "true") trigger.focus({ preventScroll: true });
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      requestClose();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (document.querySelector('[data-tour="bottom-create"]')?.contains(target)) return;
      requestClose();
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open, requestClose]);

  const navigate = (href: string) => {
    onOpenChange(false);
    if (window.history.state?.slCreateSheet) {
      window.history.replaceState({ ...window.history.state, slCreateSheet: false }, "");
    }
    router.replace(href);
  };

  const openDialog = (kind: "video" | "playlist") => {
    onOpenChange(false);
    if (window.history.state?.slCreateSheet) {
      window.history.replaceState({ ...window.history.state, slCreateSheet: false }, "");
    }
    window.setTimeout(() => {
      if (kind === "video") quick.openAddVideo();
      else quick.openAddPlaylist();
    }, 0);
  };

  type Action = { key: string; label: string; icon: LucideIcon; disabled?: boolean; onSelect: () => void };
  const addVideo: Action = { key: "video", label: "Add video", icon: Youtube, onSelect: () => openDialog("video") };
  const addPlaylist: Action = { key: "playlist", label: "Create playlist", icon: ListPlus, onSelect: () => openDialog("playlist") };
  const importPlaylist: Action = {
    key: "import-playlist",
    label: "Import playlist",
    icon: Upload,
    disabled: !isOnline,
    onSelect: () => navigate("/playlists/import"),
  };
  const createNote: Action = { key: "note", label: "Create note", icon: NotebookPen, onSelect: () => navigate("/notes?new=1") };
  const addBookmark: Action = { key: "bookmark", label: "Add bookmark", icon: BookmarkPlus, onSelect: () => navigate("/bookmarks?add=1") };
  const addMaterial: Action = {
    key: "material",
    label: "Add study material",
    icon: FilePlus2,
    disabled: !isOnline,
    onSelect: () => navigate("/study-materials?add=1"),
  };
  const addGoal: Action = { key: "goal", label: "Add goal", icon: Target, onSelect: () => navigate("/goals?add=1") };
  const importBookmarks: Action = { key: "import-bookmarks", label: "Import bookmarks", icon: Link2, onSelect: () => navigate("/bookmarks?import=1") };

  let actions: Action[] = [addVideo, addPlaylist, importPlaylist, createNote, addBookmark, addMaterial];
  if (pathname.startsWith("/goals")) actions = [addGoal, ...actions];
  if (pathname.startsWith("/bookmarks")) actions = [addBookmark, importBookmarks, ...actions];
  if (pathname.startsWith("/study-materials")) actions = [addMaterial, ...actions];
  if (pathname.startsWith("/playlists")) actions = [addVideo, addPlaylist, importPlaylist, createNote, addBookmark, addMaterial];

  const unique = actions.filter((action, index) => actions.findIndex((entry) => entry.key === action.key) === index);
  const count = unique.length;
  const closeStep = count > 1 ? 50 / (count - 1) : 0;
  const state = open ? "open" : "closing";

  return (
    <>
      {mounted && (
        <>
          <div
            aria-hidden="true"
            data-state={state}
            onClick={requestClose}
            className="sl-fab-dim fixed inset-0 z-40 bg-black/[0.12] dark:bg-black/25 md:hidden print:hidden"
          />
          <div
            id={MENU_ID}
            ref={menuRef}
            role="menu"
            aria-label="Create"
            data-state={state}
            className="sl-fab-menu fixed bottom-[calc(env(safe-area-inset-bottom)+146px)] right-[14px] z-[46] flex max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-160px)] w-max max-w-[calc(100vw-28px)] flex-col items-end gap-2 overflow-y-auto overscroll-contain md:hidden print:hidden"
          >
            {unique.map((action, index) => {
              const Icon = action.icon;
              const distanceFromButton = count - 1 - index;
              const style = {
                "--open-delay": `${distanceFromButton * 35}ms`,
                "--close-delay": `${index * closeStep}ms`,
              } as React.CSSProperties;
              return (
                <button
                  key={action.key}
                  type="button"
                  role="menuitem"
                  disabled={action.disabled}
                  aria-disabled={action.disabled ? "true" : undefined}
                  onClick={action.onSelect}
                  style={style}
                  className={cn(
                    "sl-fab-option flex min-h-12 shrink-0 items-center gap-3 rounded-full border border-border/70 bg-card py-1.5 pl-2 pr-4 text-left text-sm font-semibold text-card-foreground shadow-[0_8px_18px_-6px_hsl(160_30%_20%/0.18)] transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:bg-secondary",
                    action.disabled && "cursor-not-allowed opacity-55",
                  )}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="whitespace-nowrap">{action.label}</span>
                  {action.disabled && (
                    <span className="ml-1 text-[11px] font-medium text-muted-foreground">Offline</span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
