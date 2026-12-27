"use client";

import { Page, PageHeader } from "@/components/layout/PageHeader";
import * as React from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { VideoGrid } from "@/components/video/VideoGrid";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { listAllPersonalVideos } from "@/lib/firestore/personalPlaylists";
import { listSharesForRecipient } from "@/lib/firestore/shares";
import { getAllUserVideoStates } from "@/lib/firestore/userVideoState";
import { personalVideoToVideoWithState } from "@/lib/personalVideoAdapter";
import { applySort } from "@/lib/filterSort";
import { useThumbnailHealing } from "@/hooks/useThumbnailHealing";
import { useIncrementalList } from "@/hooks/useIncrementalList";
import type { ShareRecord, SortOption, VideoPlatform, VideoWithState } from "@/types";
import { VIDEO_PLATFORMS } from "@/types";
import { FilterX, Search } from "lucide-react";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { getConnectivityState } from "@/lib/offline/connectivity";

type DiscoverySource = "personal" | "shared";
const SOURCE_LABELS: Record<DiscoverySource, string> = { personal: "Your Playlists", shared: "Shared to me" };

export default function LibraryPage() {
  return <RequireAuth><LibraryContent /></RequireAuth>;
}

function LibraryContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const [videos, setVideos] = React.useState<VideoWithState[]>([]);
  const [fromCache, setFromCache] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<SortOption>("recently-added");
  const [platform, setPlatform] = React.useState<VideoPlatform | "all">("all");
  const [categoryId, setCategoryId] = React.useState(searchParams.get("category") || "all");
  const [tagId, setTagId] = React.useState("all");
  const [sources, setSources] = React.useState<Record<DiscoverySource, boolean>>({ personal: true, shared: true });

  React.useEffect(() => {
    const category = searchParams.get("category");
    if (category) setCategoryId(category);
  }, [searchParams]);

  const load = React.useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [personalVideos, acceptedShares, states] = await Promise.all([
        listAllPersonalVideos(user.uid), listSharesForRecipient(user.uid), getAllUserVideoStates(user.uid),
      ]);
      const personal = personalVideos.map(personalVideoToVideoWithState);
      const shared: VideoWithState[] = [];
      acceptedShares.filter((share) => share.approvalStatus === "accepted").forEach((share) => {
        if (share.entityType === "video" && share.videoUrl) shared.push(sharedVideoFromRecord(share, share));
        else (share.videos || []).forEach((video) => shared.push(sharedVideoFromRecord(share, video)));
      });

      const priority: Record<DiscoverySource, number> = { personal: 2, shared: 1 };
      const deduped = new Map<string, VideoWithState>();
      [...shared, ...personal].forEach((video) => {
        const key = video.videoUrl.trim().toLowerCase();
        const current = deduped.get(key);
        if (!current || priority[video.source || "shared"] > priority[current.source || "shared"]) deduped.set(key, video);
      });
      setVideos(Array.from(deduped.values()));
      setFromCache(getConnectivityState() !== "online");
    } finally {
      setLoading(false);
    }
  }, [user]);

  React.useEffect(() => { load(); }, [load]);

  // Facebook thumbnail URLs are signed and expire. Refresh the ones that have
  // (or are about to) so tiles don't go blank — see lib/thumbnailHealing.ts.
  const categories = Array.from(new Set(videos.map((video) => video.categoryId).filter(Boolean))) as string[];
  const tags = Array.from(new Set(videos.flatMap((video) => video.tagIds || [])));
  const deferredQuery = React.useDeferredValue(query);
  const filtered = React.useMemo(() => applySort(videos.filter((video) => {
    if (!sources[video.source || "shared"]) return false;
    if (platform !== "all" && (video.platform || "generic") !== platform) return false;
    if (categoryId !== "all" && video.categoryId !== categoryId) return false;
    if (tagId !== "all" && !(video.tagIds || []).includes(tagId)) return false;
    if (deferredQuery.trim()) {
      const needle = deferredQuery.trim().toLowerCase();
      if (!`${video.title} ${video.creatorName || ""} ${video.playlistTitle || ""}`.toLowerCase().includes(needle)) return false;
    }
    return true;
  }), sort), [videos, sources, platform, categoryId, tagId, deferredQuery, sort]);

  const { visible, hasMore, loadMore, sentinelRef } = useIncrementalList(filtered, {
    resetKey: JSON.stringify([deferredQuery, sort, platform, categoryId, tagId, sources]),
  });

  // Facebook thumbnail URLs are signed and expire. Refresh only the ones on screen
  // (see lib/thumbnailHealing.ts).
  useThumbnailHealing(user, visible, (videoUrl, thumbnailUrl) => {
    setVideos((current) => current.map((v) => (v.videoUrl === videoUrl ? { ...v, thumbnailUrl } : v)));
  });

  const hasFilters = Boolean(
    query.trim()
    || platform !== "all"
    || categoryId !== "all"
    || tagId !== "all"
    || !sources.personal
    || !sources.shared
  );

  return (
    <AppShell>
      <Page width="full">
        <PageHeader
          title="Library"
          info={<p>Search and discover videos you can access. Manage them from Playlists or Shared.</p>}
          badge={<OfflineCopyBadge fromCache={fromCache} />}
        />
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-2.5 sm:p-3 lg:flex-row lg:flex-wrap lg:items-center">
          <div className="relative min-w-0 lg:w-64 xl:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search title, creator, or playlist"
              className="w-full pl-8"
              aria-label="Search title, creator, or playlist"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <Select value={platform} onValueChange={(value) => setPlatform(value as VideoPlatform | "all")}>
              <SelectTrigger className="sm:w-32" aria-label="Filter by platform"><SelectValue placeholder="Platform" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All platforms</SelectItem>
                {VIDEO_PLATFORMS.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger className="sm:w-36" aria-label="Filter by category"><SelectValue placeholder="Category" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {categories.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={tagId} onValueChange={setTagId}>
              <SelectTrigger className="sm:w-32" aria-label="Filter by tag"><SelectValue placeholder="Tag" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All tags</SelectItem>
                {tags.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={(value) => setSort(value as SortOption)}>
              <SelectTrigger className="sm:w-36" aria-label="Sort library"><SelectValue placeholder="Sort" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="recently-added">Recently added</SelectItem>
                <SelectItem value="title-asc">Title A-Z</SelectItem>
                <SelectItem value="title-desc">Title Z-A</SelectItem>
                <SelectItem value="progress">Progress</SelectItem>
                <SelectItem value="duration">Duration</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:ml-auto">
            {(Object.keys(SOURCE_LABELS) as DiscoverySource[]).map((source) => (
              <label key={source} className="flex cursor-pointer items-center gap-1.5 text-(length:--control-text)">
                <Checkbox checked={sources[source]} onCheckedChange={(checked) => setSources((current) => ({ ...current, [source]: checked === true }))} />
                {SOURCE_LABELS[source]}
              </label>
            ))}
            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                className="ml-auto sm:ml-0"
                onClick={() => { setQuery(""); setPlatform("all"); setCategoryId("all"); setTagId("all"); setSources({ personal: true, shared: true }); }}
              >
                <FilterX /> Clear
              </Button>
            )}
          </div>
        </div>
        <VideoGrid videos={visible} loading={loading} emptyTitle="Nothing matches your library" emptyHint="Try changing your search or filters." />
        {!loading && hasMore && (
          <div ref={sentinelRef} className="flex justify-center py-4">
            <Button variant="outline" onClick={loadMore}>Show more ({filtered.length - visible.length} left)</Button>
          </div>
        )}
      </Page>
    </AppShell>
  );
}

function sharedVideoFromRecord(share: ShareRecord, video: ShareRecord | NonNullable<ShareRecord["videos"]>[number]): VideoWithState {
  const isRecord = "entityType" in video;
  return {
    id: isRecord ? video.entityId : video.id,
    playlistId: share.entityId,
    title: video.title,
    videoUrl: video.videoUrl || "",
    thumbnailUrl: video.thumbnailUrl || "",
    durationSeconds: isRecord ? undefined : video.durationSeconds || undefined,
    platform: isRecord ? video.platform || undefined : video.platform,
    order: 0,
    createdAt: (share.createdAt as any) || null,
    updatedAt: (share.updatedAt as any) || null,
    playlistTitle: share.entityType === "playlist" ? share.title : undefined,
    source: "shared",
    shareToken: share.shareToken,
    shareEntityType: share.entityType,
    state: null,
  };
}