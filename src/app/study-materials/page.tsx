"use client";

import { Page, PageHeader } from "@/components/layout/PageHeader";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-provider";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DriveImportPanel } from "@/components/drive/DriveImportPanel";
import { FilterChip } from "@/components/shared/FilterChip";
import { SearchableTagMultiSelect, TagCategoryPicker } from "@/components/shared/TagCategoryPicker";
import {
  deletePersonalDocument,
  listPersonalDocumentsFromServer,
  listPersonalDocumentsLocalFirst,
  updatePersonalDocumentClassification,
} from "@/lib/firestore/personalDocuments";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { OfflineGuard } from "@/components/pwa/OfflineGuard";
import { getConnectivityState } from "@/lib/offline/connectivity";
import { listCategories, listTags } from "@/lib/firestore/categoriesTags";
import { listDriveConnections, resolvePickedFiles } from "@/lib/driveClient";
import { runDriveFileImport } from "@/lib/driveImportFlow";
import { driveThumbnailMarker } from "@/lib/driveThumbnailMarker";
import { useSignedDriveThumbnail } from "@/hooks/useSignedDriveThumbnail";
import { countStudyMaterials, filterAndSortStudyMaterials, recentlyRead } from "@/lib/documentFilters";
import type { StudyMaterialSort, StudyMaterialTypeFilter } from "@/lib/documentFilters";
import type { DrivePickerKind } from "@/lib/driveMime";
import { SIZE_PLACEHOLDER, googleNativeLabel } from "@/lib/googleLinks";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import type { Category, DriveConnectionSummary, PersonalDocument, Tag } from "@/types";
import { FileText, FileSpreadsheet, LayoutGrid, List, MoreHorizontal, Plus, Presentation, Search, SlidersHorizontal, Tags, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/googleSettings";

const VIEW_STORAGE_KEY = "study-materials-view";
const PHONE_VIEW_KEY = "sl.studyView.phone";
const TYPE_TABS: Array<{ value: StudyMaterialTypeFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "pdf", label: "PDF" },
  { value: "docx", label: "Word" },
  { value: "xlsx", label: "Excel" },
];
const TYPE_LABEL: Record<PersonalDocument["fileType"], string> = {
  pdf: "PDF",
  docx: "Word",
  pptx: "PowerPoint",
  xlsx: "Excel",
};
const TYPE_ICON: Record<PersonalDocument["fileType"], React.ReactNode> = {
  pdf: <FileText className="h-5 w-5 text-red-500" />,
  docx: <FileText className="h-5 w-5 text-blue-500" />,
  pptx: <Presentation className="h-5 w-5 text-orange-500" />,
  xlsx: <FileSpreadsheet className="h-5 w-5 text-emerald-600" />,
};
const IMPORT_OPTIONS: Record<StudyMaterialTypeFilter, { kinds: DrivePickerKind[]; accept: string }> = {
  all: { kinds: ["pdf", "docx", "pptx", "xlsx", "gdoc", "gsheet"], accept: ".pdf,.docx,.pptx,.xlsx" },
  pdf: { kinds: ["pdf"], accept: ".pdf" },
  docx: { kinds: ["docx", "gdoc"], accept: ".docx" },
  pptx: { kinds: ["pptx"], accept: ".pptx" },
  xlsx: { kinds: ["xlsx", "gsheet"], accept: ".xlsx" },
};

export default function StudyMaterialsPage() {
  return (
    <RequireAuth>
      <Suspense fallback={<div className="p-6"><Skeleton className="h-10 w-full" /></div>}>
        <StudyMaterialsContent />
      </Suspense>
    </RequireAuth>
  );
}

