"use client";

import * as React from "react";
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useNotesStore } from "./notesStore";
import {
  depthOf,
  effectiveParents,
  getSubtreeIds,
  indentTarget,
  isEffectivelyHidden,
  orderBetween,
  outdentTarget,
  type PageNode,
} from "@/lib/notes/tree";
import { dropPositionFor, type DropPosition } from "@/lib/notes/treeDrop";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Archive,
  ChevronRight,
  FileText,
  FolderOpen,
  GripVertical,
  MoreHorizontal,
  Plus,
  Search,
  Star,
} from "lucide-react";
import type { NotePageMeta } from "@/types";

interface Row {
  page: NotePageMeta;
  title: string;
  depth: number;
  hasChildren: boolean;
  parentId: string | null;
}

export function PageTree({ uid, mode = "active" }: { uid: string; mode?: "active" | "archive" }) {
  const {
    pages,
    meta,
    selectedPageId,
    setSelectedPageId,
    togglePageExpanded,
    isPageExpanded,
    createNewPage,
    movePage,
    movePageWithRebalance,
    deletePage,
    toggleFavorite,
    toggleArchive,
    duplicatePage,
    savePageText,
  } = useNotesStore();

  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameValue, setRenameValue] = React.useState("");
  const [movingId, setMovingId] = React.useState<string | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const overRect = over.rect;
    // Use the pointer, not the dragged row's centre, so the top/middle/bottom
    // third matches what the user is actually hovering.
    const startY =
      "clientY" in event.activatorEvent && typeof event.activatorEvent.clientY === "number"
        ? event.activatorEvent.clientY
        : null;
    const activeRect = active.rect.current.translated;
    const pointerY = startY !== null ? startY + event.delta.y : activeRect ? activeRect.top + activeRect.height / 2 : null;
    let position: DropPosition = "inside";
    if (pointerY !== null && overRect.height > 0) {
      position = dropPositionFor((pointerY - overRect.top) / overRect.height);
    }
    void movePageWithRebalance(uid, String(active.id), String(over.id), position);
  };

  const parents = React.useMemo(() => effectiveParents(pages), [pages]);
  const visibleIds = React.useMemo(() => {
    const hiddenStatuses: PageNode["status"][] = mode === "archive" ? ["trashed"] : ["trashed", "archived"];
    return new Set(
      pages
        .filter((page) => (mode === "archive" ? page.status === "archived" : page.status === "active"))
        .filter((page) => !isEffectivelyHidden(pages, page.id, hiddenStatuses))
        .map((page) => page.id)
    );
  }, [pages, mode]);

  const children = React.useMemo(() => {
    const map = new Map<string, NotePageMeta[]>();
    for (const page of pages) {
      if (!visibleIds.has(page.id)) continue;
      const parent = parents.get(page.id) ?? null;
      const key = parent && visibleIds.has(parent) ? parent : "root";
      const arr = map.get(key) ?? [];
      arr.push(page);
      map.set(key, arr);
    }
    for (const arr of map.values()) arr.sort((a, b) => a.order - b.order);
    return map;
  }, [pages, parents, visibleIds]);

  const titleOf = React.useCallback(
    (page: NotePageMeta) => meta.get(page.id)?.title ?? "Untitled",
    [meta]
  );

  const startRename = (page: NotePageMeta) => {
    setRenamingId(page.id);
    setRenameValue(titleOf(page));
  };

  const commitRename = async (pageId: string) => {
    const next = renameValue.trim() || "Untitled";
    setRenamingId(null);
    const page = pages.find((item) => item.id === pageId);
    if (page && next !== titleOf(page)) {
      await savePageText(uid, pageId, { title: next }).catch(() => {});
    }
  };

  const moveUpDown = async (page: NotePageMeta, direction: -1 | 1) => {
    const parentId = parents.get(page.id) ?? null;
    const siblings = [...(children.get(parentId ?? "root") ?? [])];
    const index = siblings.findIndex((item) => item.id === page.id);
    if (direction < 0) {
      const previous = siblings[index - 1];
      if (!previous) return;
      const beforePrevious = siblings[index - 2];
      await movePage(uid, page.id, parentId, orderBetween(beforePrevious?.order ?? null, previous.order));
    } else {
      const next = siblings[index + 1];
      if (!next) return;
      const afterNext = siblings[index + 2];
      await movePage(uid, page.id, parentId, orderBetween(next.order, afterNext?.order ?? null));
    }
  };

  const indent = async (page: NotePageMeta) => {
    const parentId = parents.get(page.id) ?? null;
    const siblings = children.get(parentId ?? "root") ?? [];
    const target = indentTarget(siblings, page.id);
    if (target) await movePage(uid, page.id, target.parentId, target.order);
  };

  const outdent = async (page: NotePageMeta) => {
    const target = outdentTarget(pages, page.id);
    if (target) await movePage(uid, page.id, target.parentId, target.order);
  };

  const moveFocus = (current: HTMLElement, direction: -1 | 1) => {
    const rows = Array.from(containerRef.current?.querySelectorAll<HTMLElement>("[data-page-row]") ?? []);
    const index = rows.indexOf(current);
    const next = rows[index + direction];
    next?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, row: Row) => {
    const page = row.page;
    if (event.key === "Enter") {
      event.preventDefault();
      setSelectedPageId(page.id);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      if (event.altKey) void moveUpDown(page, event.key === "ArrowUp" ? -1 : 1);
      else moveFocus(event.currentTarget, event.key === "ArrowUp" ? -1 : 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (row.hasChildren && !isPageExpanded(page.id)) togglePageExpanded(page.id);
      else {
        const firstChild = (children.get(page.id) ?? [])[0];
        if (firstChild) {
          containerRef.current
            ?.querySelector<HTMLElement>(`[data-page-row][data-page-id="${firstChild.id}"]`)
            ?.focus();
        }
      }
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (row.hasChildren && isPageExpanded(page.id)) togglePageExpanded(page.id);
      else if (row.parentId) {
        containerRef.current
          ?.querySelector<HTMLElement>(`[data-page-row][data-page-id="${row.parentId}"]`)
          ?.focus();
      }
    } else if (event.key === "Tab") {
      event.preventDefault();
      if (event.shiftKey) void outdent(page);
      else void indent(page);
    } else if (event.key === "F2") {
      event.preventDefault();
      startRename(page);
    }
  };

  const renderRow = (page: NotePageMeta, depth: number): React.ReactNode => {
    const rowChildren = children.get(page.id) ?? [];
    const hasChildren = rowChildren.length > 0;
    const expanded = isPageExpanded(page.id);
    const selected = selectedPageId === page.id;
    const info = meta.get(page.id);
    const row: Row = {
      page,
      title: info?.title ?? "Untitled",
      depth,
      hasChildren,
      parentId: parents.get(page.id) ?? null,
    };

    return (
      <div key={page.id}>
        <TreeRow id={page.id} title={row.title} enabled={mode === "active"}>
          {(handle) => (
        <div className="group relative">
          <div
            data-page-row
            data-page-id={page.id}
            role="treeitem"
            aria-level={depth + 1}
            aria-selected={selected}
            aria-expanded={hasChildren ? expanded : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => setSelectedPageId(page.id)}
            onKeyDown={(event) => handleKeyDown(event, row)}
            className={cn(
              "flex cursor-pointer items-center gap-1 rounded-md py-1.5 pr-9 text-sm transition-colors",
              selected ? "bg-primary/20 text-primary" : "text-foreground/80 hover:bg-secondary"
            )}
            style={{ paddingLeft: `${8 + depth * 16}px` }}
          >
            {handle}
            {hasChildren ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  togglePageExpanded(page.id);
                }}
                className="flex-shrink-0 cursor-pointer rounded p-0.5 hover:bg-secondary/60"
                aria-label={expanded ? `Collapse ${row.title}` : `Expand ${row.title}`}
              >
                <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-90")} />
              </button>
            ) : (
              <span className="w-4 flex-shrink-0" />
            )}
            {page.isFavorite && <Star className="h-3.5 w-3.5 flex-shrink-0 fill-current text-yellow-500" />}
            {page.status === "archived" && <Archive className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />}
            <FileText className="h-3.5 w-3.5 flex-shrink-0" />
            {renamingId === page.id ? (
              <input
                autoFocus
                value={renameValue}
                onChange={(event) => setRenameValue(event.target.value)}
                onBlur={() => void commitRename(page.id)}
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void commitRename(page.id);
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    setRenamingId(null);
                  }
                }}
                aria-label="Page name"
                className="min-w-0 flex-1 rounded border border-input bg-background px-1 py-0.5 text-sm outline-none"
              />
            ) : (
              <span className="min-w-0 flex-1 truncate" title={info?.failed ? "This page can't be decrypted" : row.title}>
                {row.title}
              </span>
            )}
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                onClick={(event) => event.stopPropagation()}
                className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
                aria-label={`Page actions for ${row.title}`}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {mode === "active" && (
                <>
                  <DropdownMenuItem onSelect={() => void createNewPage(uid, page.id)}>
                    <Plus className="mr-2 h-4 w-4" /> New subpage
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => startRename(page)}>Rename</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void toggleFavorite(uid, page.id)}>
                    <Star className="mr-2 h-4 w-4" /> {page.isFavorite ? "Remove from favorites" : "Favorite"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setMovingId(page.id)}>Move to…</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void moveUpDown(page, -1)}>Move up</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void moveUpDown(page, 1)}>Move down</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void indent(page)}>Indent</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void outdent(page)}>Outdent</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void duplicatePage(uid, page.id)}>Duplicate</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void duplicatePage(uid, page.id, { withSubpages: true })}>
                    Duplicate with subpages
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void toggleArchive(uid, page.id)}>Archive</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void deletePage(uid, page.id)} className="text-destructive">
                    Move to Trash
                  </DropdownMenuItem>
                </>
              )}
              {mode === "archive" && (
                <>
                  <DropdownMenuItem onSelect={() => setSelectedPageId(page.id)}>Open</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void toggleArchive(uid, page.id)}>Restore from archive</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void deletePage(uid, page.id)} className="text-destructive">
                    Move to Trash
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
          )}
        </TreeRow>
        {hasChildren && expanded && <div role="group">{rowChildren.map((child) => renderRow(child, depth + 1))}</div>}
      </div>
    );
  };

  const roots = children.get("root") ?? [];

  return (
    <DndContext sensors={sensors} onDragEnd={mode === "active" ? handleDragEnd : undefined}>
    <div ref={containerRef} className="flex-1 overflow-y-auto p-2" role="tree" aria-label={mode === "archive" ? "Archived pages" : "Note pages"}>
      {roots.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center text-muted-foreground/50">
          <FolderOpen className="mb-2 h-12 w-12 opacity-30" />
          <p className="text-sm">{mode === "archive" ? "No archived pages" : "No pages yet"}</p>
          {mode === "active" && <p className="mt-1 text-xs">Click “New Page” to get started</p>}
        </div>
      ) : (
        roots.map((page) => renderRow(page, 0))
      )}

      {movingId && (
        <MoveToDialog
          uid={uid}
          pageId={movingId}
          onClose={() => setMovingId(null)}
        />
      )}
    </div>
    </DndContext>
  );
}

