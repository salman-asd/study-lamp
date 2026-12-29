"use client";

import { Page, PageHeader } from "@/components/layout/PageHeader";
import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  createPersonalPlaylist, listPersonalPlaylists, bulkAddVideosToPersonalPlaylist,
} from "@/lib/firestore/personalPlaylists";
import { isShareSyncError, syncShareChecked } from "@/lib/firestore/shares";
import { ShareSyncNotice } from "@/components/share/ShareSyncNotice";
import { detectExternalPlaylistProvider } from "@/lib/video-platforms/playlist";
import type { PersonalPlaylist, VideoPlatform } from "@/types";
import { ArrowLeft, Youtube, Facebook, Upload, CheckCircle2, Link2 } from "lucide-react";
import { toast } from "sonner";
import { OfflineGuard } from "@/components/pwa/OfflineGuard";
import { useConnectivity } from "@/hooks/useConnectivity";

interface PreviewVideo {
  title: string;
  youtubeVideoId: string | null;
  videoUrl: string;
  thumbnailUrl: string;
  durationSeconds: number | null;
  platform: VideoPlatform;
  order: number;
}

interface ImportPreview {
  provider: "youtube" | "facebook";
  title: string;
  description: string;
  thumbnailUrl: string;
  sourceUrl: string;
  totalVideos: number;
  unavailableCount: number;
  videos: PreviewVideo[];
}

// Adding a new provider (Vimeo showcases, TikTok collections, ...) means:
// registering an ExternalPlaylistProvider in video-platforms/playlist.ts,
// then adding one entry here. Nothing else on this page changes — the
// fetch call, the import logic, and the results UI are all provider-agnostic.
const PROVIDER_UI: Record<"youtube" | "facebook", { label: string; icon: typeof Youtube; placeholder: string }> = {
  youtube: { label: "YouTube playlist", icon: Youtube, placeholder: "https://www.youtube.com/playlist?list=..." },
  facebook: { label: "Facebook collection", icon: Facebook, placeholder: "https://www.facebook.com/PageName/videos/collection/..." },
};

export default function ImportYouTubePlaylistPage() {
  return (
    <RequireAuth>
      <ImportContent />
    </RequireAuth>
  );
}

