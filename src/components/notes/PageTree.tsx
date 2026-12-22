"use client";

import * as React from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useNotesStore } from "./notesStore";
import { PageListSkeleton } from "./NoteSkeletons";
import { SyncDot } from "@/components/pwa/SyncDot";
import { useConnectivity } from "@/hooks/useConnectivity";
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
import { computeDropMove, dropFailureMessage, dropPositionFor, resolveTreeRowDropPosition, type DropPosition } from "@/lib/notes/treeDrop";
import { cn } from "@/lib/utils";
import { AppTooltip } from "@/components/ui/tooltip";
import { useConfirm } from "@/components/ui/confirm-provider";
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
  ChevronDown,
  ChevronRight,
  CloudOff,
  Download,
  FileText,
  FolderOpen,
  GripVertical,
  MoreHorizontal,
  Pin,
  PinOff,
  Plus,
  Search,
  Star,
} from "lucide-react";
import type { NotePageMeta } from "@/types";

/** Extra drop zones: the very start and the very end of the top level. */
const ROOT_START = "__root_start__";
const ROOT_END = "__root_end__";

/** Follow the pointer (what the user actually sees), not the dragged row's box. */
const collisionByPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : rectIntersection(args);
};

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
    cachedNoteIds,
    pinnedNoteIds,
    togglePinOffline,
    loading,
    loadPageBody,
  } = useNotesStore();
  const { isOffline } = useConnectivity();
  const confirm = useConfirm();

  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameValue, setRenameValue] = React.useState("");
  const [movingId, setMovingId] = React.useState<string | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const prefetchedRef = React.useRef<Map<string, number>>(new Map());
  const prefetchBody = React.useCallback(
    (pageId: string) => {
      if (isOffline) return;
      const now = Date.now();
      const last = prefetchedRef.current.get(pageId) ?? 0;
      if (now - last < 120_000) return;
      prefetchedRef.current.set(pageId, now);
      void loadPageBody(uid, pageId).catch(() => {
        prefetchedRef.current.delete(pageId);
      });
    },
    [isOffline, loadPageBody, uid],
  );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
  );

  /** What the user is doing right now, so the tree can say what a drop will do. */
  const [drag, setDrag] = React.useState<DragState | null>(null);
  const dragPositionRef = React.useRef<DropPosition | null>(null);
  const dragging = drag !== null;
  // One clear "grabbing" cursor everywhere (and no text selection) while a page is being dragged.
  React.useEffect(() => {
    if (!dragging) return;
    document.documentElement.classList.add("note-dragging");
    return () => document.documentElement.classList.remove("note-dragging");
  }, [dragging]);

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

  /** Where a drop would land. Uses the row's inner hitbox so list-item placeholders never flicker. */
  const resolveDrop = (event: DragMoveEvent | DragEndEvent): { targetId: string; position: DropPosition } | null => {
    const { active, over } = event;
    if (!over || active.id === over.id) return null;
    const activeId = String(active.id);
    const overId = String(over.id);
    // Start / end of the top level: "before the first" / "after the last" other top-level page.
    if (overId === ROOT_START || overId === ROOT_END) {
      const others = (children.get("root") ?? []).filter((page) => page.id !== activeId);
      const target = overId === ROOT_START ? others[0] : others[others.length - 1];
      if (!target) return null;
      return { targetId: target.id, position: overId === ROOT_START ? "before" : "after" };
    }
    const overRect = over.rect;
    const pointerY = pointerYOf(event.activatorEvent);
    const activeRect = active.rect.current.translated;
    const y = pointerY !== null ? pointerY + event.delta.y : activeRect ? activeRect.top + activeRect.height / 2 : null;
    const innerRow = containerRef.current?.querySelector<HTMLElement>(`[data-page-row][data-page-id="${overId}"]`);
    const innerRect = innerRow?.getBoundingClientRect();
    let position: DropPosition = "inside";
    if (innerRect && innerRect.height > 0) {
      position = resolveTreeRowDropPosition({
        pointerY: y,
        rowTop: innerRect.top,
        rowBottom: innerRect.bottom,
        currentPosition: dragPositionRef.current,
      });
    } else if (y !== null && overRect.height > 0) {
      position = dropPositionFor((y - overRect.top) / overRect.height);
    }
    return { targetId: overId, position };
  };

  const handleDragStart = (event: DragStartEvent) => {
    dragPositionRef.current = null;
    setDrag({ activeId: String(event.active.id), targetId: null, position: null, problem: null, edge: null });
  };

  const handleDragMove = (event: DragMoveEvent) => {
    const activeId = String(event.active.id);
    const drop = resolveDrop(event);
    let next: DragState;
    if (!drop) {
      next = { activeId, targetId: null, position: null, problem: null, edge: null };
    } else {
      const plan = computeDropMove(pages, activeId, drop.targetId, drop.position);
      next = {
        activeId,
        targetId: drop.targetId,
        position: drop.position,
        problem: plan.ok || plan.reason === "noop" ? null : dropFailureMessage(plan.reason),
        edge: event.over?.id === ROOT_START ? "start" : event.over?.id === ROOT_END ? "end" : null,
      };
    }
    dragPositionRef.current = next.position;
    setDrag((current) =>
      current &&
      current.targetId === next.targetId &&
      current.position === next.position &&
      current.problem === next.problem &&
      current.edge === next.edge
        ? current
        : next
    );
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const drop = resolveDrop(event);
    dragPositionRef.current = null;
    setDrag(null);
    if (!drop) return;
    const activeId = String(event.active.id);
    void movePageWithRebalance(uid, activeId, drop.targetId, drop.position).then((ok) => {
      // Show the result: a page dropped "inside" a collapsed page would otherwise seem to vanish.
      if (ok && drop.position === "inside" && !isPageExpanded(drop.targetId)) togglePageExpanded(drop.targetId);
    });
  };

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

  const togglePin = async (page: NotePageMeta) => {
    const subtree = getSubtreeIds(pages, page.id);
    const currentlyPinned = pinnedNoteIds.has(page.id);
    let pageIds = [page.id];
    if (subtree.length > 1) {
      const count = subtree.length - 1;
      const include = await confirm({
        title: currentlyPinned ? "Remove offline pin" : "Keep on this device",
        description: currentlyPinned
          ? `This note has ${count} subpage${count === 1 ? "" : "s"}. Remove the offline pin from them too?`
          : `This note has ${count} subpage${count === 1 ? "" : "s"}. Keep subpages on this device too?`,
        confirmLabel: "Include subpages",
        cancelLabel: "This note only",
      });
      if (include) pageIds = subtree;
    }
    await togglePinOffline(uid, page.id, { pageIds, pinned: !currentlyPinned });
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

    const dragTitle = drag ? (meta.get(drag.activeId)?.title ?? "Untitled") : "Untitled";

    return (
      <div key={page.id}>
        <TreeRow
          id={page.id}
          title={row.title}
          dragTitle={dragTitle}
          enabled={mode === "active"}
          dragging={dragging}
          depth={depth}
          indicator={drag && !drag.edge && drag.targetId === page.id && drag.activeId !== page.id ? { position: drag.position, problem: drag.problem } : null}
        >
          {(handle) => (
        <div className="group group/row relative">
          <div
            data-page-row
            data-page-id={page.id}
            role="treeitem"
            aria-level={depth + 1}
            aria-selected={selected}
            aria-expanded={hasChildren ? expanded : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => setSelectedPageId(page.id)}
            onMouseEnter={() => prefetchBody(page.id)}
            onPointerDown={() => prefetchBody(page.id)}
            onKeyDown={(event) => handleKeyDown(event, row)}
            className={cn(
              "flex cursor-pointer items-center gap-1 rounded-md py-1.5 pr-9 text-sm transition-colors",
              selected ? "bg-primary/20 text-primary" : "text-foreground/80 hover:bg-secondary"
            )}
            style={{ paddingLeft: `${4 + depth * 14}px` }}
          >
            {handle}
            {hasChildren ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  togglePageExpanded(page.id);
                }}
                className="flex h-5 w-5 flex-shrink-0 cursor-pointer items-center justify-center rounded hover:bg-secondary/80"
                aria-label={expanded ? `Collapse ${row.title}` : `Expand ${row.title}`}
              >
                <FileText className="h-3.5 w-3.5 [@media(hover:none)]:hidden group-hover/row:hidden group-focus-within/row:hidden" aria-hidden />
                {expanded ? (
                  <ChevronDown className="hidden h-3.5 w-3.5 text-foreground [@media(hover:none)]:block group-hover/row:block group-focus-within/row:block" aria-hidden />
                ) : (
                  <ChevronRight className="hidden h-3.5 w-3.5 text-foreground [@media(hover:none)]:block group-hover/row:block group-focus-within/row:block" aria-hidden />
                )}
              </button>
            ) : (
              <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center" aria-hidden>
                <FileText className="h-3.5 w-3.5" />
              </span>
            )}
            {page.isFavorite && <Star className="h-3.5 w-3.5 flex-shrink-0 fill-current text-yellow-500" />}
            {page.status === "archived" && <Archive className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />}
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
            ) : info?.failed ? (
              <AppTooltip label="This page can't be decrypted" side="right" disabled={dragging}>
                <span className="min-w-0 flex-1 truncate">{row.title}</span>
              </AppTooltip>
            ) : (
              <span className="min-w-0 flex-1 truncate">
                {row.title}
              </span>
            )}
            <SyncDot kind="note" id={page.id} />
            {pinnedNoteIds.has(page.id) && (
              <AppTooltip label="On this device (pinned)" side="top" disabled={dragging}>
                <span aria-label="On this device (pinned)">
                  <Pin className="h-3 w-3 shrink-0 text-accent" aria-hidden />
                </span>
              </AppTooltip>
            )}
            {cachedNoteIds.has(page.id) ? (
              <AppTooltip label="On this device" side="top" disabled={dragging}>
                <span aria-label="On this device">
                  <Download className="h-3 w-3 shrink-0 text-emerald-600" aria-hidden />
                </span>
              </AppTooltip>
            ) : (
              <AppTooltip label={isOffline ? "Needs a connection" : "Not on this device yet"} side="top" disabled={dragging}>
                <span aria-label={isOffline ? "Needs a connection" : "Not on this device yet"}>
                  <CloudOff className="h-3 w-3 shrink-0 text-muted-foreground/50" aria-hidden />
                </span>
              </AppTooltip>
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
                  <DropdownMenuItem onSelect={() => void togglePin(page)}>
                    {pinnedNoteIds.has(page.id) ? (
                      <><PinOff className="mr-2 h-4 w-4" /> Remove offline pin</>
                    ) : (
                      <><Pin className="mr-2 h-4 w-4" /> Keep on this device</>
                    )}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => { window.setTimeout(() => setMovingId(page.id), 0); }}>Move to…</DropdownMenuItem>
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
    <DndContext
      sensors={sensors}
      collisionDetection={collisionByPointer}
      onDragStart={mode === "active" ? handleDragStart : undefined}
      onDragMove={mode === "active" ? handleDragMove : undefined}
      onDragEnd={mode === "active" ? handleDragEnd : undefined}
      onDragCancel={() => {
        dragPositionRef.current = null;
        setDrag(null);
      }}
    >
    <div ref={containerRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-1 py-2" role="tree" aria-label={mode === "archive" ? "Archived pages" : "Note pages"}>
      {loading && pages.length === 0 ? (
        <PageListSkeleton rows={7} />
      ) : roots.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center text-muted-foreground/50">
          <FolderOpen className="mb-2 h-12 w-12 opacity-30" />
          <p className="text-sm">{mode === "archive" ? "No archived pages" : "No pages yet"}</p>
          {mode === "active" && <p className="mt-1 text-xs">Click “New Page” to get started</p>}
        </div>
      ) : (
        <>
          {mode === "active" && (
            <RootDropZone
              id={ROOT_START}
              className="min-h-3 shrink-0"
              dragTitle={drag ? (meta.get(drag.activeId)?.title ?? "Untitled") : ""}
              showPlaceholder={drag !== null && drag.edge === "start"}
            />
          )}
          {roots.map((page) => renderRow(page, 0))}
          {mode === "active" && (
            <RootDropZone
              id={ROOT_END}
              className="min-h-16 flex-1 pt-2"
              dragTitle={drag ? (meta.get(drag.activeId)?.title ?? "Untitled") : ""}
              showPlaceholder={drag !== null && drag.edge === "end"}
            >
              {drag && (
                <p className="px-2 text-[10px] leading-relaxed text-muted-foreground/70">
                  Drop here to move the page to the end of the list.
                </p>
              )}
            </RootDropZone>
          )}
        </>
      )}

      {movingId && (
        <MoveToDialog
          uid={uid}
          pageId={movingId}
          onClose={() => setMovingId(null)}
        />
      )}
    </div>
    <DragOverlay dropAnimation={null}>
      {drag ? (
        <DragGuide
          title={meta.get(drag.activeId)?.title ?? "Untitled"}
          targetTitle={drag.targetId ? (meta.get(drag.targetId)?.title ?? "Untitled") : null}
          position={drag.position}
          problem={drag.problem}
        />
      ) : null}
    </DragOverlay>
    </DndContext>
  );
}

