"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { PageTree } from "./PageTree";
import { EditorSkeleton } from "./NoteSkeletons";
import { TrashView } from "./TrashView";
import { SearchResults } from "./SearchResults";
import { TemplatesDialog } from "./TemplatesDialog";
import { NoteBottomBar } from "./NoteBottomBar";
import { useNotesStore } from "./notesStore";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { relativeTimeLabel } from "@/lib/notificationUtils";
import { shouldCreateNewNoteFromQuery } from "@/lib/notes/offlineNotes";
import { isEffectivelyHidden } from "@/lib/notes/tree";
import { getNewPageAvailability, getNewSubpageAvailability } from "@/lib/notes/newPageOptions";
import {
  clampNotesSidebarWidth,
  NOTES_SIDEBAR_DEFAULT_PX,
  NOTES_SIDEBAR_MAX_PX,
  NOTES_SIDEBAR_MIN_PX,
} from "@/lib/notes/treeDrop";
import { AppTooltip } from "@/components/ui/tooltip";
import { useAppChrome, useHideBottomNav } from "@/components/layout/AppChromeContext";
import { useKeyboardOpen } from "@/components/layout/useAutoHideChrome";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import { parseDynamicRouteFromUrl } from "@/lib/offline/offlineRouter";
import { cn } from "@/lib/utils";
import {
  Archive,
  BookOpen,
  ChevronRight,
  Clock,
  CornerDownRight,
  FilePlus2,
  LayoutTemplate,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import type { NotePageMeta } from "@/types";

const SIDEBAR_WIDTH_KEY = "sl:notes-sidebar-width";
const SIDEBAR_WIDTH_EVENT = "sl:notes-sidebar-width-change";
const NOTES_LIST_SHORTCUT_LABEL = "Ctrl+Shift+\\";

// The editor (Tiptap and its extensions) is loaded only when a note is opened.
const PageEditor = dynamic(() => import("./PageEditor").then((mod) => mod.PageEditor), {
  ssr: false,
  loading: () => <EditorSkeleton />,
});

function readStoredSidebarWidth(): number {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_KEY);
    if (!raw) return NOTES_SIDEBAR_DEFAULT_PX;
    return clampNotesSidebarWidth(Number(raw));
  } catch {
    return NOTES_SIDEBAR_DEFAULT_PX;
  }
}