function StudyMaterialsContent() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedType = searchParams.get("type") as StudyMaterialTypeFilter | null;
  const activeType: StudyMaterialTypeFilter = TYPE_TABS.some((tab) => tab.value === requestedType)
    ? requestedType as StudyMaterialTypeFilter
    : "all";
  const [documents, setDocuments] = React.useState<PersonalDocument[]>([]);
  const [fromCache, setFromCache] = React.useState(false);
  const [categories, setCategories] = React.useState<Category[]>([]);
  const [tags, setTags] = React.useState<Tag[]>([]);
  const [connections, setConnections] = React.useState<DriveConnectionSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [importOpen, setImportOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [categoryId, setCategoryId] = React.useState("");
  const [tagIds, setTagIds] = React.useState<string[]>([]);
  const { prefs, ready: prefsReady, setPref } = useGeneralPrefs();
  // Default sort comes from Settings -> General; changing it here lasts for this visit only.
  const [sortOverride, setSortOverride] = React.useState<StudyMaterialSort | null>(null);
  const sort = sortOverride ?? prefs.studySort;
  const setSort = setSortOverride;
  // Phones keep their own choice (compact rows by default) without changing the synced desktop setting.
  const isPhone = useMediaQuery("(max-width: 639px)");
  const [phoneView, setPhoneView] = React.useState<"grid" | "list">(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(PHONE_VIEW_KEY) === "grid" ? "grid" : "list";
    } catch {
      return "list";
    }
  });
  const viewMode = isPhone ? phoneView : prefs.studyViewMode;
  const setViewMode = (mode: "grid" | "list") => {
    if (!isPhone) { void setPref("studyViewMode", mode); return; }
    setPhoneView(mode);
    try { window.localStorage.setItem(PHONE_VIEW_KEY, mode); } catch {}
  };
  const [classificationTarget, setClassificationTarget] = React.useState<PersonalDocument | null>(null);
  const [editCategoryId, setEditCategoryId] = React.useState<string | null>(null);
  const [editTagIds, setEditTagIds] = React.useState<string[]>([]);
  const [savingClassification, setSavingClassification] = React.useState(false);

  const load = React.useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await listPersonalDocumentsLocalFirst(user.uid, (fresh) => {
        setDocuments(fresh);
        setFromCache(false);
      });
      setDocuments(res.documents);
      setFromCache(res.fromCache);
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Failed to load your study materials."));
    } finally {
      setLoading(false);
    }
  }, [user]);

  React.useEffect(() => { void load(); }, [load]);

  const [newIds, setNewIds] = React.useState<ReadonlySet<string>>(() => new Set());
  const documentsRef = React.useRef(documents);
  React.useEffect(() => { documentsRef.current = documents; }, [documents]);

  // After an import: read from the server (the cache cannot know yet), drop filters that could hide the new
  // file, and highlight it.
  const showImported = React.useCallback(async () => {
    if (!user) return;
    setQuery("");
    setCategoryId("");
    setTagIds([]);
    try {
      const known = new Set(documentsRef.current.map((item) => item.id));
      const fresh = await listPersonalDocumentsFromServer(user.uid);
      setDocuments(fresh);
      setFromCache(false);
      setNewIds(new Set(fresh.filter((item) => !known.has(item.id)).map((item) => item.id)));
    } catch {
      toast.info("Imported. Reload the page if the file doesn't show yet.");
    }
  }, [user]);

  // Return leg of the full-page Picker: /study-materials?picked=... (or ?picker=cancelled|empty|failed).
  const picked = searchParams.get("picked");
  const pickerStatus = searchParams.get("picker");
  const handledReturn = React.useRef<string | null>(null);
  React.useEffect(() => {
    const key = picked ?? pickerStatus;
    if (!user || !key || handledReturn.current === key) return;
    handledReturn.current = key;
    const params = new URLSearchParams(window.location.search);
    params.delete("picked");
    params.delete("picker");
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    if (pickerStatus) {
      if (pickerStatus === "empty") toast.info("No file was selected.");
      else if (pickerStatus === "failed") toast.error("Couldn't finish picking from Drive. Please try again.");
      return;
    }
    void (async () => {
      try {
        const idToken = await user.getIdToken();
        const selection = await resolvePickedFiles(idToken, key);
        const added = await runDriveFileImport(idToken, { ...selection, target: { type: "documents" } });
        if (added > 0) await showImported();
      } catch (error: unknown) {
        toast.error(errorMessage(error, "Import from Drive failed."));
      }
    })();
  }, [user, picked, pickerStatus, pathname, router, showImported]);

  React.useEffect(() => {
    if (!user) return;
    const isOnlineNow = getConnectivityState() === "online" && (typeof navigator === "undefined" || navigator.onLine);
    void Promise.all([
      listCategories(user.uid).catch(() => []),
      listTags().catch(() => []),
      isOnlineNow ? user.getIdToken().then((idToken) => listDriveConnections(idToken)).catch(() => []) : Promise.resolve([]),
    ]).then(([nextCategories, nextTags, nextConnections]) => {
      setCategories(nextCategories);
      setTags(nextTags);
      setConnections(nextConnections.filter((connection) => connection.status !== "invalid"));
    });
  }, [user]);

  // One-time migration of the old per-browser view choice into the saved preferences.
  React.useEffect(() => {
    if (!prefsReady) return;
    try {
      const stored = window.localStorage.getItem(VIEW_STORAGE_KEY);
      if (stored === null) return;
      window.localStorage.removeItem(VIEW_STORAGE_KEY);
      if ((stored === "grid" || stored === "list") && stored !== prefs.studyViewMode) void setPref("studyViewMode", stored);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsReady]);

  function changeType(nextType: string) {
    if (!TYPE_TABS.some((tab) => tab.value === nextType)) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("type", nextType);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  async function handleDelete(documentId: string, title: string) {
    if (!user) return;
    if (!(await confirm({
      title: "Remove from Study Lamp?",
      description: `Remove "${title}" from Study Lamp? The file stays in your Google Drive.`,
      confirmLabel: "Remove",
      tone: "warning",
    }))) return;
    try {
      await deletePersonalDocument(await user.getIdToken(), documentId);
      setDocuments((previous) => previous.filter((document) => document.id !== documentId));
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Failed to remove this document."));
    }
  }

  function openClassificationEditor(document: PersonalDocument) {
    setClassificationTarget(document);
    setEditCategoryId(document.categoryId ?? null);
    setEditTagIds(document.tagIds ?? []);
  }

  async function saveClassification() {
    if (!user || !classificationTarget) return;
    setSavingClassification(true);
    try {
      const classification = { categoryId: editCategoryId, tagIds: editTagIds };
      await updatePersonalDocumentClassification(user.uid, classificationTarget.id, classification);
      setDocuments((previous) => previous.map((document) => document.id === classificationTarget.id
        ? { ...document, ...classification }
        : document));
      setClassificationTarget(null);
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Couldn't save document categories and tags."));
    } finally {
      setSavingClassification(false);
    }
  }

  const counts = countStudyMaterials(documents);
  const visibleDocuments = filterAndSortStudyMaterials(documents, {
    type: activeType,
    query,
    categoryId: categoryId || null,
    tagIds,
    sort,
  });
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const tagNames = new Map(tags.map((tag) => [tag.id, tag.name]));
  const connectionEmails = new Map(connections.map((connection) => [connection.id, connection.googleEmail]));
  const importOptions = IMPORT_OPTIONS[activeType];
  const continueReading = activeType === "all" && !query && !categoryId && tagIds.length === 0 ? recentlyRead(documents) : [];
  const activeFilterCount = (categoryId ? 1 : 0) + tagIds.length;
  const clearFilters = () => { setQuery(""); setCategoryId(""); setTagIds([]); };

  return (
    <AppShell>
      <Page width="content" className="max-sm:pb-24">
        <PageHeader
          title="Study Materials"
          info={<p>Your PDFs, Word documents, and spreadsheets.</p>}
          badge={<OfflineCopyBadge fromCache={fromCache} />}
        />

        <Tabs value={activeType} onValueChange={changeType}>
        <div className="mt-3 min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList aria-label="Study material type" className="shrink-0 justify-start overflow-x-auto">
              {TYPE_TABS.map((tab) => (
                <TabsTrigger key={tab.value} value={tab.value} className="gap-1.5">
                  {tab.label}<span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs tabular-nums">{counts[tab.value]}</span>
                </TabsTrigger>
              ))}
            </TabsList>
            <OfflineGuard reason="Importing files requires Google Drive" className="max-sm:hidden">
              <Button className="max-sm:hidden" onClick={() => setImportOpen(true)}><Plus /> Add material</Button>
            </OfflineGuard>
          </div>
          {/* Toolbar: search + sort + layout stay visible; extra filters live in one Filters popover (matching Playlists). */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 w-full sm:w-auto sm:min-w-44 sm:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search titles"
                className="w-full pl-9"
                aria-label="Search study materials"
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
                    <Label>Category</Label>
                    <Combobox
                      value={categoryId || "all"}
                      onChange={(value) => setCategoryId(value === "all" ? "" : value)}
                      options={[
                        { value: "all", label: "All categories" },
                        ...categories.map((category) => ({
                          value: category.id,
                          label: category.name,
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
                    <Label>Tags</Label>
                    <SearchableTagMultiSelect tags={tags} selectedTagIds={tagIds} onChange={setTagIds} />
                  </div>
                  {activeFilterCount > 0 && (
                    <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>
                  )}
                </PopoverContent>
              </Popover>
              <Select value={sort} onValueChange={(value) => setSort(value as StudyMaterialSort)}>
                <SelectTrigger className="min-w-0 flex-1 sm:w-auto sm:flex-none" aria-label="Sort study materials">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="recent">Recently added</SelectItem>
                  <SelectItem value="title">Title</SelectItem>
                  <SelectItem value="size">File size</SelectItem>
                </SelectContent>
              </Select>
              <div className="inline-flex h-(--control-h) shrink-0 items-center gap-0.5 rounded-md border border-border p-0.5" role="group" aria-label="Layout">
                <Button type="button" variant={viewMode === "grid" ? "secondary" : "ghost"} size="icon" className="h-full w-6" title="Grid view" aria-label="Grid view" aria-pressed={viewMode === "grid"} onClick={() => setViewMode("grid")}>
                  <LayoutGrid />
                </Button>
                <Button type="button" variant={viewMode === "list" ? "secondary" : "ghost"} size="icon" className="h-full w-6" title="List view" aria-label="List view" aria-pressed={viewMode === "list"} onClick={() => setViewMode("list")}>
                  <List />
                </Button>
              </div>
            </div>
          </div>

          {(activeFilterCount > 0 || query.trim()) && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{visibleDocuments.length} of {documents.length} shown</span>
              {categoryId && (
                <FilterChip label={categoryNames.get(categoryId) || "Category"} onRemove={() => setCategoryId("")} />
              )}
              {tagIds.map((id) => (
                <FilterChip key={id} label={tagNames.get(id) || "Tag"} onRemove={() => setTagIds((current) => current.filter((item) => item !== id))} />
              ))}
              <Button variant="ghost" size="sm" onClick={clearFilters}>Clear all</Button>
            </div>
          )}
        </div>

          {continueReading.length > 0 && (
            <nav aria-label="Continue reading" className="flex min-w-0 items-center gap-2 overflow-x-auto py-2">
              <span className="shrink-0 text-sm text-muted-foreground">Continue reading</span>
              {continueReading.map((item) => (
                <Button key={item.id} asChild variant="outline" size="sm" className="shrink-0">
                  <Link href={`/study-materials/${item.id}`}>{TYPE_ICON[item.fileType]}<span className="max-w-40 truncate">{item.title}</span></Link>
                </Button>
              ))}
            </nav>
          )}

          <TabsContent value={activeType} className="space-y-3">
            {loading ? (
              <div className={viewMode === "grid" ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" : "space-y-2"}>
                <Skeleton className="h-36 w-full" />
                <Skeleton className="h-36 w-full" />
                <Skeleton className="h-36 w-full" />
              </div>
            ) : visibleDocuments.length === 0 ? (
              <EmptyState
                type={activeType}
                hasDocuments={documents.length > 0}
                onAdd={() => setImportOpen(true)}
                onClear={() => { setQuery(""); setCategoryId(""); setTagIds([]); }}
              />
            ) : (
              <div className={viewMode === "grid" ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" : "space-y-2"}>
                {visibleDocuments.map((document) => (
                  <Card key={document.id} className={`group relative min-w-0 overflow-hidden transition-[border-color,box-shadow] duration-150 hover:border-ring/50 hover:shadow-md ${newIds.has(document.id) ? "ring-2 ring-primary" : ""}`}>
                    <CardContent className={viewMode === "grid" ? "p-0" : "flex min-w-0 items-center gap-3 p-2 sm:gap-4 sm:p-3"}>
                      <DocumentThumbnail document={document} viewMode={viewMode} />
                      <div className={viewMode === "grid" ? "min-w-0 space-y-1.5 p-3" : "min-w-0 flex-1 space-y-1.5"}>
                        <div className="flex min-w-0 items-start gap-2">
                          <Link href={`/study-materials/${document.id}`} className="min-w-0 flex-1 font-medium after:absolute after:inset-0 hover:underline">
                            <span className="line-clamp-2 break-words">{document.title}</span>
                          </Link>
                          <Badge variant="outline" className="shrink-0 gap-1.5 max-sm:hidden">
                            {TYPE_ICON[document.fileType]}{googleNativeLabel(document.mimeType) ?? TYPE_LABEL[document.fileType]}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span>{formatFileSize(document.sizeBytes)}</span>
                          <span>{formatDocumentDate(document)}</span>
                          <span className="max-w-48 truncate">{connectionEmails.get(document.driveConnectionId) || "Google Drive"}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {document.categoryId && categoryNames.has(document.categoryId) && <Badge variant="secondary">{categoryNames.get(document.categoryId)}</Badge>}
                          {(document.tagIds ?? []).map((id) => tagNames.get(id)).filter((name): name is string => Boolean(name)).map((name) => <Badge key={`${document.id}-${name}`} variant="outline">{name}</Badge>)}
                        </div>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button type="button" variant="ghost" size="icon" aria-label={`Actions for ${document.title}`} className={viewMode === "grid" ? "absolute right-2 top-2 z-10 bg-card/90" : "relative z-10"}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => openClassificationEditor(document)}><Tags className="h-4 w-4" />Organize</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => void handleDelete(document.id, document.title)}><Trash2 className="h-4 w-4" />Remove from Study Materials</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </Page>

      <div className="fab-mobile fixed right-4 z-30 sm:hidden">
        <OfflineGuard reason="Importing files requires Google Drive">
          <Button
            type="button"
            onClick={() => setImportOpen(true)}
            className="h-9 gap-2 rounded-full px-4 text-sm shadow-lg [&_svg]:size-4"
            aria-label="Add material"
          >
            <Plus /> Add
          </Button>
        </OfflineGuard>
      </div>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add a study material</DialogTitle></DialogHeader>
          <DriveImportPanel
            kinds={importOptions.kinds}
            accept={importOptions.accept}
            allowFolders={false}
            redirectTab={activeType}
            onPickerOpen={() => setImportOpen(false)}
            onPickerDismiss={() => setImportOpen(true)}
            onImported={() => { setImportOpen(false); void showImported(); }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(classificationTarget)} onOpenChange={(open) => { if (!open) setClassificationTarget(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Organize document</DialogTitle></DialogHeader>
          {user && classificationTarget && (
            <div className="space-y-4">
              <p className="truncate text-sm text-muted-foreground">{classificationTarget.title}</p>
              <TagCategoryPicker
                suggestFrom={{ title: classificationTarget.title }}
                userId={user.uid}
                categoryId={editCategoryId}
                tagIds={editTagIds}
                onCategoryChange={setEditCategoryId}
                onTagsChange={setEditTagIds}
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setClassificationTarget(null)}>Cancel</Button>
                <Button type="button" onClick={() => void saveClassification()} disabled={savingClassification}>{savingClassification ? "Saving..." : "Save"}</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}

function DocumentThumbnail({ document, viewMode }: { document: PersonalDocument; viewMode: "grid" | "list" }) {
  const className = viewMode === "grid"
    ? "relative aspect-[16/9] w-full overflow-hidden bg-muted"
    : "relative h-14 w-16 shrink-0 overflow-hidden rounded-sm bg-muted sm:h-16 sm:w-24";
  // Thumbnail bytes live server-side; the card resolves a marker to a short-lived
  // signed URL, exactly like video thumbnails. Documents imported before the
  // marker existed derive it from their Drive ids (the route self-heals).
  const marker = document.thumbnailUrl
    || (document.driveFileId && document.driveConnectionId ? driveThumbnailMarker(document.driveFileId, document.driveConnectionId) : null);
  const signedSrc = useSignedDriveThumbnail(marker);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => { setFailed(false); }, [marker]);
  return (
    <div className={className}>
      {signedSrc && !failed ? (
        <Image src={signedSrc} alt="" fill unoptimized onError={() => setFailed(true)} sizes={viewMode === "grid" ? "(max-width: 640px) 100vw, 33vw" : "96px"} className="object-cover" />
      ) : (
        <div className="flex h-full items-center justify-center">{TYPE_ICON[document.fileType]}</div>
      )}
    </div>
  );
}

function EmptyState({
  type,
  hasDocuments,
  onAdd,
  onClear,
}: {
  type: StudyMaterialTypeFilter;
  hasDocuments: boolean;
  onAdd: () => void;
  onClear: () => void;
}) {
  if (hasDocuments) {
    return (
      <div className="space-y-2 py-12 text-center">
        <p className="font-medium">No matching study materials</p>
        <Button type="button" variant="outline" size="sm" onClick={onClear}>Clear filters</Button>
      </div>
    );
  }
  const message: Record<StudyMaterialTypeFilter, string> = {
    all: "No study materials yet — pick one from Drive.",
    pdf: "No PDFs yet — pick one from Drive.",
    docx: "No Word documents yet — pick one from Drive.",
    pptx: "No PowerPoint files yet — pick one from Drive.",
    xlsx: "No Excel files yet — pick one from Drive.",
  };
  return (
    <div className="space-y-3 py-12 text-center">
      <p className="font-medium">{message[type]}</p>
      <Button type="button" size="sm" className="gap-1.5" onClick={onAdd}><Plus className="h-4 w-4" /> Add material</Button>
    </div>
  );
}

function formatFileSize(sizeBytes?: number | null): string {
  if (sizeBytes == null || !Number.isFinite(sizeBytes)) return SIZE_PLACEHOLDER;
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  const units = ["KB", "MB", "GB"];
  let size = sizeBytes / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${units[unitIndex]}`;
}

function formatDocumentDate(document: PersonalDocument): string {
  try {
    const date = document.createdAt?.toDate();
    return date ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date) : "Date unavailable";
  } catch {
    return "Date unavailable";
  }
}
