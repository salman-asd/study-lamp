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
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConnectivity } from "@/hooks/useConnectivity";
import { useQuickActions } from "./QuickActions";
import { cn } from "@/lib/utils";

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
  const open = React.useCallback(() => {
    if (!openState && typeof window !== "undefined") {
      window.history.pushState({ ...window.history.state, slCreateSheet: true }, "");
    }
    setOpenState(true);
  }, [openState]);
  const close = React.useCallback(() => setOpenState(false), []);
  const value = React.useMemo(() => ({ open, close, openState }), [open, close, openState]);
  return (
    <CreateSheetContext.Provider value={value}>
      {children}
      <CreateSheet open={openState} onOpenChange={setOpenState} />
    </CreateSheetContext.Provider>
  );
}

export function useCreateSheet(): CreateSheetContextValue {
  return React.useContext(CreateSheetContext);
}

interface CreateSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateSheet({ open, onOpenChange }: CreateSheetProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { isOnline } = useConnectivity();
  const quick = useQuickActions();

  React.useEffect(() => {
    if (!open) return;
    const onPop = () => onOpenChange(false);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open, onOpenChange]);

  const changeOpen = (next: boolean) => {
    if (next) {
      window.history.pushState({ ...window.history.state, slCreateSheet: true }, "");
      onOpenChange(true);
      return;
    }
    if (window.history.state?.slCreateSheet) window.history.back();
    else onOpenChange(false);
  };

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

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        hideClose
        className="bottom-0 top-auto left-0 w-full max-w-none translate-x-0 translate-y-0 rounded-b-none rounded-t-2xl pb-[calc(1rem+env(safe-area-inset-bottom))] md:hidden"
      >
        <DialogHeader><DialogTitle>Create</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-1">
          {unique.map((action) => {
            const Icon = action.icon;
            const content = (
              <>
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{action.label}</span>
                {action.disabled && <span className="ml-auto text-xs text-muted-foreground">Offline</span>}
              </>
            );
            return action.disabled ? (
              <button
                key={action.key}
                type="button"
                disabled
                aria-disabled="true"
                className="flex min-h-12 items-center gap-3 rounded-md px-3 text-left text-[var(--nav-text)] font-medium opacity-50"
              >
                {content}
              </button>
            ) : (
              <button
                key={action.key}
                type="button"
                onClick={action.onSelect}
                className={cn("flex min-h-12 items-center gap-3 rounded-md px-3 text-left text-[var(--nav-text)] font-medium transition-colors hover:bg-secondary active:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
              >
                {content}
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