function subscribeSidebarWidth(onChange: () => void): () => void {
  window.addEventListener(SIDEBAR_WIDTH_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(SIDEBAR_WIDTH_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function persistSidebarWidth(width: number): void {
  const clamped = clampNotesSidebarWidth(width);
  try {
    window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamped));
  } catch {
    // Ignore storage errors cleanly.
  }
  window.dispatchEvent(new Event(SIDEBAR_WIDTH_EVENT));
}

export function NotesWorkspace({ uid }: { uid: string }) {
  const {
    view,
    setView,
    selectedPageId,
    setSelectedPageId,
    searchQuery,
    setSearchQuery,
    sidebarCollapsed,
    setSidebarCollapsed,
    pages,
    pagesFromCache,
    meta,
    loading,
    loadError,
    loadPages,
    createNewPage,
    isPageExpanded,
    togglePageExpanded,
  } = useNotesStore();
  const searchParams = useSearchParams();
  const newParam = searchParams.get("new");
  const newHandledRef = React.useRef(false);
  const [templatesOpen, setTemplatesOpen] = React.useState(false);
  const [tagFilter, setTagFilter] = React.useState<string | null>(null);
  const keyboardOpen = useKeyboardOpen();
  const [readingState, setReadingState] = React.useState(false);
  const reading = Boolean(selectedPageId) && readingState;
  const listScrollRef = React.useRef<HTMLDivElement | null>(null);
  const [returnPageId, setReturnPageId] = React.useState<string | null>(null);
  const noteHistoryDepthRef = React.useRef(0);
  const isPopStateRef = React.useRef(false);
  const deepLinkNormalizedRef = React.useRef(false);
  const [entryDirection, setEntryDirection] = React.useState<"from-list" | "from-note" | "note-to-note" | null>(null);
  const previousPageIdRef = React.useRef<string | null>(selectedPageId);
  const storedSidebarWidth = React.useSyncExternalStore(
    subscribeSidebarWidth,
    readStoredSidebarWidth,
    () => NOTES_SIDEBAR_DEFAULT_PX,
  );
  const [liveSidebarWidth, setLiveSidebarWidth] = React.useState<number | null>(null);
  const effectiveSidebarWidth = liveSidebarWidth ?? storedSidebarWidth;
  const isCompactActions = !sidebarCollapsed && effectiveSidebarWidth < 252;
  const { focusMode, openMenu, menuAttention, setNoteNavElement, setScrollElement } = useAppChrome();
  // The note list keeps the phone bar; the editor and empty-page notice do not.
  useHideBottomNav(Boolean(selectedPageId));
  const { prefs } = useGeneralPrefs();

  React.useEffect(() => {
    const syncReading = (event: Event) => {
      setReadingState((event as CustomEvent<boolean>).detail);
    };
    window.addEventListener("sl:note-reading-state", syncReading);
    return () => window.removeEventListener("sl:note-reading-state", syncReading);
  }, []);

  // Ctrl+Shift+\ toggles the page list on desktop, including while typing in the editor.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (event.code !== "Backslash" || !event.shiftKey || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (focusMode) return;
      if (!window.matchMedia("(min-width: 768px)").matches) return;
      if (
        document.querySelector(
          '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]',
        )
      ) {
        return;
      }
      event.preventDefault();
      setSidebarCollapsed(!sidebarCollapsed);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusMode, sidebarCollapsed, setSidebarCollapsed]);

  React.useLayoutEffect(() => {
    const prev = previousPageIdRef.current;
    previousPageIdRef.current = selectedPageId;
    if (prev === selectedPageId) return;
    if (!prev && selectedPageId) setEntryDirection("from-list");
    else if (prev && !selectedPageId) setEntryDirection("from-note");
    else if (prev && selectedPageId) setEntryDirection("note-to-note");
  }, [selectedPageId]);

  React.useEffect(() => {
    if (selectedPageId || (loading && pages.length === 0)) return;
    setScrollElement(listScrollRef.current);
    return () => setScrollElement(null);
  }, [selectedPageId, loading, pages.length, setScrollElement]);

  const newPageAvail = React.useMemo(() => getNewPageAvailability(pages), [pages]);
  const subpageAvail = React.useMemo(
    () => getNewSubpageAvailability(pages, selectedPageId),
    [pages, selectedPageId],
  );

  const handleCreateNewPage = async (parentId: string | null = null) => {
    const pageId = await createNewPage(uid, parentId);
    if (pageId) {
      if (parentId && !isPageExpanded(parentId)) togglePageExpanded(parentId);
      setReturnPageId(null);
      setSelectedPageId(pageId);
      setView("tree");
    }
  };

  const startSidebarResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || sidebarCollapsed) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = effectiveSidebarWidth;
    let latestWidth = startWidth;
    setLiveSidebarWidth(startWidth);
    document.documentElement.classList.add("note-col-resizing");

    const onMove = (moveEvent: PointerEvent) => {
      latestWidth = clampNotesSidebarWidth(startWidth + (moveEvent.clientX - startX));
      setLiveSidebarWidth(latestWidth);
    };

    const finish = () => {
      document.documentElement.classList.remove("note-col-resizing");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      persistSidebarWidth(latestWidth);
      setLiveSidebarWidth(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  // F9: handle /notes?new=1 app shortcut once, then replace URL so reloads never create another note.
  React.useEffect(() => {
    if (!shouldCreateNewNoteFromQuery({ newParam, alreadyHandled: newHandledRef.current, loading })) {
      return;
    }
    newHandledRef.current = true;
    void createNewPage(uid).then((pageId) => {
      if (pageId) {
        setSelectedPageId(pageId);
        setView("tree");
        window.history.replaceState(null, "", `/notes/${pageId}`);
      } else {
        window.history.replaceState(null, "", "/notes");
      }
    });
  }, [newParam, loading, uid, createNewPage, setSelectedPageId, setView]);

  // Sync phone/browser Back button with note <-> list navigation.
  React.useEffect(() => {
    const initialDepth =
      typeof window.history.state?.slNoteDepth === "number" ? window.history.state.slNoteDepth : 0;
    noteHistoryDepthRef.current = initialDepth;
    const onPopState = (event: PopStateEvent) => {
      const parsed = parseDynamicRouteFromUrl(window.location.pathname, window.location.search);
      const nextId = parsed?.section === "notes" ? parsed.id : null;
      noteHistoryDepthRef.current =
        typeof event.state?.slNoteDepth === "number" ? event.state.slNoteDepth : 0;
      setReturnPageId(null);
      isPopStateRef.current = true;
      setSelectedPageId(nextId);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [setSelectedPageId]);

  React.useEffect(() => {
    if (newParam === "1" && !newHandledRef.current) return;
    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }
    const target = selectedPageId ? `/notes/${selectedPageId}` : "/notes";
    const isPhone = window.matchMedia("(max-width: 767.98px)").matches;
    if (
      isPhone &&
      selectedPageId &&
      !deepLinkNormalizedRef.current &&
      window.location.pathname === target &&
      window.history.state?.slNotePageId !== selectedPageId
    ) {
      deepLinkNormalizedRef.current = true;
      window.history.replaceState({ ...window.history.state, slNoteDepth: 0 }, "", "/notes");
      noteHistoryDepthRef.current = 1;
      window.history.pushState(
        { slNotePageId: selectedPageId, slNoteDepth: 1 },
        "",
        target,
      );
      return;
    }
    deepLinkNormalizedRef.current = true;
    if (window.location.pathname !== target || window.location.search) {
      if (selectedPageId) {
        const nextDepth = noteHistoryDepthRef.current + 1;
        noteHistoryDepthRef.current = nextDepth;
        window.history.pushState(
          { slNotePageId: selectedPageId, slNoteDepth: nextDepth },
          "",
          target,
        );
      } else {
        noteHistoryDepthRef.current = 0;
        window.history.replaceState({ ...window.history.state, slNoteDepth: 0 }, "", target);
      }
    }
  }, [selectedPageId, newParam]);

  const returnToList = React.useCallback(
    (fromPageId?: string | null) => {
      setView("tree");
      setReturnPageId(fromPageId ?? null);
      if (noteHistoryDepthRef.current > 0) {
        window.history.go(-noteHistoryDepthRef.current);
      } else {
        setSelectedPageId(null);
      }
    },
    [setSelectedPageId, setView],
  );

  const selectedExists = selectedPageId
    ? pages.some((page) => page.id === selectedPageId && !isEffectivelyHidden(pages, selectedPageId, ["trashed"]))
    : false;

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (searchQuery.trim()) setView("search");
  };

  const openPage = (page: NotePageMeta) => {
    setReturnPageId(null);
    setSelectedPageId(page.id);
    setView("tree");
  };

  const activePages = pages.filter((page) => page.status === "active");
  const favorites = activePages.filter((page) => page.isFavorite);
  const recent = [...activePages].sort((a, b) => b.updatedAt.toMillis() - a.updatedAt.toMillis()).slice(0, 5);
  const tags = [...new Set(activePages.flatMap((page) => meta.get(page.id)?.tags ?? []))].sort();

  return (
    <div
      className={cn("flex h-full bg-background print:block print:h-auto print:bg-white", focusMode && "bg-transparent")}
      data-note-bg={prefs.noteBg}
    >
      {!focusMode && (
      <aside
        style={{ "--notes-sidebar-width": `${effectiveSidebarWidth}px` } as React.CSSProperties}
        className={cn(
          "flex w-full shrink-0 flex-col bg-card transition-transform duration-200 print:hidden",
          "fixed inset-0 z-20 overflow-hidden md:relative md:inset-auto md:z-auto md:w-[var(--notes-sidebar-width)] md:overflow-visible md:border-r md:border-border md:translate-x-0",
          selectedPageId ? "max-md:hidden" : entryDirection === "from-note" && "page-enter-from-left-phone",
          !selectedPageId ? "translate-x-0" : "-translate-x-full md:translate-x-0",
          sidebarCollapsed && "md:w-12"
        )}
      >
        {/* Desktop only: the slim rail shown when the page list is collapsed. */}
        {sidebarCollapsed && (
          <div className="hidden flex-1 flex-col items-center gap-1.5 p-2 md:flex">
            <AppTooltip label={`Expand page list (${NOTES_LIST_SHORTCUT_LABEL})`} side="right">
              <button
                type="button"
                onClick={() => { setSidebarCollapsed(false); setView("tree"); }}
                className="cursor-pointer rounded p-2 hover:bg-secondary"
                aria-label="Expand page list"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            </AppTooltip>
            <AppTooltip label="Pages" side="right">
              <button
                type="button"
                onClick={() => { setSidebarCollapsed(false); setView("tree"); }}
                className={cn(
                  "cursor-pointer rounded p-2 transition-colors",
                  view === "tree" ? "bg-primary/20 text-primary" : "hover:bg-secondary"
                )}
                aria-label="Open page list"
              >
                <BookOpen className="h-4 w-4" />
              </button>
            </AppTooltip>
            <AppTooltip label="Archive" side="right">
              <button
                type="button"
                onClick={() => { setSidebarCollapsed(false); setView("archive"); }}
                className={cn(
                  "cursor-pointer rounded p-2 transition-colors",
                  view === "archive" ? "bg-primary/20 text-primary" : "hover:bg-secondary"
                )}
                aria-label="Open archive"
              >
                <Archive className="h-4 w-4" />
              </button>
            </AppTooltip>
            <AppTooltip label="Trash" side="right">
              <button
                type="button"
                onClick={() => { setSidebarCollapsed(false); setView("trash"); }}
                className={cn(
                  "cursor-pointer rounded p-2 transition-colors",
                  view === "trash" ? "bg-primary/20 text-primary" : "hover:bg-secondary"
                )}
                aria-label="Open trash"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </AppTooltip>
            <AppTooltip label={newPageAvail.reason ?? "New page"} side="right" touch={Boolean(newPageAvail.reason)}>
              <button
                type="button"
                aria-disabled={!newPageAvail.allowed || undefined}
                onClick={() => {
                  if (newPageAvail.allowed) void handleCreateNewPage(null);
                }}
                className={cn(
                  "rounded p-2 text-foreground/70 transition-colors",
                  newPageAvail.allowed
                    ? "cursor-pointer hover:bg-secondary hover:text-foreground"
                    : "cursor-not-allowed opacity-50",
                )}
                aria-label={newPageAvail.reason ? `New page (${newPageAvail.reason})` : "New page"}
              >
                <FilePlus2 className="h-4 w-4" />
              </button>
            </AppTooltip>
            <AppTooltip
              label={subpageAvail.reason ? `New subpage — ${subpageAvail.reason}` : "New subpage"}
              side="right"
              touch={Boolean(subpageAvail.reason)}
            >
              <button
                type="button"
                aria-disabled={!subpageAvail.allowed || undefined}
                onClick={() => {
                  if (subpageAvail.allowed) void handleCreateNewPage(selectedPageId);
                }}
                className={cn(
                  "rounded p-2 text-foreground/70 transition-colors",
                  subpageAvail.allowed
                    ? "cursor-pointer hover:bg-secondary hover:text-foreground"
                    : "cursor-not-allowed opacity-50",
                )}
                aria-label={subpageAvail.reason ? `New subpage (${subpageAvail.reason})` : "New subpage"}
              >
                <CornerDownRight className="h-4 w-4" />
              </button>
            </AppTooltip>
            <AppTooltip label="From template" side="right">
              <button
                type="button"
                onClick={() => setTemplatesOpen(true)}
                className="cursor-pointer rounded p-2 text-foreground/70 transition-colors hover:bg-secondary hover:text-foreground"
                aria-label="From template"
              >
                <LayoutTemplate className="h-4 w-4" />
              </button>
            </AppTooltip>
          </div>
        )}
        {/* The list itself. No title bar: the app sidebar already says you are in Notes. */}
        <div className={cn("flex min-h-0 flex-1 flex-col overflow-hidden", sidebarCollapsed && "md:hidden")}>
            <form onSubmit={handleSearch} className="flex items-center gap-1 border-b border-border p-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search notes…"
                  aria-label="Search notes"
                  className="w-full min-w-0 rounded-md border border-input bg-background py-1.5 pl-8 pr-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              {returnPageId && !selectedPageId && (
                <button
                  type="button"
                  onClick={() => {
                    const target = returnPageId;
                    setReturnPageId(null);
                    setSelectedPageId(target);
                  }}
                  className="inline-flex h-11 shrink-0 cursor-pointer items-center rounded-md px-2.5 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground md:hidden"
                >
                  Cancel
                </button>
              )}
              <AppTooltip label={`Collapse page list (${NOTES_LIST_SHORTCUT_LABEL})`}>
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(true)}
                  className="hidden shrink-0 cursor-pointer rounded p-1.5 hover:bg-secondary md:inline-flex"
                  aria-label="Collapse page list"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              </AppTooltip>
            </form>

            <nav className="flex min-w-0 items-center gap-1 border-b border-border px-2 py-1" role="tablist" aria-label="Note views">
              {[
                { id: "tree" as const, label: "Pages", icon: BookOpen },
                { id: "archive" as const, label: "Archive", icon: Archive },
                { id: "trash" as const, label: "Trash", icon: Trash2 },
              ].map((tab) => {
                const isActive = view === tab.id;
                const noTabActive = view === "search";
                return (
                  <AppTooltip key={tab.id} label={isActive ? undefined : tab.label}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={tab.label}
                      onClick={() => { setView(tab.id); setTagFilter(null); }}
                      className={cn(
                        "flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
                        isActive
                          ? "min-w-0 flex-1 bg-primary/20 text-primary"
                          : noTabActive
                            ? "min-w-0 flex-1 text-foreground/70 hover:bg-secondary hover:text-foreground"
                            : "shrink-0 text-foreground/70 hover:bg-secondary hover:text-foreground",
                      )}
                    >
                      <tab.icon className="h-3.5 w-3.5 shrink-0" />
                      {isActive && <span className="truncate">{tab.label}</span>}
                    </button>
                  </AppTooltip>
                );
              })}
            </nav>

            <div
              ref={listScrollRef}
              className="flex-1 overflow-y-auto pb-[calc(var(--bottom-nav-space)+var(--bottom-nav-extra))] md:pb-0"
            >
              {loadError && (
                <div className="m-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs">
                  <p className="font-medium text-destructive">{loadError}</p>
                  <button
                    type="button"
                    onClick={() => void loadPages(uid)}
                    className="mt-1 cursor-pointer rounded border border-border px-2 py-1 hover:bg-secondary"
                  >
                    Retry
                  </button>
                </div>
              )}
              {pagesFromCache && (
                <div className="px-2 pt-2">
                  <OfflineCopyBadge fromCache={pagesFromCache} />
                </div>
              )}

              {view === "tree" && (
                <div key="tree" className="page-enter-rise">
                  <div className="flex items-center gap-1.5 border-b border-border p-2">
                    <AppTooltip label={newPageAvail.reason ?? (isCompactActions ? "New page" : undefined)} touch={Boolean(newPageAvail.reason)}>
                      <button
                        type="button"
                        aria-disabled={!newPageAvail.allowed || undefined}
                        onClick={() => {
                          if (newPageAvail.allowed) void handleCreateNewPage(null);
                        }}
                        aria-label={newPageAvail.reason ? `New page (${newPageAvail.reason})` : "New page"}
                        className={cn(
                          "flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md border border-border/70 px-2 py-1.5 text-xs font-medium text-foreground/80 transition-colors",
                          newPageAvail.allowed
                            ? "cursor-pointer hover:bg-secondary hover:text-foreground"
                            : "cursor-not-allowed opacity-50",
                        )}
                      >
                        <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
                        {!isCompactActions && <span className="truncate">New page</span>}
                      </button>
                    </AppTooltip>
                    <AppTooltip
                      label={
                        subpageAvail.reason
                          ? `New subpage — ${subpageAvail.reason}`
                          : isCompactActions
                            ? "New subpage"
                            : undefined
                      }
                      touch={Boolean(subpageAvail.reason)}
                    >
                      <button
                        type="button"
                        aria-disabled={!subpageAvail.allowed || undefined}
                        onClick={() => {
                          if (subpageAvail.allowed) void handleCreateNewPage(selectedPageId);
                        }}
                        aria-label={subpageAvail.reason ? `New subpage (${subpageAvail.reason})` : "New subpage"}
                        className={cn(
                          "flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md border border-border/70 px-2 py-1.5 text-xs font-medium text-foreground/80 transition-colors",
                          subpageAvail.allowed
                            ? "cursor-pointer hover:bg-secondary hover:text-foreground"
                            : "cursor-not-allowed opacity-50",
                        )}
                      >
                        <CornerDownRight className="h-3.5 w-3.5 shrink-0" />
                        {!isCompactActions && <span className="truncate">Subpage</span>}
                      </button>
                    </AppTooltip>
                    <AppTooltip label={isCompactActions ? "From template" : undefined}>
                      <button
                        type="button"
                        onClick={() => setTemplatesOpen(true)}
                        aria-label="From template"
                        className="flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border/70 px-2 py-1.5 text-xs font-medium text-foreground/80 transition-colors hover:bg-secondary hover:text-foreground"
                      >
                        <LayoutTemplate className="h-3.5 w-3.5 shrink-0" />
                        {!isCompactActions && <span className="truncate">Template</span>}
                      </button>
                    </AppTooltip>
                  </div>

                  {(favorites.length > 0 || recent.length > 0) && (
                    <div className="flex flex-col gap-2 border-b border-border p-2">
                      {favorites.length > 0 && (
                        <SidebarSection title="Favorites" icon={<Star className="h-3 w-3 shrink-0 fill-current text-yellow-500" />}>
                          {favorites.slice(0, 5).map((page) => (
                            <SidebarPageRow key={page.id} page={page} title={meta.get(page.id)?.title ?? "Untitled"} onClick={() => openPage(page)} />
                          ))}
                        </SidebarSection>
                      )}
                      {recent.length > 0 && (
                        <SidebarSection
                          title="Recent"
                          icon={<Clock className="h-3 w-3 shrink-0" />}
                          defaultOpen={false}
                          trailing={relativeTimeLabel(recent[0].updatedAt)}
                        >
                          {recent.map((page) => (
                            <SidebarPageRow
                              key={page.id}
                              page={page}
                              title={meta.get(page.id)?.title ?? "Untitled"}
                              metaLabel={relativeTimeLabel(page.updatedAt)}
                              onClick={() => openPage(page)}
                            />
                          ))}
                        </SidebarSection>
                      )}
                    </div>
                  )}

                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 border-b border-border p-2">
                      {tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setTagFilter((current) => (current === tag ? null : tag))}
                          className={cn(
                            "cursor-pointer rounded-full px-2 py-0.5 text-xs",
                            tagFilter === tag ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-secondary"
                          )}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  )}

                  {tagFilter ? (
                    <div className="p-2">
                      <div className="mb-2 flex items-center justify-between px-1 text-xs text-muted-foreground">
                        <span>Tagged #{tagFilter}</span>
                        <button type="button" onClick={() => setTagFilter(null)} className="cursor-pointer underline">Clear</button>
                      </div>
                      {activePages
                        .filter((page) => (meta.get(page.id)?.tags ?? []).includes(tagFilter))
                        .map((page) => (
                          <SidebarPageRow key={page.id} page={page} title={meta.get(page.id)?.title ?? "Untitled"} onClick={() => openPage(page)} />
                        ))}
                    </div>
                  ) : (
                    <PageTree uid={uid} />
                  )}
                </div>
              )}
              {view === "archive" && <div key="archive" className="page-enter-rise"><PageTree uid={uid} mode="archive" /></div>}
              {view === "trash" && <div key="trash" className="page-enter-rise"><TrashView uid={uid} /></div>}
              {view === "search" && <div key="search" className="page-enter-rise"><SearchResults uid={uid} query={searchQuery} /></div>}
            </div>
        </div>
        {!sidebarCollapsed && (
          <AppTooltip
            label="Drag to resize sidebar (double-click to reset)"
            side="right"
            disabled={liveSidebarWidth !== null}
          >
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize notes sidebar"
              aria-valuemin={NOTES_SIDEBAR_MIN_PX}
              aria-valuemax={NOTES_SIDEBAR_MAX_PX}
              aria-valuenow={effectiveSidebarWidth}
              tabIndex={0}
              onPointerDown={startSidebarResize}
              onDoubleClick={() => persistSidebarWidth(NOTES_SIDEBAR_DEFAULT_PX)}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  persistSidebarWidth(effectiveSidebarWidth - 16);
                } else if (event.key === "ArrowRight") {
                  event.preventDefault();
                  persistSidebarWidth(effectiveSidebarWidth + 16);
                } else if (event.key === "Home") {
                  event.preventDefault();
                  persistSidebarWidth(NOTES_SIDEBAR_DEFAULT_PX);
                }
              }}
              className="group/resize absolute -right-1 top-0 z-20 hidden h-full w-2 cursor-col-resize items-center justify-center touch-none focus:outline-none md:flex"
            >
              <span
                className={cn(
                  "h-full w-[2px] transition-colors",
                  liveSidebarWidth !== null
                    ? "bg-primary"
                    : "bg-transparent group-hover/resize:bg-primary/60 group-focus-visible/resize:bg-primary",
                )}
              />
            </div>
          </AppTooltip>
        )}
      </aside>
      )}

      <main
        className={cn(
          "flex min-w-0 flex-1 flex-col print:block print:overflow-visible",
          !selectedPageId && "max-md:hidden",
          selectedPageId && entryDirection === "from-list" && "page-enter-from-right",
        )}
      >

        {loading && pages.length === 0 ? (
          <EditorSkeleton />
        ) : selectedPageId && !selectedExists ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-muted-foreground">
            <div>
              <BookOpen className="mx-auto mb-4 h-12 w-12 opacity-50" />
              <p className="text-lg">This page was moved to Trash or doesn&apos;t exist</p>
              <div className="mt-4 flex justify-center gap-2">
                <button type="button" onClick={() => setView("trash")} className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-sm hover:bg-secondary">
                  Open Trash
                </button>
                <button type="button" onClick={() => { setSelectedPageId(null); setView("tree"); }} className="cursor-pointer rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90">
                  Go to Note
                </button>
              </div>
            </div>
          </div>
        ) : selectedPageId ? (
          <>
            <PageEditor key={selectedPageId} uid={uid} pageId={selectedPageId} />
            <NoteBottomBar
              navRef={setNoteNavElement}
              hidden={focusMode || keyboardOpen || reading}
              resetKey={selectedPageId}
              menuAttention={menuAttention}
              newPageDisabled={!newPageAvail.allowed}
              newPageDisabledReason={newPageAvail.reason}
              newSubpageDisabled={!subpageAvail.allowed}
              newSubpageDisabledReason={subpageAvail.reason}
              onMenu={openMenu}
              onNotes={() => returnToList(null)}
              onNewPage={() => void handleCreateNewPage(null)}
              onNewSubpage={() => void handleCreateNewPage(selectedPageId)}
              onFromTemplate={() => setTemplatesOpen(true)}
              onReplace={() => window.dispatchEvent(new Event("sl:note-find-replace"))}
              onRead={() => window.dispatchEvent(new Event("sl:note-reading"))}
            />
          </>
        ) : (
          <div
            className="note-surface flex h-full items-center justify-center p-6 text-center"
            data-note-bg={prefs.noteBg}
            data-note-font={prefs.noteFont}
          >
            <div className="note-column max-w-md py-12">
              <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl border border-border bg-card/60">
                <BookOpen className="h-7 w-7 text-muted-foreground" />
              </div>
              <h2 className="text-xl font-semibold text-foreground">Your notes start here</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Pick a page from the list, or start something new. Everything is encrypted on this device before it is stored.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <AppTooltip label={newPageAvail.reason ?? undefined} touch={Boolean(newPageAvail.reason)}>
                  <button
                    type="button"
                    aria-disabled={!newPageAvail.allowed || undefined}
                    aria-label={newPageAvail.reason ? `New page (${newPageAvail.reason})` : undefined}
                    onClick={() => {
                      if (newPageAvail.allowed) void handleCreateNewPage(null);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground",
                      newPageAvail.allowed
                        ? "cursor-pointer hover:bg-primary/90"
                        : "cursor-not-allowed opacity-55",
                    )}
                  >
                    <Plus className="h-4 w-4" /> New page
                  </button>
                </AppTooltip>
                <AppTooltip label={subpageAvail.reason ?? undefined} touch={Boolean(subpageAvail.reason)}>
                  <button
                    type="button"
                    aria-disabled={!subpageAvail.allowed || undefined}
                    aria-label={subpageAvail.reason ? `New subpage (${subpageAvail.reason})` : undefined}
                    onClick={() => {
                      if (subpageAvail.allowed) void handleCreateNewPage(selectedPageId);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium",
                      subpageAvail.allowed
                        ? "cursor-pointer hover:bg-secondary"
                        : "cursor-not-allowed opacity-55",
                    )}
                  >
                    <CornerDownRight className="h-4 w-4" /> New subpage
                  </button>
                </AppTooltip>
                <button
                  type="button"
                  onClick={() => setTemplatesOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-secondary"
                >
                  <LayoutTemplate className="h-4 w-4" /> From template
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      <TemplatesDialog uid={uid} open={templatesOpen} onOpenChange={setTemplatesOpen} />
    </div>
  );
}

function SidebarSection({
  title,
  icon,
  defaultOpen = true,
  trailing,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  defaultOpen?: boolean;
  trailing?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-1 px-1 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
      >
        {open ? <ChevronRight className="h-3 w-3 shrink-0 rotate-90" /> : <ChevronRight className="h-3 w-3 shrink-0" />}
        {icon}
        <span className="truncate">{title}</span>
        {trailing && (
          <span className="ml-auto shrink-0 font-normal normal-case tracking-normal text-xs text-muted-foreground/80">
            {trailing}
          </span>
        )}
      </button>
      {open && <div className="mt-0.5 space-y-0.5">{children}</div>}
    </div>
  );
}

function SidebarPageRow({
  page,
  title,
  metaLabel,
  onClick,
}: {
  page: NotePageMeta;
  title: string;
  metaLabel?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded px-2 py-1 text-left text-xs text-foreground/80 hover:bg-secondary"
    >
      {page.isFavorite && <Star className="h-3 w-3 shrink-0 fill-current text-yellow-500" />}
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {metaLabel && <span className="shrink-0 text-xs text-muted-foreground">{metaLabel}</span>}
    </button>
  );
}
