"use client";

import * as React from "react";
import { toast } from "sonner";
import { Timestamp } from "@/lib/firestore/instrumented";
import {
  listPagesLocalFirst,
  createPage,
  updatePageMeta,
  updatePageOrders,
  updatePageText,
  deletePage,
  deletePagesPermanently,
  loadBody,
  saveBody,
  listTemplates,
  createTemplate,
  deleteTemplate,
  decryptMetaFields,
  touchPage,
  type LoadedBody,
  type SaveResult,
} from "@/lib/notes/data";
import { getPinnedNoteIds, listOfflineBodyIds, setNotePinnedOffline } from "@/lib/notes/drafts";
import { dedupeSyncedNoteIds } from "@/lib/notes/offlineNotes";
import { getConnectivityState } from "@/lib/offline/connectivity";
import type { NotePageMeta, NoteTemplate, NoteSearchHit } from "@/types";
import {
  canMove,
  depthOf,
  getSubtreeIds,
  isEffectivelyHidden,
  orderBetween,
  wouldExceedMaxPages,
  MAX_PAGES,
} from "@/lib/notes/tree";
import { pagesReducer, type PagesAction } from "@/lib/notes/pagesState";
import { computeDropMove, dropFailureMessage, type DropPosition } from "@/lib/notes/treeDrop";
import { planPageStorage, type DriveStatus, type LargePref } from "@/lib/notes/pageStorage";

export type NotesView = "tree" | "archive" | "trash" | "search";

export interface PageMetaInfo {
  cipher: string;
  title: string;
  tags: string[];
  excerpt: string;
  failed?: boolean;
}

export interface DuplicateOptions {
  withSubpages?: boolean;
}

interface NotesState {
  pages: NotePageMeta[];
  templates: NoteTemplate[];
  meta: Map<string, PageMetaInfo>;
  searchHits: NoteSearchHit[];

  view: NotesView;
  selectedPageId: string | null;
  searchQuery: string;
  sidebarCollapsed: boolean;
  sidebarOpen: boolean;
  expandedPageIds: Set<string>;
  cachedNoteIds: Set<string>;
  pinnedNoteIds: Set<string>;
  pagesFromCache: boolean;
  loading: boolean;
  loadError: string | null;
  error: string | null;

  loadPages: (uid: string) => Promise<void>;
  loadTemplates: (uid: string) => Promise<void>;
  refreshOfflineNoteState: (uid: string) => Promise<void>;
  togglePinOffline: (uid: string, pageId: string) => Promise<void>;
  setView: (view: NotesView) => void;
  setSelectedPageId: (pageId: string | null) => void;
  setSearchQuery: (query: string) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  togglePageExpanded: (pageId: string) => void;
  isPageExpanded: (pageId: string) => boolean;
  clearError: () => void;

  createNewPage: (uid: string, parentId?: string | null) => Promise<string | null>;
  movePage: (uid: string, pageId: string, newParentId: string | null, newOrder: number) => Promise<boolean>;
  movePageWithRebalance: (
    uid: string,
    pageId: string,
    targetId: string,
    position: DropPosition
  ) => Promise<boolean>;
  deletePage: (uid: string, pageId: string, hard?: boolean) => Promise<void>;
  hardDeletePages: (uid: string, pageIds: string[]) => Promise<void>;
  emptyTrash: (uid: string) => Promise<void>;
  purgeExpired: (uid: string) => Promise<void>;
  restorePage: (uid: string, pageId: string) => Promise<void>;
  toggleFavorite: (uid: string, pageId: string) => Promise<void>;
  toggleArchive: (uid: string, pageId: string) => Promise<void>;
  duplicatePage: (uid: string, pageId: string, options?: DuplicateOptions) => Promise<string | null>;

  performSearch: (uid: string, query: string) => Promise<NoteSearchHit[]>;

  createTemplateFromPage: (uid: string, pageId: string, name: string) => Promise<void>;
  deleteTemplate: (uid: string, templateId: string) => Promise<void>;