interface DragState {
  activeId: string;
  targetId: string | null;
  position: DropPosition | null;
  /** Why the current drop is not allowed, or null when it is fine. */
  problem: string | null;
  /** Set when the pointer is over the start/end zone of the top level instead of a row. */
  edge: "start" | "end" | null;
}

/** Pointer Y at the start of a drag, for both mouse/pen and touch activators. */
function pointerYOf(activator: Event | null): number | null {
  if (!activator) return null;
  if ("clientY" in activator && typeof activator.clientY === "number") return activator.clientY;
  const touches = "touches" in activator ? (activator as TouchEvent).touches : null;
  return touches && touches.length > 0 ? touches[0].clientY : null;
}

/** Floating label that follows the dragged page and says exactly what dropping here will do. */
function DragGuide({
  title,
  targetTitle,
  position,
  problem,
}: {
  title: string;
  targetTitle: string | null;
  position: DropPosition | null;
  problem: string | null;
}) {
  let action = "Drag onto a page, then drop";
  if (problem) action = `Not allowed: ${problem}`;
  else if (targetTitle && position === "inside") action = `Drop to make a subpage of “${targetTitle}”`;
  else if (targetTitle && position === "before") action = `Drop to place above “${targetTitle}”`;
  else if (targetTitle && position === "after") action = `Drop to place below “${targetTitle}”`;
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none max-w-[16rem] rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-lg",
        problem ? "border-destructive/50" : "border-primary/50"
      )}
    >
      <p className="truncate font-medium">{title}</p>
      <p className={cn("mt-0.5 line-clamp-2 text-[11px]", problem ? "text-destructive" : "text-primary")}>{action}</p>
    </div>
  );
}

