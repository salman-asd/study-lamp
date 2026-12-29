"use client";

import * as React from "react";
import { VideoThumbnail } from "@/components/video/VideoThumbnail";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addPersonalVideo, addStandaloneVideo, createPersonalPlaylist, findDuplicatePersonalVideoUrl } from "@/lib/firestore/personalPlaylists";
import { isShareSyncError, syncShareChecked } from "@/lib/firestore/shares";
import { ShareSyncNotice } from "@/components/share/ShareSyncNotice";
import { fallbackTitleFromVideoUrl, fetchVideoMetadata, type VideoMetadata } from "@/lib/video-metadata";
import { detectVideoProvider, extractExternalVideoId, normalizeVideoUrl, validateVideoUrl } from "@/lib/video-platforms";
import { useConnectivity } from "@/hooks/useConnectivity";
import { OfflineGuard } from "@/components/pwa/OfflineGuard";
import type { PersonalPlaylist } from "@/types";
import { formatDuration } from "@/lib/utils";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/AuthProvider";
import { DriveImportPanel } from "@/components/drive/DriveImportPanel";
import { Check, ChevronsUpDown, Plus } from "lucide-react";

export function QuickAddVideoDialog({
  ownerId, playlists, initialPlaylistId, open, onOpenChange, onSaved,
}: {
  ownerId: string;
  playlists: PersonalPlaylist[];
  initialPlaylistId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}) {
  const { user } = useAuth();
  const { isOnline } = useConnectivity();
  const playlistPickerRef = React.useRef<HTMLDivElement>(null);
  const [playlistId, setPlaylistId] = React.useState(initialPlaylistId || "");
  const [newUrl, setNewUrl] = React.useState("");
  const [newTitle, setNewTitle] = React.useState("");
  const [newThumb, setNewThumb] = React.useState("");
  const [newDescription, setNewDescription] = React.useState("");
  const [metadataPreview, setMetadataPreview] = React.useState<VideoMetadata | null>(null);
  const [urlStatus, setUrlStatus] = React.useState<"idle" | "checking" | "valid" | "manual">("idle");
  const [urlError, setUrlError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [syncFailedPlaylistId, setSyncFailedPlaylistId] = React.useState<string | null>(null);
  const [retryingSync, setRetryingSync] = React.useState(false);
  const [playlistQuery, setPlaylistQuery] = React.useState("");
  const [selectOpen, setSelectOpen] = React.useState(false);
  const [createPlaylistOpen, setCreatePlaylistOpen] = React.useState(false);
  const [newPlaylistName, setNewPlaylistName] = React.useState("");
  const [creatingPlaylist, setCreatingPlaylist] = React.useState(false);
  // Playlists created from this dialog; merged in until the parent reloads.
  const [createdPlaylists, setCreatedPlaylists] = React.useState<PersonalPlaylist[]>([]);

  React.useEffect(() => {
    function closeOnOutsidePointer(event: PointerEvent) {
      if (!playlistPickerRef.current?.contains(event.target as Node)) setSelectOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, []);

  React.useEffect(() => {
    let active = true;
    if (!newUrl.trim()) {
      setMetadataPreview(null); setUrlStatus("idle"); setUrlError(null); return;
    }
    const candidate = newUrl.trim();
    const provider = detectVideoProvider(candidate);
    if (!provider || !validateVideoUrl(candidate)) {
      setMetadataPreview(null); setUrlStatus("idle"); setUrlError("That URL is not valid for a supported video platform."); return;
    }
    if (!isOnline) {
      setMetadataPreview(null);
      setUrlStatus("manual");
      setUrlError("Offline — using site host as title. You can rename it anytime.");
      setNewTitle((current) => current || fallbackTitleFromVideoUrl(candidate));
      return;
    }
    setUrlStatus("checking"); setUrlError(null);
    Promise.resolve(user?.getIdToken?.()).catch(() => null)
      .then((idToken) => fetchVideoMetadata(candidate, { idToken }))
      .then((meta) => {
        if (!active) return;
        if (!meta) { setUrlStatus("manual"); setUrlError("Metadata unavailable; you can still save manually."); return; }
        setMetadataPreview(meta); setUrlStatus("valid");
        setNewTitle((current) => current || meta.title);
        setNewThumb((current) => current || meta.thumbnailUrl || "");
        setNewDescription((current) => current || meta.description || "");

        // oEmbed never returns a duration for YouTube; only the server-side
        // lookup does. Fetched separately so it never delays the preview, and
        // any failure simply leaves the duration blank.
        if (meta.durationSeconds == null && (meta.platform === "youtube" || meta.platform === "youtube-shorts")) {
          const ytId = extractExternalVideoId(candidate);
          if (ytId) {
            Promise.resolve(user?.getIdToken?.())
              .catch(() => null)
              .then((token) =>
                fetch(`/api/youtube-duration?ids=${encodeURIComponent(ytId)}`, {
                  headers: token ? { Authorization: `Bearer ${token}` } : {},
                }).then((res) => (res.ok ? res.json() : null))
              )
              .then((data: { durations?: Record<string, number> } | null) => {
                const seconds = data?.durations?.[ytId];
                if (active && typeof seconds === "number" && seconds > 0) {
                  setMetadataPreview((current) => (current ? { ...current, durationSeconds: seconds } : current));
                }
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => { if (active) { setUrlStatus("manual"); setUrlError("Metadata unavailable; you can still save manually."); } });
    return () => { active = false; };
  }, [newUrl, user, isOnline]);

  function reset() {
    setPlaylistId(""); setPlaylistQuery(""); setSelectOpen(false); setNewUrl(""); setNewTitle(""); setNewThumb(""); setNewDescription("");
    setCreatePlaylistOpen(false); setNewPlaylistName(""); setMetadataPreview(null); setUrlStatus("idle"); setUrlError(null); setSaving(false);
    setSyncFailedPlaylistId(null); setRetryingSync(false);
  }

  async function handleRetrySync() {
    if (!syncFailedPlaylistId) return;
    setRetryingSync(true);
    try {
      await syncShareChecked(ownerId, syncFailedPlaylistId);
      setSyncFailedPlaylistId(null);
      toast.success("Shared copy updated");
    } catch (error: unknown) {
      if (!isShareSyncError(error)) toast.error("Couldn't update the shared copy. Try again.");
    } finally {
      setRetryingSync(false);
    }
  }

  const allPlaylists = React.useMemo(() => {
    const known = new Set(playlists.map((playlist) => playlist.id));
    return [...playlists, ...createdPlaylists.filter((playlist) => !known.has(playlist.id))];
  }, [playlists, createdPlaylists]);

  const visiblePlaylists = allPlaylists.filter((playlist) =>
    !playlist.isUnsorted && playlist.title.toLowerCase().includes(playlistQuery.trim().toLowerCase())
  );
  const selectedPlaylist = allPlaylists.find((playlist) => playlist.id === playlistId);
  const trimmedNewPlaylistName = newPlaylistName.trim();
  const duplicateNewPlaylistName = trimmedNewPlaylistName.length > 0 && allPlaylists.some((playlist) =>
    !playlist.isUnsorted && playlist.title.trim().toLowerCase() === trimmedNewPlaylistName.toLowerCase()
  );

  function selectPlaylist(id: string) {
    setPlaylistId(id);
    setPlaylistQuery("");
    setCreatePlaylistOpen(false);
    setNewPlaylistName("");
    setSelectOpen(false);
  }

  function openCreatePlaylist() {
    setNewPlaylistName(playlistQuery.trim());
    setPlaylistQuery("");
    setSelectOpen(false);
    setCreatePlaylistOpen(true);
  }

  async function handleCreatePlaylist() {
    if (!trimmedNewPlaylistName || trimmedNewPlaylistName.length > 120 || duplicateNewPlaylistName || creatingPlaylist) return;
    setCreatingPlaylist(true);
    try {
      const id = await createPersonalPlaylist(ownerId, trimmedNewPlaylistName);
      const createdPlaylist: PersonalPlaylist = {
        id,
        ownerId,
        title: trimmedNewPlaylistName,
        videoCount: 0,
        createdAt: null,
        updatedAt: null,
      };
      setCreatedPlaylists((current) => [...current.filter((playlist) => playlist.id !== id), createdPlaylist]);
      setPlaylistId(id);
      setCreatePlaylistOpen(false);
      setNewPlaylistName("");
      onSaved?.();
      toast.success(`Playlist "${trimmedNewPlaylistName}" created and selected`);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Couldn't create the playlist.");
    } finally {
      setCreatingPlaylist(false);
    }
  }

  async function handleSave() {
    const candidate = newUrl.trim();
    if (!candidate || !validateVideoUrl(candidate)) { setUrlError("Paste a valid supported video URL first."); return; }
    const normalized = normalizeVideoUrl(candidate) ?? {
      canonicalUrl: candidate, externalVideoId: extractExternalVideoId(candidate),
      platform: detectVideoProvider(candidate)?.platform || "generic",
    };
    const data = {
      title: newTitle.trim() || metadataPreview?.title || "Untitled video",
      videoUrl: metadataPreview?.canonicalUrl || normalized.canonicalUrl || candidate,
      youtubeVideoId: normalized.platform === "youtube" || normalized.platform === "youtube-shorts" ? normalized.externalVideoId : null,
      thumbnailUrl: newThumb.trim() || metadataPreview?.thumbnailUrl || "",
      durationSeconds: metadataPreview?.durationSeconds ?? undefined,
      description: newDescription.trim() || metadataPreview?.description || null,
      creator: metadataPreview?.creator || null,
      publishedAt: metadataPreview?.publishedAt || null,
      platform: normalized.platform,
    } as Parameters<typeof addPersonalVideo>[2];

    setSaving(true);
    setSyncFailedPlaylistId(null);
    try {
      if (playlistId) {
        if (await findDuplicatePersonalVideoUrl(ownerId, playlistId, data.videoUrl)) {
          setUrlError("This video is already in that playlist."); return;
        }
        await addPersonalVideo(ownerId, playlistId, data);
      } else {
        await addStandaloneVideo(ownerId, data);
      }
      toast.success(playlistId ? "Video added" : "Video saved to Unsorted");
      reset(); onOpenChange(false); onSaved?.();
    } catch (error: unknown) {
      if (isShareSyncError(error)) {
        // The video write committed; only the shared copy failed to refresh.
        toast.success(playlistId ? "Video added" : "Video saved to Unsorted");
        reset();
        setSyncFailedPlaylistId(error.playlistId || playlistId || null);
        onSaved?.();
      } else {
        setUrlError(error instanceof Error ? error.message : "Unable to save this video.");
      }
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) reset(); onOpenChange(next); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>Add Video</DialogTitle></DialogHeader>
        <div className="space-y-1.5">
          <Label id="save-video-playlist-label">Playlist (optional)</Label>
          <div
            ref={playlistPickerRef}
            className="relative"
            onKeyDown={(event) => {
              if (event.key === "Escape" && selectOpen) {
                event.preventDefault();
                event.stopPropagation();
                setSelectOpen(false);
              }
            }}
          >
            <Button
              type="button"
              variant="outline"
              role="combobox"
              aria-haspopup="listbox"
              aria-expanded={selectOpen}
              aria-controls="save-video-playlist-options"
              aria-labelledby="save-video-playlist-label"
              className="w-full justify-between"
              onClick={() => setSelectOpen((open) => !open)}
            >
              <span className="truncate">{selectedPlaylist?.title || "Unsorted"}</span>
              <ChevronsUpDown className="h-4 w-4 opacity-50" aria-hidden="true" />
            </Button>
            {selectOpen && (
              <div className="absolute left-0 right-0 top-full z-[60] mt-1 overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md">
                <div className="border-b border-border p-2">
                  <Input
                    value={playlistQuery}
                    onChange={(event) => setPlaylistQuery(event.target.value)}
                    placeholder="Search playlists..."
                    aria-label="Search playlists"
                  />
                </div>
                <div id="save-video-playlist-options" role="listbox" aria-label="Playlists" className="max-h-60 overflow-y-auto p-1">
                  <button
                    type="button"
                    role="option"
                    aria-selected={!playlistId}
                    onClick={() => selectPlaylist("")}
                    className={`flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-sm transition-colors ${!playlistId ? "bg-secondary" : "hover:bg-secondary"}`}
                  >
                    Unsorted
                    {!playlistId && <Check className="h-4 w-4" aria-hidden="true" />}
                  </button>
                  {visiblePlaylists.map((playlist) => (
                    <button
                      key={playlist.id}
                      type="button"
                      role="option"
                      aria-selected={playlistId === playlist.id}
                      onClick={() => selectPlaylist(playlist.id)}
                      className={`flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-sm transition-colors ${playlistId === playlist.id ? "bg-secondary" : "hover:bg-secondary"}`}
                    >
                      <span className="truncate">{playlist.title}</span>
                      {playlistId === playlist.id && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                    </button>
                  ))}
                  {visiblePlaylists.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">No playlists found.</p>}
                </div>
                <div className="border-t border-border p-1">
                  <button
                    type="button"
                    onClick={openCreatePlaylist}
                    className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left text-sm font-medium text-primary transition-colors hover:bg-secondary"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Create new playlist
                  </button>
                </div>
              </div>
            )}
          </div>
          {createPlaylistOpen && (
            <div className="space-y-2 rounded-md border border-border p-3">
              <div className="space-y-1.5">
                <Label htmlFor="save-video-new-playlist-name">New playlist name</Label>
                <Input
                  id="save-video-new-playlist-name"
                  value={newPlaylistName}
                  onChange={(event) => setNewPlaylistName(event.target.value)}
                  maxLength={120}
                  placeholder="e.g. Study resources"
                />
              </div>
              {duplicateNewPlaylistName && (
                <p className="text-xs text-destructive" role="status">A playlist with this name already exists. Select it from the list.</p>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setCreatePlaylistOpen(false)} disabled={creatingPlaylist}>Cancel</Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleCreatePlaylist}
                  disabled={!trimmedNewPlaylistName || trimmedNewPlaylistName.length > 120 || duplicateNewPlaylistName}
                  loading={creatingPlaylist}
                  loadingText="Creating..."
                >
                  Create playlist
                </Button>
              </div>
            </div>
          )}
        </div>

        <Tabs defaultValue="link" className="mt-2">
          <TabsList>
            <TabsTrigger value="link">Link</TabsTrigger>
            <TabsTrigger value="drive">Google Drive</TabsTrigger>
          </TabsList>
          <TabsContent value="link">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Video URL</Label>
            <Input value={newUrl} onChange={(event) => setNewUrl(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
            {urlStatus === "checking" && <p className="text-xs text-muted-foreground">Checking this video...</p>}
            {urlStatus === "valid" && <p className="text-xs text-emerald-600">Metadata detected successfully.</p>}
            {urlStatus === "manual" && <p className="text-xs text-amber-600">Metadata unavailable; you can still save manually.</p>}
            {urlError && <p className="text-xs text-destructive">{urlError}</p>}
          </div>
          {metadataPreview && <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm"><div className="flex gap-3">{metadataPreview.thumbnailUrl && <div className="relative h-20 w-32 shrink-0 overflow-hidden rounded-md"><VideoThumbnail src={metadataPreview.thumbnailUrl} alt={metadataPreview.title} videoUrl={metadataPreview.canonicalUrl} sizes="128px" /></div>}<div className="min-w-0 space-y-1"><p className="font-medium">{metadataPreview.title}</p>{metadataPreview.creator && <p className="text-xs text-muted-foreground">By {metadataPreview.creator}</p>}{metadataPreview.durationSeconds && <p className="text-xs text-muted-foreground">Duration: {formatDuration(metadataPreview.durationSeconds)}</p>}</div></div></div>}
          <div className="space-y-1.5"><Label>Title</Label><Input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="Video title" /></div>
          <div className="space-y-1.5"><Label>Thumbnail URL</Label><Input value={newThumb} onChange={(event) => setNewThumb(event.target.value)} placeholder="https://..." /></div>
          <div className="space-y-1.5"><Label>Description (optional)</Label><textarea value={newDescription} onChange={(event) => setNewDescription(event.target.value)} className="min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm" /></div>
        </div>
          </TabsContent>
          <TabsContent value="drive">
            {isOnline ? (
              <DriveImportPanel
                playlistId={playlistId || undefined}
                accept="video/*"
                onImported={() => { reset(); onOpenChange(false); onSaved?.(); }}
              />
            ) : (
              <div className="space-y-2 rounded-md border border-border p-4 text-sm text-muted-foreground">
                <p>Google Drive import needs an internet connection.</p>
                <OfflineGuard reason="Importing from Google Drive needs an internet connection">
                  <Button type="button" size="sm" variant="outline">Choose from Drive</Button>
                </OfflineGuard>
              </div>
            )}
          </TabsContent>
        </Tabs>
        {syncFailedPlaylistId && (
          <ShareSyncNotice onRetry={handleRetrySync} retrying={retryingSync} />
        )}
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={handleSave} disabled={saving || urlStatus === "checking" || !newUrl.trim()}>{saving ? "Adding..." : "Add video"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