  loadPageBody: (
    uid: string,
    pageId: string,
    options?: { onFresh?: (fresh: LoadedBody) => void },
  ) => Promise<LoadedBody>;
  savePageBody: (
    uid: string,
    pageId: string,
    content: unknown,
    opts: { expectedRev: number; store: "inline" | "drive" }
  ) => Promise<SaveResult>;
  savePageText: (
    uid: string,
    pageId: string,
    fields: { title?: string; tags?: string[]; excerpt?: string }
  ) => Promise<void>;
  touchPage: (
    uid: string,
    pageId: string,
    fields: { excerpt?: string; bodyRef?: NotePageMeta["bodyRef"] }
  ) => Promise<void>;
  planStorage: (args: {
    storedBytes: number;
    chars: number;
    driveStatus: DriveStatus;
    pref: LargePref;
    current: "inline" | "drive";
  }) => ReturnType<typeof planPageStorage>;
  createPageWithContent: (
    uid: string,
    parentId: string | null,
    title: string,
    content: unknown
  ) => Promise<string | null>;
}

const NotesContext = React.createContext<NotesState | null>(null);

const cipherKeyOf = (page: Pick<NotePageMeta, "titleCiphertext" | "tagsCiphertext" | "excerptCiphertext">) =>
  `${page.titleCiphertext}\u0000${page.tagsCiphertext}\u0000${page.excerptCiphertext}`;

const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

