"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { VideoThumbnail } from "@/components/video/VideoThumbnail";
import { useParams, useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getMyShareRecipient, getShareByToken, isShareSyncError, syncShareChecked } from "@/lib/firestore/shares";
import { ShareSyncNotice } from "@/components/share/ShareSyncNotice";
import { createCategoryIfMissing } from "@/lib/firestore/categoriesTags";
import { bulkAddVideosToPersonalPlaylist, createPersonalPlaylist, listPersonalPlaylists } from "@/lib/firestore/personalPlaylists";
import { isNetworkOrUnavailableError, isPermissionDeniedError, READ_TIMEOUT_MS } from "@/lib/firestore/readThrough";
import { detectVideoPlatform, extractExternalVideoId, getExternalWatchAction } from "@/lib/video-platforms";
import { VideoPlayer } from "@/components/video/VideoPlayer";
import { useAuth } from "@/components/auth/AuthProvider";
import { formatDuration } from "@/lib/utils";
import type { PersonalPlaylist, ShareRecord, VideoPlatform } from "@/types";
import { ArrowLeft, ArrowUp, Download } from "lucide-react";
import { toast } from "sonner";
import { SharedNoteView } from "@/components/shared/SharedNoteView";

function formatPlatformLabel(platform?: VideoPlatform | null): string {
  if (!platform) return "Other";
  return {
    youtube: "YouTube",
    "youtube-shorts": "YouTube Shorts",
    facebook: "Facebook",
    vimeo: "Vimeo",
    generic: "Other",
    google_drive: "Google Drive",
  }[platform] || "Other";
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("read-timeout")), timeoutMs);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; share: ShareRecord }
  | { kind: "signed-out" }
  | { kind: "pending" }
  | { kind: "forbidden" }
  | { kind: "forbidden-unverified" }
  | { kind: "not-found" }
  | { kind: "network" }
  | { kind: "error" };

export default function SharedItemPage() {
  const params = useParams<{ type: string; token: string }>();
  if (params.type === "note") return <SharedNoteView key={params.token} shareId={params.token} />;
  return <SharedMediaPage key={params.token || ""} />;
}