function TreeRow({
  id,
  title,
  enabled,
  children,
}: {
  id: string;
  title: string;
  enabled: boolean;
  children: (handle: React.ReactNode) => React.ReactNode;
}) {
  const { setNodeRef: setDragRef, setActivatorNodeRef, listeners, isDragging } = useDraggable({
    id,
    disabled: !enabled,
  });
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id, disabled: !enabled });
  const handle = enabled ? (
    <button
      ref={setActivatorNodeRef}
      type="button"
      onClick={(event) => event.stopPropagation()}
      aria-label={`Drag to move ${title}`}
      title="Drag to move"
      className="flex h-5 w-4 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground active:cursor-grabbing md:text-muted-foreground/0 md:group-hover:text-muted-foreground"
      {...listeners}
    >
      <GripVertical className="h-3.5 w-3.5" />
    </button>
  ) : (
    <span className="h-5 w-4 shrink-0" aria-hidden />
  );
  return (
    <div
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      className={cn(
        "rounded-md",
        isDragging && "opacity-40",
        isOver && !isDragging && "ring-2 ring-inset ring-primary/60"
      )}
    >
      {children(handle)}
    </div>
  );
}

function MoveToDialog({ uid, pageId, onClose }: { uid: string; pageId: string; onClose: () => void }) {
  const { pages, meta, movePage } = useNotesStore();
  const [search, setSearch] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const excluded = React.useMemo(() => new Set(getSubtreeIds(pages, pageId)), [pages, pageId]);
  const parents = React.useMemo(() => effectiveParents(pages), [pages]);
  const depthMap = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const page of pages) if (page.status === "active") map.set(page.id, depthOf(pages, page.id));
    return map;
  }, [pages]);

  const options = pages
    .filter((page) => page.status === "active" && !excluded.has(page.id))
    .filter((page) => {
      const title = meta.get(page.id)?.title ?? "";
      return search.trim() === "" || title.toLowerCase().includes(search.trim().toLowerCase());
    })
    .sort((a, b) => {
      const titleA = meta.get(a.id)?.title ?? "";
      const titleB = meta.get(b.id)?.title ?? "";
      return titleA.localeCompare(titleB);
    });

  const choose = async (parentId: string | null) => {
    setBusy(true);
    const siblings = pages
      .filter((page) => page.parentId === parentId && page.id !== pageId)
      .sort((a, b) => a.order - b.order);
    const last = siblings.reduce<number | null>((max, page) => (max === null || page.order > max ? page.order : max), null);
    const ok = await movePage(uid, pageId, parentId, orderBetween(last, null));
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Move page</DialogTitle>
          <DialogDescription>Choose a new parent. A page can never move inside itself.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filter pages…"
            aria-label="Filter pages"
            className="w-full rounded-md border border-input bg-background py-2 pl-9 pr-3 text-sm outline-none"
          />
        </div>
        <div className="max-h-64 overflow-y-auto rounded-md border border-border p-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void choose(null)}
            className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-secondary disabled:opacity-50"
          >
            Top level
          </button>
          {options.map((page) => (
            <button
              key={page.id}
              type="button"
              disabled={busy}
              onClick={() => void choose(page.id)}
              style={{ paddingLeft: `${8 + (depthMap.get(page.id) ?? 1) * 12}px` }}
              className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-secondary disabled:opacity-50"
            >
              <span className="line-clamp-1">{meta.get(page.id)?.title ?? "Untitled"}</span>
              <span className="block text-[10px] text-muted-foreground">{parents.get(page.id) ? "Nested page" : "Top level"}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