export function NotesProvider({
  children,
  uid,
  initialPageId = null,
}: {
  children: React.ReactNode;
  uid: string;
  initialPageId?: string | null;
}) {
  const [pages, dispatch] = React.useReducer(pagesReducer, []);
  const [templates, setTemplates] = React.useState<NoteTemplate[]>([]);
  const [meta, setMeta] = React.useState<Map<string, PageMetaInfo>>(new Map());
  const [searchHits, setSearchHits] = React.useState<NoteSearchHit[]>([]);
  const [view, setViewState] = React.useState<NotesView>("tree");
  const [selectedPageId, setSelectedPageIdState] = React.useState<string | null>(initialPageId);
  const [searchQuery, setSearchQueryState] = React.useState("");
  const [sidebarCollapsed, setSidebarCollapsedState] = React.useState(false);
  const [sidebarOpen, setSidebarOpenState] = React.useState(false);
  const [expandedPageIds, setExpandedPageIds] = React.useState<Set<string>>(new Set());
  const [cachedNoteIds, setCachedNoteIds] = React.useState<Set<string>>(new Set());
  const [pinnedNoteIds, setPinnedNoteIds] = React.useState<Set<string>>(() => getPinnedNoteIds(uid));
  const [pagesFromCache, setPagesFromCache] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const pagesRef = React.useRef(pages);
  const metaRef = React.useRef(meta);
  React.useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);
  React.useEffect(() => {
    metaRef.current = meta;
  }, [meta]);
  const purgeRef = React.useRef<string | null>(null);

  const putMeta = React.useCallback((pageId: string, info: PageMetaInfo) => {
    setMeta((previous) => {
      const next = new Map(previous);
      next.set(pageId, info);
      return next;
    });
  }, []);

  const optimistic = React.useCallback(
    async <T,>(apply: PagesAction[], undo: PagesAction[], op: () => Promise<T>): Promise<T> => {
      apply.forEach(dispatch);
      try {
        return await op();
      } catch (err) {
        undo.forEach(dispatch);
        toast.error(messageOf(err, "Something went wrong"));
        throw err;
      }
    },
    []
  );

  const refreshOfflineNoteState = React.useCallback(async (userId: string) => {
    const ids = await listOfflineBodyIds(userId).catch(() => []);
    setCachedNoteIds(new Set(ids));
    setPinnedNoteIds(getPinnedNoteIds(userId));
  }, []);

  const mergeWithLocalPages = React.useCallback((fresh: NotePageMeta[]) => {
    const current = pagesRef.current;
    if (current.length === 0) return fresh;
    const byId = new Map(fresh.map((p) => [p.id, p]));
    let mergedIds = fresh.map((p) => p.id);
    for (const local of current) {
      if (!byId.has(local.id)) {
        mergedIds = dedupeSyncedNoteIds(mergedIds, local.id);
        byId.set(local.id, local);
      }
    }
    return mergedIds.map((id) => byId.get(id)!).filter(Boolean);
  }, []);

  const loadPages = React.useCallback(async (userId: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await listPagesLocalFirst(userId, (fresh) => {
        setPagesFromCache(false);
        dispatch({ type: "set", pages: mergeWithLocalPages(fresh) });
      });
      setPagesFromCache(res.fromCache);
      dispatch({ type: "set", pages: mergeWithLocalPages(res.items) });
      void refreshOfflineNoteState(userId);
    } catch (err) {
      setLoadError(messageOf(err, "Couldn't load your pages."));
    } finally {
      setLoading(false);
    }
  }, [mergeWithLocalPages, refreshOfflineNoteState]);

  const loadTemplates = React.useCallback(async (userId: string) => {
    try {
      setTemplates(await listTemplates(userId));
    } catch {
      setTemplates([]);
    }
  }, []);

  const setView = React.useCallback((next: NotesView) => setViewState(next), []);
  const setSelectedPageId = React.useCallback((pageId: string | null) => {
    setSelectedPageIdState(pageId);
    if (pageId) setSidebarOpenState(false);
  }, []);
  const setSearchQuery = React.useCallback((query: string) => setSearchQueryState(query), []);
  const setSidebarCollapsed = React.useCallback((collapsed: boolean) => setSidebarCollapsedState(collapsed), []);
  const setSidebarOpen = React.useCallback((open: boolean) => setSidebarOpenState(open), []);
  const clearError = React.useCallback(() => setError(null), []);

  const togglePageExpanded = React.useCallback((pageId: string) => {
    setExpandedPageIds((previous) => {
      const next = new Set(previous);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
  }, []);
  const isPageExpanded = React.useCallback(
    (pageId: string) => expandedPageIds.has(pageId),
    [expandedPageIds]
  );

  // Decrypt only pages whose ciphertext changed; every list reads this map.
  React.useEffect(() => {
    let active = true;
    const pending = pages.filter((page) => metaRef.current.get(page.id)?.cipher !== cipherKeyOf(page));
    if (pending.length === 0) return;
    void Promise.all(
      pending.map(async (page) => {
        try {
          const decrypted = await decryptMetaFields(uid, page.id, page);
          return {
            id: page.id,
            info: { cipher: cipherKeyOf(page), ...decrypted } satisfies PageMetaInfo,
          };
        } catch {
          return {
            id: page.id,
            info: {
              cipher: cipherKeyOf(page),
              title: "Can't decrypt this page",
              tags: [],
              excerpt: "",
              failed: true,
            } satisfies PageMetaInfo,
          };
        }
      })
    ).then((entries) => {
      if (!active) return;
      setMeta((previous) => {
        const next = new Map(previous);
        for (const entry of entries) next.set(entry.id, entry.info);
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [pages, uid]);

  const createNewPage = React.useCallback(
    async (userId: string, parentId: string | null = null) => {
      const current = pagesRef.current;
      if (wouldExceedMaxPages(current)) {
        toast.error(`Maximum of ${MAX_PAGES} pages reached`);
        return null;
      }
      if (parentId && !current.some((page) => page.id === parentId)) {
        toast.error("That parent page no longer exists");
        return null;
      }
      const depth = parentId ? depthOf(current, parentId) + 1 : 1;
      if (depth > 8) {
        toast.error("Maximum nesting depth of 8 reached");
        return null;
      }
      const siblings = current.filter((page) => page.parentId === parentId);
      const last = siblings.reduce<number | null>(
        (max, page) => (max === null || page.order > max ? page.order : max),
        null
      );
      const order = orderBetween(last, null);
      try {
        const page = await createPage(userId, parentId, order, depth);
        dispatch({ type: "add", page });
        putMeta(page.id, {
          cipher: cipherKeyOf(page),
          title: "Untitled",
          tags: [],
          excerpt: "",
        });
        setCachedNoteIds((prev) => new Set(prev).add(page.id));
        return page.id;
      } catch (err) {
        toast.error(messageOf(err, "Couldn't create the page"));
        return null;
      }
    },
    [putMeta]
  );

  const movePage = React.useCallback(
    async (userId: string, pageId: string, newParentId: string | null, newOrder: number) => {
      const current = pagesRef.current;
      const check = canMove(current, pageId, newParentId);
      if (!check.ok) {
        const reason =
          check.reason === "self"
            ? "A page can't move inside itself"
            : check.reason === "cycle"
              ? "Can't move a page into its own subpage"
              : check.reason === "depth"
                ? "Too deeply nested"
                : "That page no longer exists";
        toast.error(reason);
        return false;
      }
      const page = current.find((item) => item.id === pageId);
      if (!page) return false;
      const depth = newParentId ? depthOf(current, newParentId) + 1 : 1;
      try {
        await optimistic(
          [{ type: "patch", id: pageId, patch: { parentId: newParentId, order: newOrder, depth } }],
          [{ type: "patch", id: pageId, patch: { parentId: page.parentId, order: page.order, depth: page.depth } }],
          () => updatePageMeta(userId, pageId, { parentId: newParentId, order: newOrder, depth })
        );
        return true;
      } catch {
        return false;
      }
    },
    [optimistic]
  );

  const movePageWithRebalance = React.useCallback(
    async (userId: string, pageId: string, targetId: string, position: DropPosition) => {
      const current = pagesRef.current;
      const plan = computeDropMove(current, pageId, targetId, position);
      if (!plan.ok) {
        if (plan.reason !== "noop") toast.error(dropFailureMessage(plan.reason));
        return plan.reason === "noop";
      }
      if (!plan.rebalanced) return movePage(userId, pageId, plan.parentId, plan.order);

      const byId = new Map(current.map((item) => [item.id, item]));
      const patches = plan.orders.map(({ id, order }) =>
        id === pageId
          ? { id, patch: { parentId: plan.parentId, order, depth: plan.depth } }
          : { id, patch: { order } }
      );
      const undo = plan.orders.map(({ id }) => {
        const page = byId.get(id);
        return { id, patch: { parentId: page?.parentId ?? null, order: page?.order ?? 0, depth: page?.depth ?? 1 } };
      });
      try {
        await optimistic(
          [{ type: "patchMany", patches }],
          [{ type: "patchMany", patches: undo }],
          () =>
            updatePageOrders(
              userId,
              plan.orders.map(({ id, order }) =>
                id === pageId ? { id, order, parentId: plan.parentId, depth: plan.depth } : { id, order }
              )
            )
        );
        return true;
      } catch {
        return false;
      }
    },
    [movePage, optimistic]
  );

  const hardDeletePages = React.useCallback(
    async (userId: string, pageIds: string[]) => {
      const unique = [...new Set(pageIds)];
      if (unique.length === 0) return;
      try {
        await deletePagesPermanently(userId, unique);
        dispatch({ type: "remove", ids: unique });
        if (selectedPageId && unique.includes(selectedPageId)) setSelectedPageIdState(null);
      } catch (err) {
        toast.error(messageOf(err, "Couldn't delete every page; nothing was removed locally."));
        throw err;
      }
    },
    [selectedPageId]
  );

  const deletePageAction = React.useCallback(
    async (userId: string, pageId: string, hard = false) => {
      if (hard) {
        await hardDeletePages(userId, getSubtreeIds(pagesRef.current, pageId));
        return;
      }
      const page = pagesRef.current.find((item) => item.id === pageId);
      if (!page) return;
      const deletedAt = Timestamp.now();
      try {
        await optimistic(
          [{ type: "patch", id: pageId, patch: { status: "trashed", deletedAt } }],
          [{ type: "patch", id: pageId, patch: { status: page.status, deletedAt: page.deletedAt } }],
          () => deletePage(userId, pageId)
        );
        if (selectedPageId === pageId) setSelectedPageIdState(null);
      } catch {
        // optimistic already showed the error
      }
    },
    [hardDeletePages, optimistic, selectedPageId]
  );

  const emptyTrash = React.useCallback(
    async (userId: string) => {
      const current = pagesRef.current;
      const ids = current
        .filter((page) => page.status === "trashed" || isEffectivelyHidden(current, page.id, ["trashed"]))
        .map((page) => page.id);
      await hardDeletePages(userId, ids);
    },
    [hardDeletePages]
  );

  const purgeExpired = React.useCallback(
    async (userId: string) => {
      const current = pagesRef.current;
      const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
      const roots = current
        .filter((page) => page.status === "trashed" && (page.deletedAt?.toMillis() ?? 0) < cutoff)
        .slice(0, 20);
      if (roots.length === 0) return;
      const ids = roots.flatMap((page) => getSubtreeIds(current, page.id));
      await hardDeletePages(userId, ids);
    },
    [hardDeletePages]
  );

  const restorePageAction = React.useCallback(
    async (userId: string, pageId: string) => {
      const current = pagesRef.current;
      const page = current.find((item) => item.id === pageId);
      if (!page) return;
      const parentTrashed = page.parentId ? isEffectivelyHidden(current, page.parentId, ["trashed"]) : false;
      const parentId = parentTrashed ? null : page.parentId;
      try {
        await optimistic(
          [{ type: "patch", id: pageId, patch: { status: "active", deletedAt: undefined, parentId } }],
          [{ type: "patch", id: pageId, patch: { status: page.status, deletedAt: page.deletedAt, parentId: page.parentId } }],
          () => updatePageMeta(userId, pageId, { status: "active", deletedAt: null, parentId })
        );
        if (parentTrashed) toast.info("Restored at the top level because its parent is still in Trash");
      } catch {
        // optimistic showed the error
      }
    },
    [optimistic]
  );

  const toggleFavorite = React.useCallback(
    async (userId: string, pageId: string) => {
      const page = pagesRef.current.find((item) => item.id === pageId);
      if (!page) return;
      const next = !page.isFavorite;
      try {
        await optimistic(
          [{ type: "patch", id: pageId, patch: { isFavorite: next } }],
          [{ type: "patch", id: pageId, patch: { isFavorite: page.isFavorite } }],
          () => updatePageMeta(userId, pageId, { isFavorite: next })
        );
      } catch {
        // optimistic showed the error
      }
    },
    [optimistic]
  );

  const toggleArchive = React.useCallback(
    async (userId: string, pageId: string) => {
      const page = pagesRef.current.find((item) => item.id === pageId);
      if (!page || page.status === "trashed") return;
      const next = page.status === "archived" ? "active" : "archived";
      try {
        await optimistic(
          [{ type: "patch", id: pageId, patch: { status: next } }],
          [{ type: "patch", id: pageId, patch: { status: page.status } }],
          () => updatePageMeta(userId, pageId, { status: next })
        );
      } catch {
        // optimistic showed the error
      }
    },
    [optimistic]
  );

  const duplicatePage = React.useCallback(
    async (userId: string, pageId: string, options: DuplicateOptions = {}) => {
      const current = pagesRef.current;
      const source = current.find((page) => page.id === pageId);
      if (!source) return null;
      const info = metaRef.current.get(pageId);
      const title = info?.title ?? "Untitled";
      const tags = info?.tags ?? [];
      const siblings = current
        .filter((page) => page.parentId === source.parentId)
        .sort((a, b) => a.order - b.order);
      const index = siblings.findIndex((page) => page.id === pageId);
      const nextSibling = index >= 0 ? siblings[index + 1] : undefined;

      let created = 0;
      const duplicateOne = async (
        original: NotePageMeta,
        parentId: string | null,
        order: number
      ): Promise<string | null> => {
        if (wouldExceedMaxPages(pagesRef.current, 1) || created >= 50) {
          toast.error(`Stopped after ${created} pages (limit reached)`);
          return null;
        }
        const sourceInfo = metaRef.current.get(original.id);
        const sourceTitle = sourceInfo?.title ?? "Untitled";
        const sourceTags = sourceInfo?.tags ?? [];
        const page = await createPage(
          userId,
          parentId,
          order,
          parentId ? depthOf(pagesRef.current, parentId) + 1 : 1,
          `${sourceTitle} (copy)`,
          sourceTags,
          sourceInfo?.excerpt ?? ""
        );
        created += 1;
        dispatch({ type: "add", page });
        putMeta(page.id, {
          cipher: cipherKeyOf(page),
          title: `${sourceTitle} (copy)`,
          tags: sourceTags,
          excerpt: sourceInfo?.excerpt ?? "",
        });
        try {
          const body = await loadBody(userId, original.id);
          if (body.content !== null) {
            const store = body.store ?? (original.bodyRef?.kind === "drive" ? "drive" : "inline");
            const saved = await saveBody(userId, page.id, body.content, { expectedRev: 0, store, queueOffline: true });
            dispatch({
              type: "patch",
              id: page.id,
              patch: { bodyRef: { kind: saved.store, key: page.id, bytes: saved.storedBytes, version: String(saved.rev) } },
            });
          }
        } catch (err) {
          toast.error(messageOf(err, "The copy was created but its text could not be copied"));
        }
        return page.id;
      };

      try {
        const rootId = await duplicateOne(source, source.parentId, orderBetween(source.order, nextSibling?.order ?? null));
        if (!rootId || !options.withSubpages) return rootId;

        const byParent = new Map<string, NotePageMeta[]>();
        for (const page of current) {
          if (!page.parentId) continue;
          const arr = byParent.get(page.parentId) ?? [];
          arr.push(page);
          byParent.set(page.parentId, arr);
        }
        const copyChildren = async (oldParent: string, newParent: string) => {
          const children = [...(byParent.get(oldParent) ?? [])].sort((a, b) => a.order - b.order);
          for (const child of children) {
            if (created >= 50) break;
            const newId = await duplicateOne(child, newParent, child.order);
            if (newId) await copyChildren(child.id, newId);
          }
        };
        await copyChildren(pageId, rootId);
        return rootId;
      } catch (err) {
        toast.error(messageOf(err, "Couldn't duplicate the page"));
        return null;
      }
    },
    [putMeta]
  );

  const performSearch = React.useCallback(async (userId: string, query: string) => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      setSearchHits([]);
      return [];
    }
    const current = pagesRef.current.filter((page) => page.status === "active");
    const missing = current.filter((page) => !metaRef.current.has(page.id));
    if (missing.length > 0) {
      const entries = await Promise.all(
        missing.map(async (page) => {
          try {
            const decrypted = await decryptMetaFields(userId, page.id, page);
            return { id: page.id, info: { cipher: cipherKeyOf(page), ...decrypted } satisfies PageMetaInfo };
          } catch {
            return {
              id: page.id,
              info: { cipher: cipherKeyOf(page), title: "Can't decrypt this page", tags: [], excerpt: "", failed: true } satisfies PageMetaInfo,
            };
          }
        })
      );
      setMeta((previous) => {
        const next = new Map(previous);
        for (const entry of entries) next.set(entry.id, entry.info);
        return next;
      });
    }
    const hits: NoteSearchHit[] = [];
    for (const page of current) {
      const info = metaRef.current.get(page.id);
      if (!info || info.failed) continue;
      const haystack = `${info.title} ${info.excerpt} ${info.tags.join(" ")}`.toLowerCase();
      if (haystack.includes(needle)) {
        hits.push({
          pageId: page.id,
          title: info.title,
          excerpt: info.excerpt,
          tags: info.tags,
          updatedAt: page.updatedAt.toMillis(),
        });
      }
    }
    hits.sort((a, b) => b.updatedAt - a.updatedAt);
    setSearchHits(hits);
    return hits;
  }, []);

  const createTemplateFromPage = React.useCallback(
    async (userId: string, pageId: string, name: string) => {
      try {
        const body = await loadBody(userId, pageId);
        if (body.content === null) throw new Error("This page has no content yet");
        await createTemplate(userId, name, body.content);
        await loadTemplates(userId);
      } catch (err) {
        toast.error(messageOf(err, "Couldn't save the template"));
        throw err;
      }
    },
    [loadTemplates]
  );

  const deleteTemplateAction = React.useCallback(
    async (userId: string, templateId: string) => {
      try {
        await deleteTemplate(userId, templateId);
        setTemplates((previous) => previous.filter((template) => template.id !== templateId));
      } catch (err) {
        toast.error(messageOf(err, "Couldn't delete the template"));
        throw err;
      }
    },
    []
  );

  const loadPageBody = React.useCallback(
    async (userId: string, pageId: string, options?: { onFresh?: (fresh: LoadedBody) => void }) => {
      const loaded = await loadBody(userId, pageId, options);
      if (loaded.content !== null) {
        void refreshOfflineNoteState(userId);
      }
      return loaded;
    },
    [refreshOfflineNoteState],
  );

  const savePageBody = React.useCallback(
    async (
      userId: string,
      pageId: string,
      content: unknown,
      opts: { expectedRev: number; store: "inline" | "drive" }
    ) => {
      const saved = await saveBody(userId, pageId, content, opts);
      dispatch({
        type: "patch",
        id: pageId,
        patch: {
          bodyRef: { kind: saved.store, key: pageId, bytes: saved.storedBytes, version: String(saved.rev) },
        },
      });
      void refreshOfflineNoteState(userId);
      return saved;
    },
    [refreshOfflineNoteState]
  );

  const togglePinOffline = React.useCallback(
    async (userId: string, pageId: string) => {
      const currentlyPinned = pinnedNoteIds.has(pageId);
      const nextSet = setNotePinnedOffline(userId, pageId, !currentlyPinned);
      setPinnedNoteIds(new Set(nextSet));
      if (!currentlyPinned && getConnectivityState() === "online") {
        await loadBody(userId, pageId).catch(() => {});
        await refreshOfflineNoteState(userId);
      }
    },
    [pinnedNoteIds, refreshOfflineNoteState],
  );

  const savePageText = React.useCallback(
    async (userId: string, pageId: string, fields: { title?: string; tags?: string[]; excerpt?: string }) => {
      try {
        const patch = await updatePageText(userId, pageId, fields);
        dispatch({ type: "patch", id: pageId, patch });
      } catch (err) {
        toast.error(messageOf(err, "Couldn't save the page details"));
        throw err;
      }
    },
    []
  );

  const touchPageAction = React.useCallback(
    async (userId: string, pageId: string, fields: { excerpt?: string; bodyRef?: NotePageMeta["bodyRef"] }) => {
      const patch = await touchPage(userId, pageId, fields);
      dispatch({
        type: "patch",
        id: pageId,
        patch: { ...patch, ...(fields.bodyRef ? { bodyRef: fields.bodyRef } : {}) },
      });
    },
    []
  );

  const createPageWithContent = React.useCallback(
    async (userId: string, parentId: string | null, title: string, content: unknown) => {
      const current = pagesRef.current;
      if (wouldExceedMaxPages(current)) {
        toast.error(`Maximum of ${MAX_PAGES} pages reached`);
        return null;
      }
      const depth = parentId ? depthOf(current, parentId) + 1 : 1;
      if (depth > 8) {
        toast.error("Maximum nesting depth of 8 reached");
        return null;
      }
      const siblings = current.filter((page) => page.parentId === parentId);
      const last = siblings.reduce<number | null>(
        (max, page) => (max === null || page.order > max ? page.order : max),
        null
      );
      try {
        const page = await createPage(userId, parentId, orderBetween(last, null), depth, title);
        dispatch({ type: "add", page });
        putMeta(page.id, { cipher: cipherKeyOf(page), title, tags: [], excerpt: "" });
        const saved = await saveBody(userId, page.id, content, { expectedRev: 0, store: "inline", queueOffline: true });
        dispatch({
          type: "patch",
          id: page.id,
          patch: { bodyRef: { kind: saved.store, key: page.id, bytes: saved.storedBytes, version: String(saved.rev) } },
        });
        return page.id;
      } catch (err) {
        toast.error(messageOf(err, "Couldn't create the page from this template"));
        return null;
      }
    },
    [putMeta]
  );

  React.useEffect(() => {
    // Initial external fetch: loadPages flips the loading flag synchronously by design.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadPages(uid);
    void loadTemplates(uid);
  }, [uid, loadPages, loadTemplates]);

  // Retention purge once per session after the first load (D53).
  React.useEffect(() => {
    if (loading || pages.length === 0 || purgeRef.current === uid) return;
    purgeRef.current = uid;
    void purgeExpired(uid).catch(() => {});
  }, [uid, loading, pages.length, purgeExpired]);

  const value = React.useMemo<NotesState>(
    () => ({
      pages,
      templates,
      meta,
      searchHits,
      view,
      selectedPageId,
      searchQuery,
      sidebarCollapsed,
      sidebarOpen,
      expandedPageIds,
      cachedNoteIds,
      pinnedNoteIds,
      pagesFromCache,
      loading,
      loadError,
      error,
      loadPages,
      loadTemplates,
      refreshOfflineNoteState,
      togglePinOffline,
      setView,
      setSelectedPageId,
      setSearchQuery,
      setSidebarCollapsed,
      setSidebarOpen,
      togglePageExpanded,
      isPageExpanded,
      clearError,
      createNewPage,
      movePage,
      movePageWithRebalance,
      deletePage: deletePageAction,
      hardDeletePages,
      emptyTrash,
      purgeExpired,
      restorePage: restorePageAction,
      toggleFavorite,
      toggleArchive,
      duplicatePage,
      performSearch,
      createTemplateFromPage,
      deleteTemplate: deleteTemplateAction,
      loadPageBody,
      savePageBody,
      savePageText,
      touchPage: touchPageAction,
      planStorage: planPageStorage,
      createPageWithContent,
    }),
    [
      pages,
      templates,
      meta,
      searchHits,
      view,
      selectedPageId,
      searchQuery,
      sidebarCollapsed,
      sidebarOpen,
      expandedPageIds,
      cachedNoteIds,
      pinnedNoteIds,
      pagesFromCache,
      loading,
      loadError,
      error,
      loadPages,
      loadTemplates,
      refreshOfflineNoteState,
      togglePinOffline,
      setView,
      setSelectedPageId,
      setSearchQuery,
      setSidebarCollapsed,
      setSidebarOpen,
      togglePageExpanded,
      isPageExpanded,
      clearError,
      createNewPage,
      movePage,
      movePageWithRebalance,
      deletePageAction,
      hardDeletePages,
      emptyTrash,
      purgeExpired,
      restorePageAction,
      toggleFavorite,
      toggleArchive,
      duplicatePage,
      performSearch,
      createTemplateFromPage,
      deleteTemplateAction,
      loadPageBody,
      savePageBody,
      savePageText,
      touchPageAction,
      createPageWithContent,
    ]
  );

  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>;
}

export function useNotesStore(): NotesState {
  const context = React.useContext(NotesContext);
  if (!context) throw new Error("useNotesStore must be used within a NotesProvider");
  return context;
}