function DropPlaceholderRow({
  title,
  depth,
  asSubpage = false,
}: {
  title: string;
  depth: number;
  asSubpage?: boolean;
}) {
  return (
    <div
      aria-hidden
      className="pointer-events-none my-0.5 flex items-center gap-1 rounded-md border border-dashed border-primary/60 bg-primary/10 py-1.5 pl-2 pr-3 text-sm text-primary"
      style={{ marginLeft: `${4 + depth * 14 + (asSubpage ? 12 : 0)}px` }}
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
        <FileText className="h-3.5 w-3.5 opacity-80" />
      </span>
      <span className="min-w-0 flex-1 truncate font-medium opacity-85">{title}</span>
      {asSubpage && (
        <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
          Subpage
        </span>
      )}
    </div>
  );
}

function TreeRow({
  id,
  title,
  dragTitle,
  enabled,
  dragging,
  depth,
  indicator,
  children,
}: {
  id: string;
  title: string;
  dragTitle: string;
  enabled: boolean;
  dragging: boolean;
  depth: number;
  indicator: { position: DropPosition | null; problem: string | null } | null;
  children: (handle: React.ReactNode) => React.ReactNode;
}) {
  const { setNodeRef: setDragRef, setActivatorNodeRef, listeners, isDragging } = useDraggable({
    id,
    disabled: !enabled,
  });
  const { setNodeRef: setDropRef } = useDroppable({ id, disabled: !enabled });
  const [holding, setHolding] = React.useState(false);

  React.useEffect(() => {
    if (!holding) return;
    const release = () => setHolding(false);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, [holding]);

  const handle = enabled ? (
    <AppTooltip
      label="Drag to reorder or nest (press and hold on touch)"
      side="right"
      disabled={dragging || isDragging || holding}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        onPointerDownCapture={() => setHolding(true)}
        onClick={(event) => event.stopPropagation()}
        aria-label={`Drag to move ${title}`}
        className="flex h-5 w-3.5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground active:cursor-grabbing md:text-muted-foreground/0 md:group-hover/row:text-muted-foreground md:group-focus-within/row:text-muted-foreground"
        {...listeners}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
    </AppTooltip>
  ) : (
    <span className="h-5 w-3.5 shrink-0" aria-hidden />
  );
  const position = indicator?.position ?? null;
  const problem = indicator?.problem ?? null;
  const showPlaceholder = Boolean(indicator && !problem && position);
  return (
    <div
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      className={cn(
        "relative rounded-md",
        isDragging && "opacity-40",
        indicator && position === "inside" && !problem && "bg-primary/10 ring-1 ring-inset ring-primary/60",
        indicator && problem && "ring-2 ring-inset ring-destructive/60"
      )}
    >
      {showPlaceholder && position === "before" && (
        <DropPlaceholderRow title={dragTitle} depth={depth} />
      )}
      {children(handle)}
      {showPlaceholder && position === "inside" && (
        <DropPlaceholderRow title={dragTitle} depth={depth + 1} asSubpage />
      )}
      {showPlaceholder && position === "after" && (
        <DropPlaceholderRow title={dragTitle} depth={depth} />
      )}
    </div>
  );
}

/** Drop target for "first" / "last" place of the top level, so those moves are easy to hit. */
function RootDropZone({
  id,
  className,
  dragTitle,
  showPlaceholder,
  children,
}: {
  id: string;
  className?: string;
  dragTitle: string;
  showPlaceholder: boolean;
  children?: React.ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={cn("relative", className)}>
      {showPlaceholder && <DropPlaceholderRow title={dragTitle} depth={0} />}
      {children}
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