function ImportContent() {
  const { user } = useAuth();
  const { isOnline } = useConnectivity();
  const searchParams = useSearchParams();
  const [url, setUrl] = React.useState("");
  const [fetching, setFetching] = React.useState(false);
  const [preview, setPreview] = React.useState<ImportPreview | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [playlists, setPlaylists] = React.useState<PersonalPlaylist[]>([]);
  const [targetPlaylistId, setTargetPlaylistId] = React.useState(() => searchParams.get("target") || "");
  const [newPlaylistTitle, setNewPlaylistTitle] = React.useState("");
  const [importing, setImporting] = React.useState(false);
  const [result, setResult] = React.useState<{ imported: number; duplicates: number } | null>(null);
  const [syncFailedPlaylistId, setSyncFailedPlaylistId] = React.useState<string | null>(null);
  const [retryingSync, setRetryingSync] = React.useState(false);

  React.useEffect(() => {
    if (!user?.uid) return;
    listPersonalPlaylists(user.uid).then(setPlaylists).catch(() => setPlaylists([]));
  }, [user?.uid]);

  // Lets other pages hand off into this same import flow instead of
  // building a second importer — e.g. the roadmap page's "Add to my
  // Playlists" button on a suggested playlist (Phase E3) links here with
  // ?url=<playlist url> pre-filled and auto-fetched, so the rest of this
  // page (preview, target-playlist picker, the actual import) is reused
  // verbatim. Runs once on mount only; editing the URL afterward is a
  // normal manual re-fetch via the Fetch button.
  const ranPrefillFetch = React.useRef(false);
  React.useEffect(() => {
    if (ranPrefillFetch.current) return;
    const prefillUrl = searchParams.get("url");
    if (!prefillUrl) return;
    ranPrefillFetch.current = true;
    setUrl(prefillUrl);
    void handleFetch(prefillUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Detected purely to drive the placeholder/icon before the user hits
  // Fetch — the actual provider used for the import comes back from the
  // API response (`data.provider`), which is authoritative.
  const detectedProvider = React.useMemo(() => {
    const trimmed = url.trim();
    if (!trimmed) return null;
    return detectExternalPlaylistProvider(trimmed)?.provider ?? null;
  }, [url]);
  const activeProviderUi = PROVIDER_UI[detectedProvider ?? "youtube"];

  async function handleFetch(urlOverride?: string) {
    setError(null);
    setResult(null);
    const trimmed = (urlOverride ?? url).trim();
    if (!trimmed) {
      setError("Paste a YouTube playlist or Facebook collection URL to continue.");
      return;
    }

    setFetching(true);
    try {
      const idToken = await user?.getIdToken?.();
      const res = await fetch(`/api/external-playlist?url=${encodeURIComponent(trimmed)}`, {
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to fetch playlist");

      const nextPreview: ImportPreview = {
        provider: data.provider === "facebook" ? "facebook" : "youtube",
        title: data.title || "Imported playlist",
        description: data.description || "",
        thumbnailUrl: data.thumbnailUrl || "",
        sourceUrl: data.sourceUrl || trimmed,
        totalVideos: Number(data.totalVideos ?? data.videos?.length ?? 0),
        unavailableCount: Number(data.unavailableCount ?? 0),
        videos: Array.isArray(data.videos) ? data.videos.map((video: {
          title?: string;
          youtubeVideoId?: string | null;
          videoUrl?: string;
          thumbnailUrl?: string;
          durationSeconds?: number | null;
          platform?: string;
          order?: number;
        }) => ({
          title: video.title || "Untitled video",
          youtubeVideoId: video.youtubeVideoId || null,
          videoUrl: video.videoUrl || "",
          thumbnailUrl: video.thumbnailUrl || "",
          durationSeconds: typeof video.durationSeconds === "number" ? video.durationSeconds : null,
          platform: (video.platform || "generic") as VideoPlatform,
          order: video.order ?? 0,
        })) : [],
      };

      setPreview(nextPreview);
      setNewPlaylistTitle(nextPreview.title);
      toast.success(`Found ${nextPreview.videos.length} available videos`);
    } catch (e: unknown) {
      setPreview(null);
      setError(e instanceof Error ? e.message : "Failed to fetch playlist");
    } finally {
      setFetching(false);
    }
  }

  async function handleRetrySync() {
    if (!user || !syncFailedPlaylistId) return;
    setRetryingSync(true);
    try {
      await syncShareChecked(user.uid, syncFailedPlaylistId);
      setSyncFailedPlaylistId(null);
      toast.success("Shared copy updated");
    } catch (error: unknown) {
      if (!isShareSyncError(error)) toast.error("Couldn't update the shared copy. Try again.");
    } finally {
      setRetryingSync(false);
    }
  }

  async function handleImport() {
    if (!user || !preview || preview.videos.length === 0) return;
    setImporting(true);
    setError(null);
    setSyncFailedPlaylistId(null);

    try {
      let playlistId = targetPlaylistId;
      if (!playlistId) {
        const playlistName = newPlaylistTitle.trim() || preview.title.trim() || "Imported Playlist";
        playlistId = await createPersonalPlaylist(user.uid, playlistName, preview.description);
      }

      let committed = false;
      try {
        const imported = await bulkAddVideosToPersonalPlaylist(
          user.uid,
          playlistId,
          preview.videos.map((video) => ({
            title: video.title,
            videoUrl: video.videoUrl,
            youtubeVideoId: video.youtubeVideoId,
            thumbnailUrl: video.thumbnailUrl,
            durationSeconds: video.durationSeconds ?? undefined,
            platform: video.platform,
          }))
        );
        const duplicates = preview.videos.length - imported;

        setResult({ imported, duplicates });
        toast.success(`Imported ${imported} videos${duplicates ? ` (${duplicates} already existed)` : ""}`);
        committed = true;
      } catch (e: unknown) {
        if (!isShareSyncError(e)) throw e;
        // Videos were saved; only the shared copy of the target playlist failed.
        committed = true;
        toast.success("Import finished");
        setSyncFailedPlaylistId(e.playlistId || playlistId);
      }

      if (committed) {
        // Reflect the (possibly newly created) target playlist in the picker
        // and clear the preview so a second import starts clean.
        try {
          const refreshed = await listPersonalPlaylists(user.uid);
          setPlaylists(refreshed);
        } catch {
          // Best effort: the import itself already committed.
        }
        setTargetPlaylistId(playlistId);
        setPreview(null);
        setUrl("");
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Import failed. Please try again.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <AppShell>
      <Page width="form">
        <PageHeader
          title="Import playlist or collection"
          back={{ href: "/playlists", label: "Back to playlists" }}
          info={<p>Paste a YouTube playlist or Facebook collection link to copy its videos into one of your own playlists. This is a one-time import: the app never re-syncs, so you can reorder, remove or add freely.</p>}
        />

        <Card>
          <CardContent className="space-y-3 p-4">
            <Label htmlFor="playlist-url">Playlist or collection URL</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                {detectedProvider ? (
                  <activeProviderUi.icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                ) : (
                  <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                )}
                <Input
                  id="playlist-url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder={activeProviderUi.placeholder}
                  className="pl-9"
                  onKeyDown={(e) => { if (e.key === "Enter") void handleFetch(); }}
                />
              </div>
              <OfflineGuard reason="Fetching playlists needs an internet connection">
                <Button onClick={() => void handleFetch()} disabled={fetching || !url.trim() || !isOnline}>
                  {fetching ? "Fetching…" : "Fetch"}
                </Button>
              </OfflineGuard>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>

        {syncFailedPlaylistId && (
          <ShareSyncNotice onRetry={handleRetrySync} retrying={retryingSync} />
        )}

        {result && (
          <Card className="border-accent/30 bg-accent/5">
            <CardContent className="flex items-center gap-3 p-4">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-accent" />
              <p className="text-sm">
                Imported <strong>{result.imported}</strong> video{result.imported === 1 ? "" : "s"}
                {result.duplicates > 0 && <> — {result.duplicates} already existed and {result.duplicates === 1 ? "was" : "were"} skipped</>}.
                {" "}
                <Link href={targetPlaylistId ? `/playlists/${targetPlaylistId}` : "/playlists"} className="font-medium text-accent underline">
                  View playlist →
                </Link>
              </p>
            </CardContent>
          </Card>
        )}

        {preview && (
          <Card>
            <CardContent className="space-y-4 p-4">
              <div className="flex gap-3">
                {preview.thumbnailUrl && (
                  <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-md bg-secondary">
                    <Image src={preview.thumbnailUrl} alt={preview.title} fill className="object-cover" sizes="112px" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate font-medium">{preview.title}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <Badge variant="secondary">{preview.videos.length} available</Badge>
                    {preview.unavailableCount > 0 && (
                      <Badge variant="outline">{preview.unavailableCount} unavailable — skipped</Badge>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Add to</Label>
                <Select value={targetPlaylistId} onValueChange={setTargetPlaylistId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Create a new playlist" />
                  </SelectTrigger>
                  <SelectContent>
                    {playlists.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.title} ({p.videoCount} videos)</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {!targetPlaylistId && (
                <div className="space-y-1.5">
                  <Label>New playlist name</Label>
                  <Input value={newPlaylistTitle} onChange={(e) => setNewPlaylistTitle(e.target.value)} placeholder="Playlist name" />
                </div>
              )}

              {importing && <p className="text-xs text-muted-foreground">Importing videos — this can take a moment for large playlists…</p>}

              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => { setPreview(null); setUrl(""); }} disabled={importing}>Cancel</Button>
                <OfflineGuard reason="Importing playlists needs an internet connection">
                  <Button onClick={handleImport} disabled={importing || preview.videos.length === 0}>
                    <Upload className="h-4 w-4" /> {importing ? "Importing…" : `Import ${preview.videos.length} videos`}
                  </Button>
                </OfflineGuard>
              </div>
            </CardContent>
          </Card>
        )}
      </Page>
    </AppShell>
  );
}
