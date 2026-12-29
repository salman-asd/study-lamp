"use client";

import { Page, PageHeader } from "@/components/layout/PageHeader";
import * as React from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { VideoGrid } from "@/components/video/VideoGrid";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FilterChip } from "@/components/shared/FilterChip";
import { listAllPersonalVideos } from "@/lib/firestore/personalPlaylists";
import { isShareSyncError, listSharedWithMe, syncShareChecked } from "@/lib/firestore/shares";
import { getAllUserVideoStates } from "@/lib/firestore/userVideoState";
import { listCategories, listTags } from "@/lib/firestore/categoriesTags";
import { personalVideoToVideoWithState } from "@/lib/personalVideoAdapter";
import { applySort } from "@/lib/filterSort";
import { useThumbnailHealing } from "@/hooks/useThumbnailHealing";
import { useIncrementalList } from "@/hooks/useIncrementalList";
import { ShareSyncNotice } from "@/components/share/ShareSyncNotice";
import type { Timestamp } from "firebase/firestore";
import type {
  Category, FirestoreTimeValue, ShareRecord, SharedWithMe, ShareVideoSnapshot,
  SortOption, Tag, VideoPlatform, VideoWithState,
} from "@/types";
import { VIDEO_PLATFORMS } from "@/types";
import { Search, SlidersHorizontal } from "lucide-react";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { getConnectivityState } from "@/lib/offline/connectivity";
import { toast } from "sonner";

type DiscoverySource = "personal" | "shared";
const SOURCE_LABELS: Record<DiscoverySource, string> = { personal: "Your Playlists", shared: "Shared to me" };

export default function LibraryPage() {
  return <RequireAuth><LibraryContent /></RequireAuth>;
}

function LibraryContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const [videos, setVideos] = React.useState<VideoWithState[]>([]);
  const [categoryList, setCategoryList] = React.useState<Category[]>([]);
  const [tagList, setTagList] = React.useState<Tag[]>([]);
  const [fromCache, setFromCache] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [syncFailedPlaylists, setSyncFailedPlaylists] = React.useState<string[]>([]);
  const [retryingSync, setRetryingSync] = React.useState(false);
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
      const sharedPromise: Promise<SharedWithMe[]> = user.emailVerified && user.email
        ? listSharedWithMe(user.email).catch(() => [] as SharedWithMe[])
        : Promise.resolve([] as SharedWithMe[]);
      const [personalVideos, sharedWithMe, _states, nextCategories, nextTags] = await Promise.all([
        listAllPersonalVideos(user.uid),
        sharedPromise,
        getAllUserVideoStates(user.uid),
        listCategories(user.uid).catch(() => [] as Category[]),
        listTags().catch(() => [] as Tag[]),
      ]);
      const personal = personalVideos.map(personalVideoToVideoWithState);
      const shared: VideoWithState[] = [];
      sharedWithMe.filter((item) => item.recipient.status === "accepted").forEach(({ share }) => {
        if (share.entityType === "video" && share.videoUrl) shared.push(sharedVideoFromRecord(share));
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
      setCategoryList(nextCategories);
      setTagList(nextTags);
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
  const categoryName = (id: string) => categoryList.find((category) => category.id === id)?.name || id;
  const tagName = (id: string) => tagList.find((tag) => tag.id === id)?.name || id;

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
  }, (playlistId) => {
    setSyncFailedPlaylists((current) => current.includes(playlistId) ? current : [...current, playlistId]);
  });

  async function handleRetrySync() {
    if (!user) return;
    setRetryingSync(true);
    try {
      const stillFailed: string[] = [];
      for (const playlistId of syncFailedPlaylists) {
        try {
          await syncShareChecked(user.uid, playlistId);
        } catch (error: unknown) {
          stillFailed.push(playlistId);
          if (!isShareSyncError(error)) toast.error("Couldn't update the shared copy. Try again.");
        }
      }
      setSyncFailedPlaylists(stillFailed);
      if (stillFailed.length === 0) toast.success("Shared copy updated");
    } finally {
      setRetryingSync(false);
    }
  }

  const sourceFiltered = !sources.personal || !sources.shared;
  const activeFilterCount =
    (platform !== "all" ? 1 : 0)
    + (categoryId !== "all" ? 1 : 0)
    + (tagId !== "all" ? 1 : 0)
    + (sourceFiltered ? 1 : 0);

  const clearFilters = () => {
    setQuery("");
    setPlatform("all");
    setCategoryId("all");
    setTagId("all");
    setSources({ personal: true, shared: true });
    setSort("recently-added");
  };

  return (
    <AppShell>
      <Page width="full">
        <PageHeader
          title="Library"
          info={<p>Search and discover videos you can access. Manage them from Playlists or Shared.</p>}
          badge={<OfflineCopyBadge fromCache={fromCache} />}
        />
        {syncFailedPlaylists.length > 0 && (
          <ShareSyncNotice onRetry={handleRetrySync} retrying={retryingSync} className="mb-3" />
        )}

        {/* Toolbar: search + sort stay visible; extra filters live in one Filters popover (matching Playlists). */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 w-full sm:w-auto sm:min-w-44 sm:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search title, creator, or playlist"
                className="w-full pl-9"
                aria-label="Search title, creator, or playlist"
              />
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="shrink-0 gap-2">
                    <SlidersHorizontal aria-hidden /> Filters
                    {activeFilterCount > 0 && (
                      <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">
                        {activeFilterCount}
                      </span>
                    )}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-80 space-y-4">
                  <div className="space-y-1.5">
                    <Label>Platform</Label>
                    <Select value={platform} onValueChange={(value) => setPlatform(value as VideoPlatform | "all")}>
                      <SelectTrigger aria-label="Filter by platform"><SelectValue placeholder="All platforms" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All platforms</SelectItem>
                        {VIDEO_PLATFORMS.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Category</Label>
                    <Combobox
                      value={categoryId}
                      onChange={setCategoryId}
                      options={[
                        { value: "all", label: "All categories" },
                        ...categories.map((value) => ({
                          value,
                          label: categoryName(value),
                        })),
                      ]}
                      placeholder="All categories"
                      searchPlaceholder="Search categories"
                      emptyMessage="No matching categories."
                      ariaLabel="Filter by category"
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tag</Label>
                    <Combobox
                      value={tagId}
                      onChange={setTagId}
                      options={[
                        { value: "all", label: "All tags" },
                        ...tags.map((value) => ({
                          value,
                          label: tagName(value),
                        })),
                      ]}
                      placeholder="All tags"
                      searchPlaceholder="Search tags"
                      emptyMessage="No matching tags."
                      ariaLabel="Filter by tag"
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Source</Label>
                    <div className="flex flex-col gap-2">
                      {(Object.keys(SOURCE_LABELS) as DiscoverySource[]).map((source) => (
                        <label key={source} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={sources[source]}
                            onCheckedChange={(checked) => setSources((current) => ({ ...current, [source]: checked === true }))}
                          />
                          {SOURCE_LABELS[source]}
                        </label>
                      ))}
                    </div>
                  </div>
                  {activeFilterCount > 0 && (
                    <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>
                  )}
                </PopoverContent>
              </Popover>
              <Select value={sort} onValueChange={(value) => setSort(value as SortOption)}>
                <SelectTrigger className="min-w-0 flex-1 sm:w-auto sm:flex-none" aria-label="Sort library">
                  <SelectValue placeholder="Sort" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="recently-added">Recently added</SelectItem>
                  <SelectItem value="title-asc">Title A-Z</SelectItem>
                  <SelectItem value="title-desc">Title Z-A</SelectItem>
                  <SelectItem value="progress">Progress</SelectItem>
                  <SelectItem value="duration">Duration</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {(activeFilterCount > 0 || query.trim()) && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{filtered.length} of {videos.length} shown</span>
              {platform !== "all" && (
                <FilterChip label={platform} onRemove={() => setPlatform("all")} />
              )}
              {categoryId !== "all" && (
                <FilterChip label={categoryName(categoryId)} onRemove={() => setCategoryId("all")} />
              )}
              {tagId !== "all" && (
                <FilterChip label={tagName(tagId)} onRemove={() => setTagId("all")} />
              )}
              {sourceFiltered && (
                <FilterChip
                  label={
                    sources.personal
                      ? SOURCE_LABELS.personal
                      : sources.shared
                        ? SOURCE_LABELS.shared
                        : "No source selected"
                  }
                  onRemove={() => setSources({ personal: true, shared: true })}
                />
              )}
              <Button variant="ghost" size="sm" onClick={clearFilters}>Clear all</Button>
            </div>
          )}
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

function asTimestamp(value: FirestoreTimeValue): Timestamp | null {
  if (value && typeof value === "object" && "toDate" in value) {
    const maybe = value as { toDate?: unknown };
    if (typeof maybe.toDate === "function") return value as Timestamp;
  }
  return null;
}

function sharedVideoFromRecord(share: ShareRecord, snapshot?: ShareVideoSnapshot): VideoWithState {
  const isPlaylist = share.entityType === "playlist";
  return {
    id: isPlaylist ? snapshot?.id || share.entityId : share.entityId,
    playlistId: share.playlistId,
    title: isPlaylist ? snapshot?.title || "Untitled" : share.title || "Untitled",
    videoUrl: isPlaylist ? snapshot?.videoUrl || "" : share.videoUrl || "",
    thumbnailUrl: (isPlaylist ? snapshot?.thumbnailUrl : share.thumbnailUrl) || "",
    durationSeconds: isPlaylist ? snapshot?.durationSeconds || undefined : undefined,
    platform: isPlaylist ? snapshot?.platform : share.platform || undefined,
    order: 0,
    createdAt: asTimestamp(share.createdAt),
    updatedAt: asTimestamp(share.updatedAt),
    playlistTitle: isPlaylist ? share.title : undefined,
    source: "shared",
    shareToken: share.id,
    shareEntityType: share.entityType,
    state: null,
  };
}
