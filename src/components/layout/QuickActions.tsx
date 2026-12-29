"use client";

import * as React from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { QuickAddVideoDialog } from "@/components/video/QuickAddVideoDialog";
import { QuickAddPlaylistDialog } from "@/components/video/QuickAddPlaylistDialog";
import { useShortcutHandler } from "@/components/shortcuts/ShortcutsProvider";
import { listPersonalPlaylists } from "@/lib/firestore/personalPlaylists";
import type { PersonalPlaylist } from "@/types";
import { usePathname } from "next/navigation";

interface QuickActionsValue {
  openAddVideo: () => void;
  openAddPlaylist: () => void;
}

const QuickActionsContext = React.createContext<QuickActionsValue>({
  openAddVideo: () => undefined,
  openAddPlaylist: () => undefined,
});

export function useQuickActions(): QuickActionsValue {
  return React.useContext(QuickActionsContext);
}

/** No visible UI: keeps the A (save video) and C (new playlist) shortcuts working without the header. */
export function QuickActions({ children }: { children?: React.ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const uid = user?.uid;
  const [videoOpen, setVideoOpen] = React.useState(false);
  const [playlistOpen, setPlaylistOpen] = React.useState(false);
  const [playlists, setPlaylists] = React.useState<PersonalPlaylist[]>([]);

  const loadPlaylists = React.useCallback(async () => {
    if (!uid) return;
    setPlaylists(await listPersonalPlaylists(uid).catch(() => [] as PersonalPlaylist[]));
  }, [uid]);

  const openAddVideo = React.useCallback(() => {
    if (!uid) return;
    void loadPlaylists().then(() => setVideoOpen(true));
  }, [loadPlaylists, uid]);
  const openAddPlaylist = React.useCallback(() => {
    if (uid) setPlaylistOpen(true);
  }, [uid]);

  useShortcutHandler("app.addVideo", uid ? openAddVideo : null);
  useShortcutHandler("app.addPlaylist", uid ? openAddPlaylist : null);

  const value = React.useMemo(() => ({ openAddVideo, openAddPlaylist }), [openAddVideo, openAddPlaylist]);

  return (
    <QuickActionsContext.Provider value={value}>
      {children}
      {uid && (
        <>
          <QuickAddVideoDialog
            key={pathname}
            ownerId={uid}
            playlists={playlists}
            initialPlaylistId={
              /^\/playlists\/[^/]+(?:\/[^/]+)?$/.test(pathname) && !pathname.startsWith("/playlists/import")
                ? pathname.split("/")[2]
                : undefined
            }
            open={videoOpen}
            onOpenChange={setVideoOpen}
            onSaved={() => { void loadPlaylists(); window.dispatchEvent(new Event("sl:content-created")); }}
          />
          <QuickAddPlaylistDialog
            ownerId={uid}
            open={playlistOpen}
            onOpenChange={setPlaylistOpen}
            onCreated={() => { void loadPlaylists(); window.dispatchEvent(new Event("sl:content-created")); }}
          />
        </>
      )}
    </QuickActionsContext.Provider>
  );
}