function SharedMediaPage() {
  const params = useParams<{ type: string; token: string }>();
  const token = params?.token || "";
  const router = useRouter();
  const { user, loading: authLoading, emailVerified, refreshEmailVerified } = useAuth();
  const [state, setState] = React.useState<LoadState>(() => (token ? { kind: "loading" } : { kind: "not-found" }));
  const [reloadKey, setReloadKey] = React.useState(0);
  const [verifying, setVerifying] = React.useState(false);
  const [selectedVideoIndex, setSelectedVideoIndex] = React.useState(0);
  const [personalPlaylists, setPersonalPlaylists] = React.useState<PersonalPlaylist[]>([]);
  const [addOpen, setAddOpen] = React.useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = React.useState("");
  const [newPlaylistTitle, setNewPlaylistTitle] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const [syncFailedPlaylistId, setSyncFailedPlaylistId] = React.useState<string | null>(null);
  const [retryingSync, setRetryingSync] = React.useState(false);

  React.useEffect(() => {
    if (authLoading || !token) return;
    let alive = true;
    void (async () => {
      try {
        const item = await withTimeout(getShareByToken(token), READ_TIMEOUT_MS);
        if (!alive) return;
        if (!item) {
          setState({ kind: "not-found" });
          return;
        }
        if (user && item.ownerUid !== user.uid) {
          let recipient = null;
          try {
            recipient = await withTimeout(getMyShareRecipient(token), READ_TIMEOUT_MS);
          } catch {
            // Not fatal: a live link can still be opened even if the recipient lookup fails.
          }
          if (!alive) return;
          if (recipient?.status === "pending") {
            setState({ kind: "pending" });
            router.replace("/shared?tab=approval");
            return;
          }
        }
        setState({ kind: "ready", share: item });
      } catch (error: unknown) {
        if (!alive) return;
        if (isPermissionDeniedError(error)) {
          if (!user) setState({ kind: "signed-out" });
          else if (!emailVerified) setState({ kind: "forbidden-unverified" });
          else setState({ kind: "forbidden" });
          return;
        }
        if (isNetworkOrUnavailableError(error) || (typeof navigator !== "undefined" && navigator.onLine === false)) {
          setState({ kind: "network" });
          return;
        }
        setState({ kind: "error" });
      }
    })();
    return () => { alive = false; };
  }, [authLoading, token, user, emailVerified, router, reloadKey]);

  const readyShare = state.kind === "ready" ? state.share : null;

  React.useEffect(() => {
    if (!user || readyShare?.entityType !== "playlist") return;
    listPersonalPlaylists(user.uid).then(setPersonalPlaylists).catch(() => { });
  }, [readyShare?.entityType, user]);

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

  async function addSharedPlaylist() {
    if (!user || !readyShare || readyShare.entityType !== "playlist" || !readyShare.videos?.length) return;
    setAdding(true);
    setSyncFailedPlaylistId(null);
    let targetId = targetPlaylistId;
    try {
      const importedPlaylistCategoryId = readyShare.categoryName ? await createCategoryIfMissing(readyShare.categoryName, user.uid) : null;
      if (!targetId) {
        if (!newPlaylistTitle.trim()) {
          toast.error("Choose a playlist or enter a new playlist name.");
          return;
        }
        targetId = await createPersonalPlaylist(
          user.uid,
          newPlaylistTitle.trim(),
          readyShare.description || "",
          importedPlaylistCategoryId,
          [],
        );
      }
      try {
        const added = await bulkAddVideosToPersonalPlaylist(user.uid, targetId, await Promise.all(readyShare.videos.map(async (video) => ({
          title: video.title,
          videoUrl: video.videoUrl,
          youtubeVideoId: extractExternalVideoId(video.videoUrl || ""),
          thumbnailUrl: video.thumbnailUrl || "",
          durationSeconds: video.durationSeconds || undefined,
          categoryId: video.categoryName ? await createCategoryIfMissing(video.categoryName, user.uid) : null,
          platform: video.platform || detectVideoPlatform(video.videoUrl || "") || "generic",
        }))));
        toast.success(`${added} video${added === 1 ? "" : "s"} added to your playlist.`);
      } catch (error: unknown) {
        if (!isShareSyncError(error)) throw error;
        // The videos were added; only the target playlist's shared copy failed.
        toast.success("Videos added to your playlist.");
        setSyncFailedPlaylistId(error.playlistId || targetId);
      }
      setAddOpen(false);
      setTargetPlaylistId("");
      setNewPlaylistTitle("");
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Unable to add this shared playlist."));
    } finally {
      setAdding(false);
    }
  }

  const authenticated = !!user;
  const returnTo = `/share/${params?.type || ""}/${token}`;
  const retry = () => {
    setState({ kind: "loading" });
    setReloadKey((key) => key + 1);
  };

  if (state.kind === "loading") {
    return (
      <ShareShell authenticated={authenticated}>
        <div className="mx-auto max-w-3xl space-y-4">
          <Skeleton className="h-64 w-full rounded-lg" />
          <Skeleton className="h-10 w-1/3" />
        </div>
      </ShareShell>
    );
  }

  if (state.kind === "signed-out") {
    return (
      <ShareShell authenticated={authenticated}>
        <MessageCard
          title="Sign in to open"
          description="This item was shared with specific people. Sign in with the email address that was invited to open it."
        >
          <Button asChild><Link href={`/login?returnTo=${encodeURIComponent(returnTo)}`}>Sign in</Link></Button>
        </MessageCard>
      </ShareShell>
    );
  }

  if (state.kind === "pending") {
    return (
      <ShareShell authenticated={authenticated}>
        <MessageCard
          title="Waiting for approval"
          description="Accept this share in Shared to open it."
        >
          <Button asChild><Link href="/shared?tab=approval">Go to Shared</Link></Button>
        </MessageCard>
      </ShareShell>
    );
  }

  if (state.kind === "forbidden-unverified") {
    return (
      <ShareShell authenticated={authenticated}>
        <MessageCard
          title="Verify your email to open"
          description="This item was shared with your email address. Verify it, then open this link again."
        >
          <Button
            type="button"
            loading={verifying}
            loadingText="Checking…"
            onClick={async () => {
              setVerifying(true);
              try {
                await refreshEmailVerified();
                retry();
              } finally {
                setVerifying(false);
              }
            }}
          >
            I&apos;ve verified — try again
          </Button>
        </MessageCard>
      </ShareShell>
    );
  }

  if (state.kind === "forbidden") {
    return (
      <ShareShell authenticated={authenticated}>
        <MessageCard
          title="You don't have access to this item"
          description="Ask the owner to share it with your email address, or open a link that hasn't expired."
        >
          <Button asChild variant="outline"><Link href="/shared">Go to Shared</Link></Button>
        </MessageCard>
      </ShareShell>
    );
  }

  if (state.kind === "not-found") {
    return (
      <ShareShell authenticated={authenticated}>
        <MessageCard
          title="This share link is unavailable"
          description="The item may have been unshared, or the link is invalid."
        >
          <Button asChild variant="outline"><Link href="/">Go to home</Link></Button>
        </MessageCard>
      </ShareShell>
    );
  }

  if (state.kind === "network") {
    return (
      <ShareShell authenticated={authenticated}>
        <MessageCard
          title="Couldn't reach the server"
          description="Check your connection and try again."
        >
          <Button type="button" onClick={retry}>Try again</Button>
        </MessageCard>
      </ShareShell>
    );
  }

  if (state.kind === "error") {
    return (
      <ShareShell authenticated={authenticated}>
        <MessageCard
          title="This share couldn't be opened"
          description="Something went wrong while loading this share. Try again."
        >
          <Button type="button" onClick={retry}>Try again</Button>
        </MessageCard>
      </ShareShell>
    );
  }

  const share = state.share;

  if (share.entityType === "video") {
    const externalWatchAction = getExternalWatchAction(share.videoUrl || "");
    const youtubeVideoId = extractExternalVideoId(share.videoUrl || "");

    return (
      <ShareShell authenticated={authenticated}>
        <div className="mx-auto max-w-4xl space-y-5">
          <Button variant="ghost" size="sm" onClick={() => router.back()}><ArrowLeft /> Back</Button>
          <Card className="overflow-hidden border-0 shadow-sm">
            <VideoPlayer youtubeVideoId={youtubeVideoId} videoUrl={share.videoUrl || ""} onProgress={() => { }} onPause={() => { }} onEnded={() => { }} />

            <div className="space-y-5 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{formatPlatformLabel(share.platform)}</Badge>
              </div>

              <div className="space-y-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Shared video</p>
                <h1 className="font-display text-3xl font-semibold leading-tight">{share.title}</h1>
              </div>

              {share.ownerName && (
                <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                  <span>Shared by {share.ownerName}</span>
                </div>
              )}

              {share.description && (
                <div className="rounded-lg border bg-muted/30 p-4 text-sm leading-6 text-foreground/90">
                  {share.description}
                </div>
              )}

              <div className="flex flex-wrap gap-3">
                <Button asChild>
                  <a href={externalWatchAction.href || share.videoUrl || "/library"} target="_blank" rel="noopener noreferrer">
                    {externalWatchAction.label}
                  </a>
                </Button>
                <Button variant="outline" asChild>
                  <Link href="/library">Back to library</Link>
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </ShareShell>
    );
  }

  return (
    <ShareShell authenticated={authenticated}>
      <div id="shared-playlist-top" className="mx-auto max-w-5xl space-y-5">
        {syncFailedPlaylistId && (
          <ShareSyncNotice onRetry={handleRetrySync} retrying={retryingSync} />
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={() => router.back()}><ArrowLeft /> Back</Button>
          {user && <Button onClick={() => setAddOpen(true)}><Download /> Add to my playlists</Button>}
        </div>
        <Card className="overflow-hidden border border-border/70 shadow-sm">
          <div className="relative overflow-hidden bg-gradient-to-br from-primary/15 via-secondary to-accent/10 px-5 py-8 sm:px-8">
            {share.thumbnailUrl && <Image src={share.thumbnailUrl} alt="" fill className="object-cover opacity-20" sizes="100vw" />}
            <div className="relative space-y-3">
              <Badge variant="secondary">Shared playlist</Badge>
              <h1 className="max-w-3xl font-display text-3xl font-semibold tracking-tight sm:text-4xl">{share.title}</h1>
              <p className="text-sm text-muted-foreground">
                {share.ownerName ? `Shared by ${share.ownerName} · ` : ""}{share.videos?.length ?? 0} videos · Select a lesson below to start watching.
              </p>
            </div>
          </div>

          <div className="space-y-6 p-5 sm:p-8">
            {share.description && (
              <div className="rounded-lg border bg-muted/30 p-4 text-sm leading-6 text-foreground/90">
                {share.description}
              </div>
            )}

            {share.videos?.[selectedVideoIndex] && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Now playing: {share.videos[selectedVideoIndex].title}</p>
                <VideoPlayer
                  youtubeVideoId={extractExternalVideoId(share.videos[selectedVideoIndex].videoUrl || "")}
                  videoUrl={share.videos[selectedVideoIndex].videoUrl || ""}
                  onProgress={() => { }}
                  onPause={() => { }}
                  onEnded={() => { }}
                />
              </div>
            )}

            <div className="space-y-3">
              {(share.videos || []).map((video, index) => {
                const selected = index === selectedVideoIndex;
                return (
                  <button
                    key={video.id}
                    type="button"
                    aria-label={`${selected ? "Playing" : "Play"} ${video.title}`}
                    aria-pressed={selected}
                    className={`flex w-full cursor-pointer flex-col gap-3 rounded-lg border border-border bg-card p-3 text-left text-card-foreground shadow-sm transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:flex-row md:items-center ${selected ? "border-primary bg-primary/5" : ""}`}
                    onClick={() => setSelectedVideoIndex(index)}
                  >
                    <div className="relative h-24 w-40 shrink-0 overflow-hidden rounded-md bg-secondary">
                      <VideoThumbnail
                        src={video.thumbnailUrl}
                        alt={video.title}
                        title={video.title}
                        videoUrl={video.videoUrl}
                        sizes="160px"
                      />
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>#{index + 1}</span>
                        {video.platform && <span>• {formatPlatformLabel(video.platform)}</span>}
                      </div>
                      <p className="font-medium leading-snug">{video.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {video.durationSeconds ? formatDuration(video.durationSeconds) : "Duration unavailable"}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span aria-hidden="true" className={`inline-flex h-8 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 text-xs font-medium ${selected ? "bg-primary text-primary-foreground" : "border border-input bg-background"}`}>
                        {selected ? "Playing" : "Play"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end">
              <Button variant="outline" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
                <ArrowUp /> Back to top
              </Button>
            </div>
          </div>
        </Card>
      </div>
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add shared playlist to my playlists</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Existing playlist</Label>
              <Select value={targetPlaylistId || "new"} onValueChange={(value) => setTargetPlaylistId(value === "new" ? "" : value)}>
                <SelectTrigger><SelectValue placeholder="Choose a playlist" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="new">Create a new playlist</SelectItem>
                  {personalPlaylists.filter((playlist) => !playlist.isUnsorted).map((playlist) => <SelectItem key={playlist.id} value={playlist.id}>{playlist.title}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {!targetPlaylistId && <div className="space-y-1.5">
              <Label>New playlist name</Label>
              <Input value={newPlaylistTitle} onChange={(event) => setNewPlaylistTitle(event.target.value)} placeholder={share.title} />
            </div>}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button><Button onClick={addSharedPlaylist} disabled={adding} loading={adding} loadingText="Adding…">Add playlist</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </ShareShell>
  );
}

function MessageCard({
  title, description, children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-xl rounded-lg border border-dashed p-10 text-center">
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  );
}

function ShareShell({ authenticated, children }: { authenticated: boolean; children: React.ReactNode }) {
  return authenticated ? <AppShell>{children}</AppShell> : <main className="min-h-screen bg-background px-4 py-8">{children}</main>;
}
