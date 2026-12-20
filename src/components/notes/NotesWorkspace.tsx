"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { PageTree } from "./PageTree";
import { PageEditor } from "./PageEditor";
import { TrashView } from "./TrashView";
import { SearchResults } from "./SearchResults";
import { TemplatesDialog } from "./TemplatesDialog";
import { useNotesStore } from "./notesStore";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { shouldCreateNewNoteFromQuery } from "@/lib/notes/offlineNotes";
import { isEffectivelyHidden } from "@/lib/notes/tree";
import { useAppChrome } from "@/components/layout/AppChromeContext";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import { cn } from "@/lib/utils";
import {
  Archive,
  BookOpen,
  ChevronRight,
  Clock,
  LayoutTemplate,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { NotePageMeta } from "@/types";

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
    sidebarOpen,
    setSidebarOpen,
    pages,
    pagesFromCache,
    meta,
    loading,
    loadError,
    loadPages,
    createNewPage,
  } = useNotesStore();
  const searchParams = useSearchParams();
  const newParam = searchParams.get("new");
  const newHandledRef = React.useRef(false);
  const [templatesOpen, setTemplatesOpen] = React.useState(false);
  const [tagFilter, setTagFilter] = React.useState<string | null>(null);
  const { focusMode } = useAppChrome();
  const { prefs } = useGeneralPrefs();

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

  React.useEffect(() => {
    if (newParam === "1" && !newHandledRef.current) return;
    const target = selectedPageId ? `/notes/${selectedPageId}` : "/notes";
    if (window.location.pathname !== target || window.location.search) {
      window.history.replaceState(null, "", target);
    }
  }, [selectedPageId, newParam]);

  const selectedExists = selectedPageId
    ? pages.some((page) => page.id === selectedPageId && !isEffectivelyHidden(pages, selectedPageId, ["trashed"]))
    : false;

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (searchQuery.trim()) setView("search");
  };

  const openPage = (page: NotePageMeta) => {
    setSelectedPageId(page.id);
    setView("tree");
  };

  const activePages = pages.filter((page) => page.status === "active");
  const favorites = activePages.filter((page) => page.isFavorite);
  const recent = [...activePages].sort((a, b) => b.updatedAt.toMillis() - a.updatedAt.toMillis()).slice(0, 10);
  const tags = [...new Set(activePages.flatMap((page) => meta.get(page.id)?.tags ?? []))].sort();

  return (
    <div className={cn("flex h-full bg-background", focusMode && "bg-transparent")}>
      {!focusMode && (
      <aside
        className={cn(
          "z-40 flex w-72 flex-col border-r border-border bg-card transition-transform duration-200",
          "fixed inset-y-0 left-0 md:static md:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
          sidebarCollapsed && "md:w-12"
        )}
      >
        {/* Desktop only: the slim rail shown when the page list is collapsed. */}
        {sidebarCollapsed && (
          <div className="hidden flex-1 flex-col items-center gap-2 p-2 md:flex">
            <button
              type="button"
              onClick={() => { setSidebarCollapsed(false); setView("tree"); }}
              className="cursor-pointer rounded p-2 hover:bg-secondary"
              aria-label="Expand page list"
              title="Expand page list"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => { setSidebarCollapsed(false); setView("tree"); }}
              className="cursor-pointer rounded p-2 hover:bg-secondary"
              aria-label="Open page list"
              title="Pages"
            >
              <BookOpen className="h-4 w-4" />
            </button>
          </div>
        )}
        {/* The list itself. No title bar: the app sidebar already says you are in Notes. */}
        <div className={cn("flex min-h-0 flex-1 flex-col", sidebarCollapsed && "md:hidden")}>
            <form onSubmit={handleSearch} className="flex items-center gap-1.5 border-b border-border p-2">
              <div className="relative min-w-0 flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search notes…"
                  aria-label="Search notes"
                  className="w-full rounded-md border border-input bg-background py-1.5 pl-9 pr-3 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="cursor-pointer rounded p-1.5 hover:bg-secondary md:hidden"
                aria-label="Close page list"
              >
                <X className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                className="hidden cursor-pointer rounded p-1.5 hover:bg-secondary md:inline-flex"
                aria-label="Collapse page list"
                title="Collapse page list"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </form>

            <nav className="flex gap-1 border-b border-border px-2 py-1" role="tablist" aria-label="Note views">
              {[
                { id: "tree" as const, label: "Pages", icon: BookOpen },
                { id: "archive" as const, label: "Archive", icon: Archive },
                { id: "trash" as const, label: "Trash", icon: Trash2 },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={view === tab.id}
                  onClick={() => { setView(tab.id); setTagFilter(null); }}
                  className={cn(
                    "flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                    view === tab.id ? "bg-primary text-primary-foreground" : "text-foreground/70 hover:bg-secondary"
                  )}
                >
                  <tab.icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              ))}
            </nav>

            <div className="flex-1 overflow-y-auto">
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
                <>
                  {(favorites.length > 0 || recent.length > 0) && (
                    <div className="border-b border-border p-2">
                      {favorites.length > 0 && (
                        <SidebarSection title="Favorites" icon={<Star className="h-3 w-3 fill-current text-yellow-500" />}>
                          {favorites.slice(0, 5).map((page) => (
                            <SidebarPageRow key={page.id} page={page} title={meta.get(page.id)?.title ?? "Untitled"} onClick={() => openPage(page)} />
                          ))}
                        </SidebarSection>
                      )}
                      {recent.length > 0 && (
                        <SidebarSection title="Recent" icon={<Clock className="h-3 w-3" />}>
                          {recent.map((page) => (
                            <SidebarPageRow key={page.id} page={page} title={meta.get(page.id)?.title ?? "Untitled"} onClick={() => openPage(page)} />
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
                            "cursor-pointer rounded-full px-2 py-0.5 text-[10px]",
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
                </>
              )}
              {view === "archive" && <PageTree uid={uid} mode="archive" />}
              {view === "trash" && <TrashView uid={uid} />}
              {view === "search" && <SearchResults uid={uid} query={searchQuery} />}
            </div>

            {view === "tree" && (
              <div className="flex flex-col gap-2 border-t border-border p-3">
                <button
                  type="button"
                  onClick={async () => {
                    const pageId = await createNewPage(uid);
                    if (pageId) {
                      setSelectedPageId(pageId);
                      setView("tree");
                    }
                  }}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  <Plus className="h-4 w-4" />
                  <span>New Page</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTemplatesOpen(true)}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-secondary"
                >
                  <LayoutTemplate className="h-4 w-4" />
                  <span>From template</span>
                </button>
              </div>
            )}
        </div>
      </aside>
      )}

      {!focusMode && sidebarOpen && (
        <button
          type="button"
          aria-label="Close page list"
          className="fixed inset-0 z-30 cursor-pointer bg-black/40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        {!focusMode && (
          <div className="flex h-10 items-center border-b border-border px-2 md:hidden">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="inline-flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm font-medium hover:bg-secondary"
              aria-label="Open page list"
            >
              <Menu className="h-4 w-4" />
              Pages
            </button>
          </div>
        )}

        {loading && pages.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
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
          <PageEditor key={selectedPageId} uid={uid} pageId={selectedPageId} />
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
                <button
                  type="button"
                  onClick={async () => {
                    const pageId = await createNewPage(uid);
                    if (pageId) {
                      setSelectedPageId(pageId);
                      setView("tree");
                    }
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  <Plus className="h-4 w-4" /> New page
                </button>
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

function SidebarSection({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(true);
  return (
    <div className="mb-2">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full cursor-pointer items-center gap-1 px-1 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {open ? <ChevronRight className="h-3 w-3 rotate-90" /> : <ChevronRight className="h-3 w-3" />}
        {icon}
        {title}
      </button>
      {open && <div className="space-y-0.5">{children}</div>}
    </div>
  );
}

function SidebarPageRow({ page, title, onClick }: { page: NotePageMeta; title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full cursor-pointer items-center gap-1.5 rounded px-2 py-1 text-left text-xs text-foreground/80 hover:bg-secondary"
    >
      {page.isFavorite && <Star className="h-3 w-3 fill-current text-yellow-500" />}
      <span className="truncate">{title}</span>
    </button>
  );
}
