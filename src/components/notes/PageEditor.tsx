"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { EditorContent, useEditor } from "@tiptap/react";
import { toast } from "sonner";
import {
  Archive,
  BookOpen,
  CloudDownload,
  CloudOff,
  Copy,
  CopyPlus,
  Database,
  Download,
  Heart,
  LayoutTemplate,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Tag,
  X,
  AlertTriangle,
  Paintbrush,
  Palette,
  Save,
  WifiOff,
  Share2,
} from "lucide-react";
import { useNotesStore } from "./notesStore";
import { SyncDot } from "@/components/pwa/SyncDot";
import { getConnectivityState } from "@/lib/offline/connectivity";
import { conflictCopyTitle, resolveNoteConflict } from "@/lib/notes/offlineNotes";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import { LargePageDialog } from "./LargePageDialog";
import { NoteExportMenu } from "./NoteExportMenu";
import { NoteExportSheet } from "./NoteExportSheet";
import { TouchLinkBar } from "./TouchLinkBar";
import { EditorSkeleton } from "./NoteSkeletons";
import { copyWholeNoteToClipboard } from "@/lib/notes/copyNote";
import { markNotePerf, NOTE_PERF_MARKS } from "@/lib/notes/perf";
import { SelectionToolbar } from "./SelectionToolbar";
import { EditorToolbar } from "./EditorToolbar";
import { BlockToolbar } from "./BlockToolbar";
import { InsertPlusButton } from "./InsertPlusButton";
import { TableAddHandles } from "./TableAddHandles";
import { TableRowResizeHandle } from "./TableRowResizeHandle";
import { ReadingBar } from "./ReadingBar";
import { OutlineRail } from "./OutlineRail";
import { NoteScrollThumb } from "./NoteScrollThumb";
import { NoteStatusBar } from "./NoteStatusBar";
import { NoteAppearanceDialog } from "./NoteAppearanceMenu";
import { useAppChrome } from "@/components/layout/AppChromeContext";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { createNoteExtensions } from "@/lib/notes/editorExtensions";
import { describeStyle, getPainterStorage } from "@/lib/notes/formatPainter";
import { buildOutline, type OutlineHeading } from "@/lib/notes/outline";
import {
  acquireEditorLock,
  clearDraft,
  clearDraftIfUnchanged,
  contentDigest,
  loadDraft,
  markDraftSent,
  registerActiveEditorFlush,
  saveDraft,
  stashDraft,
  type EditorLockHandle,
} from "@/lib/notes/drafts";
import { decideDraft, effectiveBaseRev, type DraftPageStatus } from "@/lib/notes/draftDecision";
import { syncPendingDrafts } from "@/lib/notes/draftSync";
import { loadBodyFromServer, type LoadedBody } from "@/lib/notes/data";
import { FLUSH_DRAFTS_EVENT } from "@/components/pwa/PwaManager";
import { encodeBody } from "@/lib/notes/crypto";
import {
  LIMITS,
  estimateEnvelopeBytes,
  planPageStorage,
  type DriveStatus,
  type LargePref,
} from "@/lib/notes/pageStorage";
import {
  NoteHoldError,
  createSaveController,
  type SaveController,
  type SaveStatus,
} from "@/lib/notes/saveController";
import { plainTextOf } from "@/lib/notes/excerpt";
import { overscrollStretch } from "@/lib/notes/overscroll";
import { askForUrl } from "@/lib/notes/urlPrompt";
import { listDriveConnections } from "@/lib/driveClient";
import { driveStatus } from "@/lib/googleSettings";
import { auth } from "@/lib/firebase";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { AppTooltip } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NoteShareDialog } from "./NoteShareDialog";
import { TemplatesDialog } from "./TemplatesDialog";
import { FindReplacePanel } from "./FindReplacePanel";
import {
  buildApplyTemplateTransaction,
  isNoteDocEmpty,
  resolveAppliedPageTitle,
  type TemplatePlacement,
} from "@/lib/notes/templateApply";
import { transitionReadingMode } from "@/lib/notes/readingFocus";
import type { NotePageMeta } from "@/types";

const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };
const asContent = (value: unknown) => value as never;
const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; rev: number; store: "inline" | "drive" }
  | { kind: "offline-missing" }
  | { kind: "error"; message: string };

type AskInfo = { storedBytes: number; chars: number; fits: boolean };

const toDriveStatus = (readiness: "unknown" | "connected" | "needs_reconnect" | "not_connected"): DriveStatus =>
  readiness === "connected" ? "connected" : readiness === "needs_reconnect" ? "needs_reconnect" : "none";

export function PageEditor({ uid, pageId }: PageEditorProps) {
  const router = useRouter();
  const {
    pages,
    meta,
    setSelectedPageId,
    loadPageBody,
    savePageBody,
    savePageText,
    touchPage,
    createTemplateFromPage,
    toggleFavorite,
    toggleArchive,
    duplicatePage,
    createPageWithContent,
    cachedNoteIds,
    pinnedNoteIds,
    togglePinOffline,
  } = useNotesStore();
  const { prefs, setPref } = useGeneralPrefs();
  const { focusMode, setFocusMode, setScrollElement } = useAppChrome();
  const page = pages.find((item) => item.id === pageId);
  const info = meta.get(pageId);

  const extensions = React.useMemo(() => createNoteExtensions(), []);
  const [loadState, setLoadState] = React.useState<LoadState>({ kind: "loading" });
  const [status, setStatus] = React.useState<SaveStatus>("saved");
  const [title, setTitle] = React.useState(info?.title ?? "Untitled");
  const [tags, setTags] = React.useState<string[]>(info?.tags ?? []);
  const [tagInput, setTagInput] = React.useState("");
  const [askOpen, setAskOpen] = React.useState(false);
  const [askInfo, setAskInfo] = React.useState<AskInfo | null>(null);
  const [remember, setRemember] = React.useState(false);
  const [driveReady, setDriveReady] = React.useState<
    "unknown" | "connected" | "needs_reconnect" | "not_connected"
  >("unknown");
  const [templateOpen, setTemplateOpen] = React.useState(false);
  const [insertTemplateOpen, setInsertTemplateOpen] = React.useState(false);
  const [findOpen, setFindOpen] = React.useState(false);
  const [findReplaceExpanded, setFindReplaceExpanded] = React.useState(false);
  const [findFocusTick, setFindFocusTick] = React.useState(0);
  const [findPrefill, setFindPrefill] = React.useState<string | null>(null);
  const [appearanceOpen, setAppearanceOpen] = React.useState(false);
  const [shareOpen, setShareOpen] = React.useState(false);
  const [exportSheetOpen, setExportSheetOpen] = React.useState(false);
  const [templateName, setTemplateName] = React.useState("");
  const [templateSaving, setTemplateSaving] = React.useState(false);
  const [restoring, setRestoring] = React.useState(false);
  const [readOnlyReason, setReadOnlyReason] = React.useState<"other-tab" | null>(null);
  const [takingOver, setTakingOver] = React.useState(false);
  const [unreadableDraftWarning, setUnreadableDraftWarning] = React.useState(false);
  const [conflictModal, setConflictModal] = React.useState<{
    serverContent: unknown;
    serverRev: number;
    sideBySide: boolean;
  } | null>(null);
  // Reading mode is a view state, never data (D60). The last choice for this
  // device is remembered in localStorage, never in Firestore. It is restored
  // after mount so the server HTML and the first client render always match.
  const [reading, setReading] = React.useState(false);
  const [fontScale, setFontScale] = React.useState(110);
  const [progress, setProgress] = React.useState(0);
  const [outline, setOutline] = React.useState<OutlineHeading[]>([]);
  const [painterInfo, setPainterInfo] = React.useState<{ armed: boolean; label: string }>({
    armed: false,
    label: "",
  });
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const progressFrameRef = React.useRef<number | null>(null);
  const overscrollDistanceRef = React.useRef(0);
  const overscrollTimerRef = React.useRef<number | null>(null);
  const wheelCooldownUntilRef = React.useRef(0);
  const touchPullStartRef = React.useRef<number | null>(null);
  const touchPullActiveRef = React.useRef(false);
  const [endStretch, setEndStretch] = React.useState(0);
  const focusBeforeReadingRef = React.useRef(false);
  const restoredReadingRef = React.useRef(false);
  const [hasToggledReading, setHasToggledReading] = React.useState(false);
  const [readingBarRendered, setReadingBarRendered] = React.useState(false);
  const [editChromeClosing, setEditChromeClosing] = React.useState(false);
  const scrollAnchorRef = React.useRef<{ atTop: boolean; index: number; viewportTop: number } | null>(null);
  const isPhone = useMediaQuery("(max-width: 767.98px)");

  const controllerRef = React.useRef<SaveController<unknown> | null>(null);
  const lockHandleRef = React.useRef<EditorLockHandle | null>(null);
  const disposedRef = React.useRef<Promise<void>>(Promise.resolve());
  const cloudBodyRef = React.useRef<unknown>(EMPTY_DOC);
  const recoveredDraftRef = React.useRef<unknown>(null);
  const chosenStoreRef = React.useRef<"drive" | "keep" | null>(null);
  const askDismissedRef = React.useRef(false);
  const driveReadyRef = React.useRef(driveReady);
  const prefRef = React.useRef<LargePref>(prefs.notesLargeBodies);
  const pageBodyKindRef = React.useRef<"inline" | "drive">("inline");
  const bodyRefRef = React.useRef<NotePageMeta["bodyRef"]>(undefined);
  const excerptRef = React.useRef("");
  const lastTouchRef = React.useRef(0);
  const pageStatusRef = React.useRef<DraftPageStatus>("active");
  const titleRef = React.useRef(title);

  React.useEffect(() => {
    const element = scrollRef.current;
    setScrollElement(element);
    return () => setScrollElement(null);
  }, [setScrollElement, loadState.kind]);

  // Keep the refs that the persister reads in sync after render (never during it).
  React.useEffect(() => {
    driveReadyRef.current = driveReady;
    prefRef.current = prefs.notesLargeBodies;
    pageStatusRef.current = page?.status === "trashed" ? "trashed" : page?.status === "archived" ? "archived" : "active";
    if (page?.bodyRef?.kind) pageBodyKindRef.current = page.bodyRef.kind;
    titleRef.current = title;
  }, [driveReady, prefs.notesLargeBodies, page?.status, page?.bodyRef?.kind, title]);

  const editor = useEditor({
    extensions,
    content: null,
    editable: false,
    immediatelyRender: false,
    onUpdate: ({ editor: current }) => {
      controllerRef.current?.change(current.getJSON());
    },
    editorProps: {
      attributes: {
        class: "note-content focus:outline-none min-h-[400px]",
        spellcheck: "true",
      },
      handlePaste: (_view, event) => {
        const html = event.clipboardData?.getData("text/html") ?? "";
        // Never accept data: images from the clipboard (M1).
        if (/<img[^>]+src=["']?\s*data:/i.test(html)) {
          toast.error("Images must use an https:// address");
          return true;
        }
        return false;
      },
    },
  });

  const applyLoadedIntoEditor = React.useCallback(
    async (
      isActive: () => boolean,
      options?: { resetController?: boolean; editable?: boolean },
    ) => {
      const [bodyResult, draftResult] = await Promise.all([
        loadPageBody(uid, pageId, {
          onFresh: (fresh) => {
            if (!isActive() || fresh.content === null) return;
            const ctrl = controllerRef.current;
            if (!ctrl) return;
            const outcome = resolveNoteConflict({
              localRev: ctrl.rev(),
              serverRev: fresh.rev,
              hasLocalEdits: ctrl.hasUnsaved(),
            });
            if (outcome === "use-server") {
              cloudBodyRef.current = fresh.content;
              editor?.commands.setContent(asContent(fresh.content), { emitUpdate: false });
              ctrl.reset({ value: fresh.content, rev: fresh.rev });
              excerptRef.current = plainTextOf(fresh.content);
            } else if (outcome === "conflict") {
              setConflictModal({
                serverContent: fresh.content,
                serverRev: fresh.rev,
                sideBySide: false,
              });
            }
          },
        }).then(
          (body) => ({ ok: true as const, body }),
          (error: unknown) => ({ ok: false as const, error }),
        ),
        loadDraft(uid, pageId),
      ]);
      if (!isActive()) return null;

      let draft = draftResult.status === "ok" ? draftResult.draft : null;
      if (draftResult.status === "unreadable") {
        // Keep the unreadable encrypted record untouched under a stash key (D8).
        await stashDraft(uid, pageId).catch(() => false);
        setUnreadableDraftWarning(true);
        toast.warning("Needs your attention: an unreadable draft was set aside.", {
          id: `unreadable-draft-${pageId}`,
        });
        draft = null;
      }

      const isOfflineNow = typeof window !== "undefined" && getConnectivityState() !== "online";
      let body: LoadedBody;
      if (bodyResult.ok) {
        body = bodyResult.body;
      } else if (draft) {
        // C5: even if an uncached Drive/remote body fails offline, still open and show the local draft.
        body = {
          content: null,
          rev: draft.baseRev ?? 0,
          store: page?.bodyRef?.kind ?? "inline",
          offlineUnavailable: true,
        };
      } else if (isOfflineNow) {
        editor?.setEditable(false);
        setLoadState({ kind: "offline-missing" });
        return null;
      } else {
        throw bodyResult.error;
      }

      if ((body.offlineUnavailable || body.content === null) && !draft && isOfflineNow) {
        editor?.setEditable(false);
        setLoadState({ kind: "offline-missing" });
        return null;
      }
      const cloud = body.content ?? EMPTY_DOC;
      const cloudJson = JSON.stringify(cloud);
      cloudBodyRef.current = cloud;
      pageBodyKindRef.current = body.store;
      bodyRefRef.current = page?.bodyRef;
      excerptRef.current = plainTextOf(cloud);
      lastTouchRef.current = Date.now();
      // Decide by server revision and content, never by timestamps such as
      // `updatedAt`, which also moves on rename/tag/favourite/move.
      let rev = body.rev;
      let decision: ReturnType<typeof decideDraft> | null = null;
      if (draft) {
        const baseRev = effectiveBaseRev(draft.baseRev, draft.sent, body.rev, await contentDigest(cloud));
        // A draft newer than the body we could read means that body is a stale local copy.
        const staleBody = baseRev !== null && baseRev > body.rev;
        if (staleBody) rev = baseRev;
        decision = decideDraft(baseRev, rev, JSON.stringify(draft.json) === cloudJson, pageStatusRef.current);
        // Set the older text aside before typing can overwrite its draft.
        if (decision === "copy") {
          await stashDraft(uid, pageId);
          void syncPendingDrafts(uid);
        }
        if (!isActive()) return null;
      }

      if (options?.resetController && controllerRef.current) {
        controllerRef.current.reset({ value: cloud, rev });
      }
      if (draft && (decision === "save" || decision === "keep")) {
        // "keep" is a trashed page: show the newest text; it can be restored or copied.
        recoveredDraftRef.current = draft.json;
        editor?.commands.setContent(asContent(draft.json), { emitUpdate: false });
        if (options?.resetController && controllerRef.current) {
          controllerRef.current.change(draft.json);
          recoveredDraftRef.current = null;
        }
      } else {
        editor?.commands.setContent(asContent(cloud), { emitUpdate: false });
        if (draft && decision === "discard" && !isOfflineNow) {
          const draftDigest = await contentDigest(draft.json);
          // Delete only after the server (not a local copy) is seen to hold the same text.
          void loadBodyFromServer(uid, pageId).then((server) => {
            if (server.status === "ok" && JSON.stringify(server.content) === JSON.stringify(draft.json)) {
              return clearDraft(uid, pageId, draftDigest);
            }
          });
        }
      }

      const canEdit = options?.editable ?? true;
      editor?.setEditable(canEdit);
      setLoadState({ kind: "ready", rev, store: body.store });
      markNotePerf(NOTE_PERF_MARKS.bodyShown, { fromDraft: Boolean(draft && decision === "save") });
      return { rev, store: body.store };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, pageId, editor, loadPageBody],
  );

  // Load the cloud body and apply a newer encrypted local draft so it can sync again.
  React.useEffect(() => {
    let active = true;
    // Reset the view state when the route/page changes: this is the load effect itself.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoadState({ kind: "loading" });
    setStatus("saved");
    setReadOnlyReason(null);
    setUnreadableDraftWarning(false);
    recoveredDraftRef.current = null;
    setAskOpen(false);
    setAskInfo(null);
    askDismissedRef.current = false;
    chosenStoreRef.current = null;

    // Exclusive per-note editor lock: only one tab writes at a time (D3 / Q2).
    const lockPromise = acquireEditorLock(uid, pageId, {
      onTakeoverRequested: async () => {
        await controllerRef.current?.flush();
        if (active) setReadOnlyReason("other-tab");
      },
    });
    let unsubRelease: (() => void) | null = null;

    void (async () => {
      try {
        const lockHandle = await lockPromise;
        if (!active) {
          lockHandle.release();
          return;
        }
        lockHandleRef.current = lockHandle;
        setReadOnlyReason(lockHandle.acquired ? null : "other-tab");
        unsubRelease = lockHandle.onReleased((reason) => {
          if (!active || reason !== "closed" || lockHandle.acquired) return;
          void lockHandle.tryAcquireIfFree().then(async (won) => {
            if (!active || !won) return;
            await applyLoadedIntoEditor(() => active, { resetController: true, editable: !reading });
            if (active) setReadOnlyReason(null);
          });
        });

        await applyLoadedIntoEditor(() => active, { editable: lockHandle.acquired });
      } catch (error) {
        if (!active) return;
        editor?.setEditable(false);
        setLoadState({ kind: "error", message: messageOf(error, "Couldn't load this page.") });
      }
    })();

    return () => {
      active = false;
      unsubRelease?.();
      const currentHandle = lockHandleRef.current;
      lockHandleRef.current = null;
      // Release after the controller (cleaned up right after this) has stored its last text.
      window.setTimeout(() => {
        void lockPromise.then(async (resolved) => {
          await disposedRef.current.catch(() => {});
          (currentHandle ?? resolved).release();
          void syncPendingDrafts(uid);
        });
      }, 0);
    };
    // `editor` mounts once; page metadata is intentionally read from refs so a
    // metadata touch does not reload the document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, pageId, editor, loadPageBody, applyLoadedIntoEditor]);

  // Keep the header in sync with decrypted metadata without clobbering active typing.
  React.useEffect(() => {
    // Decrypted metadata arrives after the first render; mirror it into the header.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (info && !info.failed) setTitle(info.title);
  }, [info?.title, info?.failed, info]);
  const tagsKey = info?.tags?.join("\u0000") ?? "";
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (info && !info.failed) setTags(info.tags);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagsKey, info?.failed]);

  // Learn whether Drive can be used before the first large save needs it.
  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) {
          if (active) setDriveReady("not_connected");
          return;
        }
        const connections = await listDriveConnections(token);
        if (active) setDriveReady(driveStatus(connections));
      } catch {
        if (active) setDriveReady("not_connected");
      }
    })();
    return () => {
      active = false;
    };
  }, [uid]);

  // The controller exists only after a successful load (B5).
  React.useEffect(() => {
    if (loadState.kind !== "ready" || !editor) return;
    const initialValue = cloudBodyRef.current;

    const controller = createSaveController<unknown>(
      {
        write: async (value, expectedRev) => {
          const encoded = await encodeBody(value);
          const storedBytes = estimateEnvelopeBytes(encoded.b.length);
          const chars = JSON.stringify(value).length;
          const fits = chars <= LIMITS.firebaseChars && storedBytes <= LIMITS.firebaseStored;
          const current: "inline" | "drive" =
            chosenStoreRef.current === "drive" ||
            (chosenStoreRef.current !== "keep" && pageBodyKindRef.current === "drive")
              ? "drive"
              : "inline";
          const plan = planPageStorage({
            storedBytes,
            chars,
            driveStatus: toDriveStatus(driveReadyRef.current),
            pref: prefRef.current,
            current,
          });

          if (plan === "ask") {
            setAskInfo({ storedBytes, chars, fits });
            if (!askDismissedRef.current) setAskOpen(true);
            throw new NoteHoldError();
          }
          if (plan === "local-only") {
            setAskInfo({ storedBytes, chars, fits });
            throw new NoteHoldError("Not saved to the cloud");
          }
          if (plan === "too-large") {
            toast.error("This page is too large; split it into smaller pages");
            throw new NoteHoldError("This page is too large");
          }

          const store = plan === "drive" ? "drive" : "inline";
          const saved = await savePageBody(uid, pageId, value, {
            expectedRev,
            store,
            queueOffline: true,
            strictRev: true,
          });
          pageBodyKindRef.current = saved.store;

          const excerpt = plainTextOf(value);
          const bodyRef = {
            kind: saved.store,
            key: saved.blobKey,
            bytes: saved.storedBytes,
            version: String(saved.rev),
          } satisfies NonNullable<NotePageMeta["bodyRef"]>;
          const previousKind = bodyRefRef.current?.kind;
          bodyRefRef.current = bodyRef;
          const now = Date.now();
          if (excerpt !== excerptRef.current || previousKind !== saved.store || now - lastTouchRef.current > 120_000) {
            excerptRef.current = excerpt;
            lastTouchRef.current = now;
            void touchPage(uid, pageId, { excerpt, bodyRef }).catch((error: unknown) => {
              toast.error(messageOf(error, "Couldn't sync the note details"));
            });
          }
          return { rev: saved.rev, confirmed: saved.confirmed, ack: saved.ack };
        },
        saveDraft: (value, baseRev) => saveDraft(uid, pageId, value, baseRev),
        clearDraft: async (confirmedValue) => {
          const digest = confirmedValue !== undefined ? await contentDigest(confirmedValue) : undefined;
          await clearDraft(uid, pageId, digest);
        },
        recordSent: (value, rev) => markDraftSent(uid, pageId, value, rev),
        isOnline: () => getConnectivityState() === "online",
        onStatus: setStatus,
        now: () => Date.now(),
        setTimer: (fn, ms) => window.setTimeout(fn, ms),
        clearTimer: (handle) => window.clearTimeout(handle as number),
      },
      { value: initialValue, rev: loadState.rev }
    );

    // A fresh controller starts clean; recovery below immediately marks it dirty.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStatus("saved");
    controllerRef.current = controller;
    if (recoveredDraftRef.current !== null) {
      controller.change(recoveredDraftRef.current);
      recoveredDraftRef.current = null;
    }

    const flushOnHidden = () => {
      if (document.visibilityState === "hidden") void controller.flush();
    };
    const flush = () => {
      void controller.flush();
    };

    document.addEventListener("visibilitychange", flushOnHidden);
    window.addEventListener("pagehide", flush);
    window.addEventListener("blur", flush);
    window.addEventListener(FLUSH_DRAFTS_EVENT, flush);
    const unregisterFlush = registerActiveEditorFlush(() => controller.flush());

    return () => {
      unregisterFlush();
      document.removeEventListener("visibilitychange", flushOnHidden);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("blur", flush);
      window.removeEventListener(FLUSH_DRAFTS_EVENT, flush);
      controllerRef.current = null;
      disposedRef.current = controller.dispose();
    };
  }, [loadState, editor, uid, pageId, savePageBody, touchPage]);

  // Warn before leaving only while the controller still has unsaved text.
  React.useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (!controllerRef.current?.hasUnsaved()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [setProgress]);

  const applyReading = React.useCallback(
    (next: boolean) => {
      if (next) void controllerRef.current?.flush();
      const scrollEl = scrollRef.current;
      if (scrollEl) {
        if (scrollEl.scrollTop <= 2) {
          scrollAnchorRef.current = { atTop: true, index: 0, viewportTop: 0 };
        } else {
          const scrollRect = scrollEl.getBoundingClientRect();
          const children = Array.from(editor?.view.dom.children ?? []) as HTMLElement[];
          let targetIndex = 0;
          let targetTop = 0;
          for (let i = 0; i < children.length; i += 1) {
            const rect = children[i].getBoundingClientRect();
            if (rect.bottom > scrollRect.top + 8) {
              targetIndex = i;
              targetTop = rect.top;
              break;
            }
          }
          scrollAnchorRef.current = { atTop: false, index: targetIndex, viewportTop: targetTop };
        }
      }
      const nextState = transitionReadingMode({
        nextReading: next,
        currentReading: reading,
        currentFocusMode: focusMode,
        focusBeforeReading: focusBeforeReadingRef.current,
        isPhone,
      });
      focusBeforeReadingRef.current = nextState.focusBeforeReading;
      setHasToggledReading(true);
      setReading(nextState.reading);
      setFocusMode(nextState.focusMode);
      window.dispatchEvent(new CustomEvent("sl:note-reading-state", { detail: nextState.reading }));
      try {
        window.localStorage.setItem("sl:note-reading", nextState.reading ? "1" : "0");
      } catch {
        // storage can be blocked: the choice just is not remembered
      }
    },
    [editor, focusMode, isPhone, reading, setFocusMode, setReading, setHasToggledReading]
  );

  // Preserve the reader's scroll position across Read <-> Edit layout transitions.
  React.useLayoutEffect(() => {
    const anchor = scrollAnchorRef.current;
    const scrollEl = scrollRef.current;
    if (!anchor || !scrollEl) return;
    scrollAnchorRef.current = null;
    if (anchor.atTop) {
      scrollEl.scrollTop = 0;
      return;
    }
    const children = Array.from(editor?.view.dom.children ?? []) as HTMLElement[];
    const target = children[anchor.index];
    if (!target) return;
    const newTop = target.getBoundingClientRect().top;
    const delta = newTop - anchor.viewportTop;
    if (Math.abs(delta) > 0.5) {
      scrollEl.scrollTop += delta;
    }
  }, [reading, editor]);

  // Keep ReadingBar mounted during its 200ms exit fade/slide, and briefly overlay closing edit chrome.
  React.useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reading) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync mounted state with reading transitions
      setReadingBarRendered(true);
      if (hasToggledReading && !reduced) {
        setEditChromeClosing(true);
        const timer = window.setTimeout(() => setEditChromeClosing(false), 200);
        return () => window.clearTimeout(timer);
      }
      setEditChromeClosing(false);
      return;
    }

    setEditChromeClosing(false);
    if (!readingBarRendered) return;
    if (!hasToggledReading || reduced) {
      setReadingBarRendered(false);
      return;
    }
    const timer = window.setTimeout(() => setReadingBarRendered(false), 200);
    return () => window.clearTimeout(timer);
  }, [reading, hasToggledReading, readingBarRendered]);

  React.useEffect(() => {
    if (isPhone && focusMode && !reading) {
      setFocusMode(false);
    }
  }, [isPhone, focusMode, reading, setFocusMode]);

  React.useEffect(() => {
    const enterReading = () => applyReading(true);
    window.addEventListener("sl:note-reading", enterReading);
    return () => window.removeEventListener("sl:note-reading", enterReading);
  }, [applyReading]);

  // The editor is only editable when the page is ready, we are not reading, and this tab owns the lock.
  React.useEffect(() => {
    if (!editor || loadState.kind !== "ready") return;
    const canEdit = !reading && readOnlyReason === null;
    editor.setEditable(canEdit);
    if (!canEdit) {
      editor.commands.cancelPainter();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- close insert dialog if page becomes non-editable
      setInsertTemplateOpen(false);
      setFindReplaceExpanded(false);
    }
  }, [editor, reading, readOnlyReason, loadState.kind]);

  const openFindPanel = React.useCallback(
    (withReplace: boolean) => {
      if (loadState.kind !== "ready" || !editor) return;
      const allowReplace = !reading && readOnlyReason === null && editor.isEditable;
      const { from, to, empty } = editor.state.selection;
      let prefill: string | null = null;
      if (!empty) {
        const selected = editor.state.doc.textBetween(from, to, " ");
        if (selected.trim().length > 0 && !selected.includes("\n") && selected.length <= 200) {
          prefill = selected;
        }
      }
      setFindPrefill(prefill);
      setFindFocusTick((n) => n + 1);
      setFindReplaceExpanded(allowReplace && withReplace);
      setFindOpen(true);
    },
    [
      loadState.kind,
      editor,
      reading,
      readOnlyReason,
      setFindPrefill,
      setFindFocusTick,
      setFindReplaceExpanded,
      setFindOpen,
    ],
  );

  const closeFindPanel = React.useCallback(() => {
    setFindOpen(false);
    setFindPrefill(null);
    editor?.commands.clear();
    editor?.commands.focus();
  }, [editor, setFindOpen, setFindPrefill]);

  React.useEffect(() => {
    const onOpenReplace = () => openFindPanel(true);
    window.addEventListener("sl:note-find-replace", onOpenReplace);
    return () => window.removeEventListener("sl:note-find-replace", onOpenReplace);
  }, [openFindPanel]);

  React.useEffect(() => {
    const openInsertTemplate = () => {
      if (reading || readOnlyReason !== null || loadState.kind !== "ready" || !editor?.isEditable) return;
      setInsertTemplateOpen(true);
    };
    window.addEventListener("sl:open-insert-template", openInsertTemplate);
    return () => window.removeEventListener("sl:open-insert-template", openInsertTemplate);
  }, [reading, readOnlyReason, loadState.kind, editor]);

  // Recover automatically if the other tab closed/crashed without delivering a broadcast.
  React.useEffect(() => {
    if (readOnlyReason !== "other-tab") return;
    const tryRecover = () => {
      const handle = lockHandleRef.current;
      if (!handle || handle.acquired) return;
      void handle.tryAcquireIfFree().then(async (won) => {
        if (!won) return;
        await applyLoadedIntoEditor(() => true, { resetController: true, editable: !reading });
        setReadOnlyReason(null);
      });
    };
    window.addEventListener("focus", tryRecover);
    return () => window.removeEventListener("focus", tryRecover);
  }, [readOnlyReason, applyLoadedIntoEditor, reading]);

  const handleTakeOver = async () => {
    const handle = lockHandleRef.current;
    if (!handle || takingOver) return;
    setTakingOver(true);
    try {
      const ok = await handle.takeOver();
      if (!ok) {
        toast.error("The other tab didn't release editing yet. Try again.");
        return;
      }
      await applyLoadedIntoEditor(() => true, { resetController: true, editable: !reading });
      setReadOnlyReason(null);
    } finally {
      setTakingOver(false);
    }
  };

  // Keep the format painter status chip and cursor state in sync.
  React.useEffect(() => {
    if (!editor) return;
    const sync = () => {
      const state = getPainterStorage(editor);
      setPainterInfo({
        armed: state.armed && editor.isEditable,
        label: describeStyle(state.snapshot),
      });
    };
    sync();
    editor.on("transaction", sync);
    return () => {
      editor.off("transaction", sync);
    };
  }, [editor]);

  // Restore the last reading choice for this device only once the page is ready,
  // so loading errors or missing offline notes never hide navigation without an exit.
  React.useEffect(() => {
    if (loadState.kind !== "ready" || restoredReadingRef.current) return;
    restoredReadingRef.current = true;
    let saved = false;
    try {
      saved = window.localStorage.getItem("sl:note-reading") === "1";
    } catch {
      // storage can be blocked: start in edit mode
    }
    if (!saved) return;
    setReading(true);
    setFocusMode(true);
    window.dispatchEvent(new CustomEvent("sl:note-reading-state", { detail: true }));
  }, [loadState.kind, setFocusMode]);

  // Always restore the app chrome and reading broadcast when this editor unmounts.
  React.useEffect(
    () => () => {
      setFocusMode(false);
      window.dispatchEvent(new CustomEvent("sl:note-reading-state", { detail: false }));
    },
    [setFocusMode],
  );

  // Find/Replace (Ctrl/Cmd+F, Ctrl+H, Cmd+Alt+F), Alt+R (reading), Escape (find first, then reading/focus).
  React.useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-radix-menu-content], [data-radix-popover-content]',
        )
      ) return;
      const lower = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && lower === "f") {
        event.preventDefault();
        openFindPanel(false);
        return;
      }
      if (
        (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && lower === "h") ||
        ((event.metaKey || event.ctrlKey) && event.altKey && !event.shiftKey && lower === "f")
      ) {
        event.preventDefault();
        openFindPanel(true);
        return;
      }
      if (event.key === "Escape" && findOpen) {
        event.preventDefault();
        closeFindPanel();
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && lower === "r") {
        event.preventDefault();
        applyReading(!reading);
      } else if (event.key === "Escape" && reading) {
        event.preventDefault();
        applyReading(false);
      } else if (event.key === "Escape" && focusMode) {
        event.preventDefault();
        setFocusMode(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [reading, applyReading, focusMode, setFocusMode, findOpen, openFindPanel, closeFindPanel]);

  // Ctrl/Cmd+S flushes the controller (the manual save now lives here).
  React.useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void controllerRef.current?.flush();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [setEndStretch]);

  // Build the reading-mode outline from the document headings, debounced.
  React.useEffect(() => {
    if (!editor || !reading) return;
    let timer: number | undefined;
    const update = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setOutline(buildOutline(editor.getJSON())), 200);
    };
    // Entering reading mode is exactly when the outline should first appear.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOutline(buildOutline(editor.getJSON()));
    editor.on("update", update);
    return () => {
      window.clearTimeout(timer);
      editor.off("update", update);
    };
  }, [editor, reading]);

  const handleScroll = React.useCallback(() => {
    if (progressFrameRef.current !== null) return;
    progressFrameRef.current = window.requestAnimationFrame(() => {
      progressFrameRef.current = null;
      const element = scrollRef.current;
      if (!element) return;
      const max = element.scrollHeight - element.clientHeight;
      setProgress(max <= 0 ? 100 : Math.min(100, Math.max(0, (element.scrollTop / max) * 100)));
    });
  }, [setProgress]);

  const clearOverscrollTimer = React.useCallback(() => {
    if (overscrollTimerRef.current !== null) {
      window.clearTimeout(overscrollTimerRef.current);
      overscrollTimerRef.current = null;
    }
  }, []);

  const springBackEndMark = React.useCallback(
    (delayMs = 0, withCooldown = false) => {
      clearOverscrollTimer();
      const finish = () => {
        overscrollDistanceRef.current = 0;
        setEndStretch(0);
        if (withCooldown) {
          wheelCooldownUntilRef.current = Date.now() + 260;
        }
      };
      if (delayMs <= 0) {
        finish();
        return;
      }
      overscrollTimerRef.current = window.setTimeout(finish, delayMs);
    },
    [clearOverscrollTimer, setEndStretch],
  );

  const applyEndMarkDistance = React.useCallback((distance: number) => {
    const element = scrollRef.current;
    if (!element || element.scrollHeight <= element.clientHeight) return;
    if (window.getSelection()?.toString()) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setEndStretch(reduced ? 40 : overscrollStretch(distance));
  }, [setEndStretch]);

  React.useEffect(() => clearOverscrollTimer, [clearOverscrollTimer]);

  const scrollToHeading = React.useCallback(
    (index: number) => {
      if (!editor) return;
      const headings = Array.from(
        editor.view.dom.querySelectorAll<HTMLElement>("h1, h2, h3")
      ).filter((element) => (element.textContent ?? "").trim() !== "");
      headings[index]?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [editor]
  );

  const commitTitle = async (value: string) => {
    const next = value.trim() || "Untitled";
    if (next === (info?.title ?? "")) {
      setTitle(next);
      return;
    }
    setTitle(next);
    try {
      await savePageText(uid, pageId, { title: next });
    } catch {
      setTitle(info?.title ?? "Untitled");
    }
  };

  const addTag = async () => {
    const value = tagInput.trim().replace(/^#/, "").replace(/\s+/g, "-").toLowerCase();
    setTagInput("");
    if (!value || tags.includes(value)) return;
    const previous = tags;
    const next = [...tags, value];
    setTags(next);
    try {
      await savePageText(uid, pageId, { tags: next });
    } catch {
      setTags(previous);
    }
  };

  const removeTag = async (tag: string) => {
    const previous = tags;
    const next = tags.filter((item) => item !== tag);
    setTags(next);
    try {
      await savePageText(uid, pageId, { tags: next });
    } catch {
      setTags(previous);
    }
  };

  const saveNow = () => {
    void controllerRef.current?.flush();
  };

  const connectDrive = () => {
    const value = editor?.getJSON();
    if (value) {
      const baseRev = controllerRef.current?.baseRev() ?? (loadState.kind === "ready" ? loadState.rev : 0);
      void saveDraft(uid, pageId, value, baseRev).finally(() => router.push("/settings/google#drive"));
      return;
    }
    router.push("/settings/google#drive");
  };

  const chooseDrive = () => {
    chosenStoreRef.current = "drive";
    askDismissedRef.current = false;
    setAskOpen(false);
    if (remember) void setPref("notesLargeBodies", "drive");
    controllerRef.current?.setLocalOnly(false);
  };

  const chooseKeep = () => {
    chosenStoreRef.current = "keep";
    askDismissedRef.current = false;
    setAskOpen(false);
    if (remember) void setPref("notesLargeBodies", "keep");
    controllerRef.current?.setLocalOnly(false);
  };

  const chooseLocalOnly = () => {
    askDismissedRef.current = true;
    setAskOpen(false);
    controllerRef.current?.setLocalOnly(true);
  };

  const openAsk = () => {
    askDismissedRef.current = false;
    setAskOpen(true);
  };

  const loadNewerVersion = async () => {
    if (!editor || !controllerRef.current) return;
    setRestoring(true);
    try {
      await saveDraft(uid, pageId, editor.getJSON(), controllerRef.current.baseRev());
      const discardedDigest = await contentDigest(editor.getJSON());
      // Read past the local copies: an older copy would only raise the same conflict again.
      const server = getConnectivityState() === "online" ? await loadBodyFromServer(uid, pageId) : null;
      const body = server?.status === "ok" ? server : await loadPageBody(uid, pageId);
      const cloud = body.content ?? EMPTY_DOC;
      editor.commands.setContent(asContent(cloud), { emitUpdate: false });
      controllerRef.current.reset({ value: cloud, rev: body.rev });
      excerptRef.current = plainTextOf(cloud);
      await clearDraft(uid, pageId, discardedDigest);
      toast.success("Loaded the newer version");
    } catch (error) {
      toast.error(messageOf(error, "Couldn't load the newer version"));
    } finally {
      setRestoring(false);
    }
  };

  const saveMineAsCopy = async () => {
    if (!editor || !controllerRef.current) return;
    setRestoring(true);
    try {
      const local = editor.getJSON();
      const copy = await createPageWithContent(
        uid,
        page?.parentId ?? null,
        conflictCopyTitle(titleRef.current),
        local
      );
      if (copy) await loadNewerVersion();
      else toast.error("Couldn't create the copy");
    } catch (error) {
      toast.error(messageOf(error, "Couldn't create the copy"));
    } finally {
      setRestoring(false);
    }
  };

  const saveAsTemplate = async () => {
    const name = templateName.trim();
    if (!name) return;
    setTemplateSaving(true);
    try {
      await controllerRef.current?.flush();
      await createTemplateFromPage(uid, pageId, name);
      setTemplateOpen(false);
      setTemplateName("");
      toast.success(`Saved “${name}” as a template`);
    } catch {
      // the store already showed the error
    } finally {
      setTemplateSaving(false);
    }
  };

  const handleApplyTemplate = async ({
    name,
    content,
    placement,
  }: {
    name: string;
    content: unknown;
    placement: TemplatePlacement;
  }): Promise<boolean> => {
    if (!editor || reading || readOnlyReason !== null || !editor.isEditable) return false;
    let tr: ReturnType<typeof buildApplyTemplateTransaction>;
    try {
      tr = buildApplyTemplateTransaction(editor.state, content, placement);
    } catch {
      toast.error("This template could not be inserted into the page.");
      return false;
    }
    if (!tr) {
      toast.error("This template is empty.");
      return false;
    }

    const nextJson = tr.doc.toJSON();
    const encoded = await encodeBody(nextJson);
    const storedBytes = estimateEnvelopeBytes(encoded.b.length);
    if (storedBytes > LIMITS.hard) {
      toast.error("This page would exceed the 5 MB limit; split it into smaller pages.");
      return false;
    }

    const wasEmpty = isNoteDocEmpty(editor.state.doc);
    editor.view.dispatch(tr.scrollIntoView());
    editor.commands.focus();

    if (wasEmpty) {
      const nextTitle = resolveAppliedPageTitle(titleRef.current, name);
      if (nextTitle !== titleRef.current) {
        setTitle(nextTitle);
        void savePageText(uid, pageId, { title: nextTitle }).catch(() => {
          setTitle(info?.title ?? "Untitled");
        });
      }
    }
    toast.success(`Inserted “${name}”`);
    return true;
  };

  const moveBackToFirebase = async () => {
    if (!editor || !controllerRef.current) return;
    setRestoring(true);
    try {
      await controllerRef.current.flush();
      const value = editor.getJSON();
      const saved = await savePageBody(uid, pageId, value, {
        expectedRev: controllerRef.current.rev(),
        store: "inline",
      });
      controllerRef.current.reset({ value, rev: saved.rev });
      chosenStoreRef.current = "keep";
      pageBodyKindRef.current = "inline";
      toast.success("Moved back to Firebase");
    } catch (error) {
      toast.error(messageOf(error, "Couldn't move this page back to Firebase"));
    } finally {
      setRestoring(false);
    }
  };

  if (!editor || loadState.kind === "loading") {
    return <EditorSkeleton />;
  }

  if (loadState.kind === "offline-missing") {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-md text-center">
          <WifiOff className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
          <p className="text-lg font-medium">This note is not available offline yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Connect to the internet to open it, or choose &ldquo;Make available offline&rdquo; from the page menu while connected.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button variant="outline" onClick={() => setSelectedPageId(null)}>
              Back to notes
            </Button>
            <Button
              onClick={() => {
                setLoadState({ kind: "loading" });
                void applyLoadedIntoEditor(() => true, { editable: lockHandleRef.current?.acquired ?? true }).catch(
                  (error: unknown) =>
                    setLoadState({ kind: "error", message: messageOf(error, "Couldn't load this page.") }),
                );
              }}
            >
              Retry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (loadState.kind === "error") {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-md text-center">
          <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-destructive" />
          <p className="text-lg font-medium">Couldn&apos;t open this page</p>
          <p className="mt-1 text-sm text-muted-foreground">{loadState.message}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Editing is disabled so nothing can overwrite the saved text.
          </p>
          <Button
            className="mt-4"
            onClick={() => {
              setLoadState({ kind: "loading" });
              void loadPageBody(uid, pageId)
                .then((body) => {
                  const cloud = body.content ?? EMPTY_DOC;
                  editor?.commands.setContent(asContent(cloud), { emitUpdate: false });
                  editor?.setEditable(true);
                  excerptRef.current = plainTextOf(cloud);
                  setLoadState({ kind: "ready", rev: body.rev, store: body.store });
                })
                .catch((error: unknown) =>
                  setLoadState({ kind: "error", message: messageOf(error, "Couldn't load this page.") })
                );
            }}
          >
            Retry
          </Button>
        </div>
      </div>
    );
  }

  /* eslint-disable react-hooks/refs -- these choices are written by dialog handlers, which re-render this header */
  const storedInDrive =
    chosenStoreRef.current === "drive" ||
    (chosenStoreRef.current !== "keep" && (pageBodyKindRef.current === "drive" || page?.bodyRef?.kind === "drive"));
  /* eslint-enable react-hooks/refs */
  const canMoveBack =
    storedInDrive && ((page?.bodyRef?.bytes ?? 0) === 0 || (page?.bodyRef?.bytes ?? 0) <= LIMITS.firebaseStored);
  const canSave =
    readOnlyReason === null &&
    (status === "dirty" || status === "offline" || status === "error" || status === "device");
  const breadcrumb = breadcrumbOf(page, pages, meta);

  const handleCopyWholeNote = async () => {
    try {
      const json = editor?.getJSON();
      if (!json) {
        toast.error("This note isn't available offline yet.");
        return;
      }
      const method = await copyWholeNoteToClipboard(json, {
        pageId,
        title,
        tags,
      });
      toast.success(
        method === "clipboard-item"
          ? "Copied whole note (rich text & Markdown)"
          : "Copied whole note as Markdown",
      );
    } catch {
      toast.error("Could not copy note to clipboard.");
    }
  };

  const findPanelNode = (
    <FindReplacePanel
      editor={editor}
      scrollRef={scrollRef}
      open={findOpen}
      replaceExpanded={findReplaceExpanded}
      onReplaceExpandedChange={setFindReplaceExpanded}
      canReplace={!reading && readOnlyReason === null && editor.isEditable}
      focusTick={findFocusTick}
      prefillQuery={findPrefill}
      onClose={closeFindPanel}
    />
  );

  const readingBarMounted = reading || readingBarRendered;

  return (
    <div
      className="note-surface page-enter-fade relative flex h-full min-w-0 flex-col"
      data-note-bg={prefs.noteBg}
      data-note-width={prefs.noteWidth}
      data-note-font={prefs.noteFont}
      data-reading={reading ? "true" : hasToggledReading ? "false" : undefined}
      data-painting={!reading && painterInfo.armed ? "true" : undefined}
      style={{ "--note-reading-scale": fontScale / 100 } as React.CSSProperties}
    >
      {readingBarMounted && (
        <div
          inert={!reading || undefined}
          aria-hidden={!reading || undefined}
          className={cn(
            "absolute inset-x-0 top-[var(--app-header-offset)] z-30 print:hidden",
            !reading && "pointer-events-none",
          )}
        >
          <ReadingBar
            title={title}
            progress={progress}
            fontScale={fontScale}
            onFontScale={setFontScale}
            onCopyWholeNote={() => void handleCopyWholeNote()}
            copyDisabled={loadState.kind !== "ready"}
            onExportPrint={() => setExportSheetOpen(true)}
            exportDisabled={loadState.kind !== "ready"}
            findOpen={findOpen}
            onToggleFind={() => {
              if (findOpen) closeFindPanel();
              else openFindPanel(false);
            }}
            state={hasToggledReading ? (reading ? "open" : "closing") : undefined}
            onExit={() => applyReading(false)}
          >
            {reading ? findPanelNode : null}
          </ReadingBar>
        </div>
      )}
      {reading && editChromeClosing && (
        <div
          aria-hidden="true"
          inert
          data-state="closing"
          className="sl-switch-bar pointer-events-none absolute inset-x-0 top-[var(--app-header-offset)] z-25 border-b border-border bg-card/95 backdrop-blur-sm print:hidden"
        >
          <div className="note-column-header py-2">
            <p className="truncate text-lg font-semibold text-foreground">{title || "Untitled"}</p>
          </div>
          {readOnlyReason === null && (
            <div className="h-10 border-t border-border bg-card/90" />
          )}
        </div>
      )}
      {focusMode && !reading && (
        <button
          type="button"
          onClick={() => setFocusMode(false)}
          className="fixed right-3 top-3 z-[80] hidden min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-background/95 px-4 text-sm font-medium shadow-lg backdrop-blur md:inline-flex print:hidden"
        >
          <Minimize2 className="h-4 w-4" />
          Exit focus (Esc)
        </button>
      )}

      {/* Printable title & tags header (only rendered when printing) */}
      <div className="hidden print:block print:mb-4 print:border-b print:border-border print:pb-3">
        {breadcrumb && <p className="text-xs text-muted-foreground">{breadcrumb}</p>}
        <h1 className="mt-1 text-2xl font-bold text-foreground">{title || "Untitled"}</h1>
        {tags.length > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">{tags.map((t) => `#${t}`).join(" ")}</p>
        )}
      </div>

      {/* Header and formatting toolbar scroll with the note; the toolbar sticks to the top.
          Keeping the header inside the scroll container avoids the collapse/expand scroll loop. */}
      <div className="flex min-h-0 flex-1 print:block print:overflow-visible">
        <div className="relative flex min-h-0 min-w-0 flex-1 print:block print:overflow-visible">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          onWheel={(event) => {
            const element = scrollRef.current;
            if (!element || event.deltaY <= 0 || element.scrollHeight <= element.clientHeight) return;
            if (Date.now() < wheelCooldownUntilRef.current && overscrollDistanceRef.current === 0) {
              return;
            }
            if (element.scrollTop + element.clientHeight >= element.scrollHeight - 2) {
              if (window.getSelection()?.toString()) return;
              overscrollDistanceRef.current = Math.min(320, overscrollDistanceRef.current + event.deltaY);
              applyEndMarkDistance(overscrollDistanceRef.current);
              springBackEndMark(160, true);
            }
          }}
          onTouchStart={(event) => {
            const element = scrollRef.current;
            const y = event.touches[0]?.clientY ?? null;
            clearOverscrollTimer();
            touchPullActiveRef.current = false;
            if (
              element &&
              y !== null &&
              element.scrollHeight > element.clientHeight &&
              element.scrollTop + element.clientHeight >= element.scrollHeight - 2
            ) {
              touchPullStartRef.current = y;
            } else {
              touchPullStartRef.current = null;
            }
          }}
          onTouchMove={(event) => {
            const element = scrollRef.current;
            const current = event.touches[0]?.clientY;
            if (!element || current === undefined || element.scrollHeight <= element.clientHeight) return;
            if (window.getSelection()?.toString()) return;
            const atBottom = element.scrollTop + element.clientHeight >= element.scrollHeight - 2;
            if (!atBottom) return;
            if (touchPullStartRef.current === null) {
              touchPullStartRef.current = current;
              return;
            }
            const pull = touchPullStartRef.current - current;
            if (pull > 0) {
              touchPullActiveRef.current = true;
              applyEndMarkDistance(pull);
            }
          }}
          onTouchEnd={() => {
            touchPullStartRef.current = null;
            if (touchPullActiveRef.current) {
              touchPullActiveRef.current = false;
              springBackEndMark(0);
            }
          }}
          onTouchCancel={() => {
            touchPullStartRef.current = null;
            if (touchPullActiveRef.current) {
              touchPullActiveRef.current = false;
              springBackEndMark(0);
            }
          }}
          className="note-scroll relative min-w-0 flex-1 overflow-auto overscroll-y-contain [overflow-anchor:none] scroll-pt-14 print:overflow-visible"
        >
      {!reading && (
      <div
        data-state={hasToggledReading ? "open" : undefined}
        className={cn(hasToggledReading && "sl-switch-bar", "border-b border-border print:hidden")}
      >
      <div className={cn("note-column-header py-2", focusMode && "md:pr-44")}>
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            {breadcrumb && (
              <AppTooltip label={breadcrumb} align="start" touch>
                <p className="truncate text-xs text-muted-foreground">
                  {breadcrumb}
                </p>
              </AppTooltip>
            )}
            <div className="flex min-w-0 items-center gap-2">
              <input
                value={title}
                disabled={readOnlyReason !== null}
                onChange={(event) => setTitle(event.target.value)}
                onBlur={(event) => {
                  void commitTitle(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    (event.target as HTMLInputElement).blur();
                  }
                }}
                placeholder="Untitled"
                aria-label="Page title"
                className="min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none placeholder:text-muted-foreground/50"
              />
              <SyncDot kind="note" id={pageId} />
              {tags.length > 0 && (
                <div className="hidden min-w-0 shrink items-center gap-1 overflow-hidden md:flex">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                    >
                      #{tag}
                      <button
                        type="button"
                        onClick={() => void removeTag(tag)}
                        className="cursor-pointer rounded hover:text-foreground"
                        aria-label={`Remove tag ${tag}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
          <Popover>
            <AppTooltip label="Tags">
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label={tags.length ? `Tags (${tags.length})` : "Tags"}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <Tag className="h-4 w-4" aria-hidden />
                  {tags.length > 0 && <span className="text-xs tabular-nums">{tags.length}</span>}
                </button>
              </PopoverTrigger>
            </AppTooltip>
            <PopoverContent align="end" className="w-72 space-y-2 p-3">
              <p className="text-xs font-medium text-muted-foreground">Tags</p>
              <div className="flex flex-wrap gap-1.5">
                {tags.length === 0 && <span className="text-xs text-muted-foreground">No tags yet.</span>}
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                  >
                    #{tag}
                    <button
                      type="button"
                      onClick={() => void removeTag(tag)}
                      className="cursor-pointer rounded hover:text-foreground"
                      aria-label={`Remove tag ${tag}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  value={tagInput}
                  onChange={(event) => setTagInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === ",") {
                      event.preventDefault();
                      void addTag();
                    }
                  }}
                  placeholder="Add tag"
                  aria-label="Add tag"
                  className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs outline-none placeholder:text-muted-foreground/60"
                />
                <Button type="button" size="sm" variant="outline" disabled={!tagInput.trim()} onClick={() => void addTag()}>
                  Add
                </Button>
              </div>
            </PopoverContent>
          </Popover>
          <AppTooltip label={focusMode ? "Exit focus mode (Esc)" : "Focus: write without distractions"}>
            <button
              type="button"
              onClick={() => setFocusMode(!focusMode)}
              aria-label={focusMode ? "Exit focus mode (Esc)" : "Focus: write without distractions"}
              aria-pressed={focusMode}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground max-md:hidden"
            >
              {focusMode ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              <span className="hidden lg:inline">{focusMode ? "Exit focus" : "Focus"}</span>
            </button>
          </AppTooltip>
          <AppTooltip label="Read: no editing (Alt+R)">
            <button
              type="button"
              onClick={() => applyReading(true)}
              disabled={loadState.kind !== "ready"}
              aria-label="Read: no editing (Alt+R)"
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 max-md:hidden"
            >
              <BookOpen className="h-4 w-4" />
              <span className="hidden lg:inline">Read</span>
            </button>
          </AppTooltip>
          <NoteExportMenu
            pageId={pageId}
            getTitle={() => title}
            getTags={() => tags}
            getContentJson={() => editor.getJSON()}
            disabled={loadState.kind !== "ready"}
          />
          <AppTooltip label="Save now (Ctrl+S)">
            <button
              type="button"
              onClick={saveNow}
              disabled={!canSave}
              aria-label="Save now (Ctrl+S)"
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Save className="h-4 w-4" />
              <span className="hidden lg:inline">Save</span>
            </button>
          </AppTooltip>
          <DropdownMenu>
            <AppTooltip label="Page actions">
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md p-1.5 transition-colors hover:bg-secondary"
                  aria-label="Page actions"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
            </AppTooltip>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Page</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => void toggleFavorite(uid, pageId)}>
                <Heart className={cn("h-4 w-4", page?.isFavorite && "fill-current text-yellow-500")} />
                {page?.isFavorite ? "Remove from favorites" : "Add to favorites"}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void togglePinOffline(uid, pageId)}>
                {pinnedNoteIds.has(pageId) ? (
                  <><CloudOff className="h-4 w-4" /> Remove from offline</>
                ) : (
                  <><CloudDownload className="h-4 w-4" /> Make available offline</>
                )}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void duplicatePage(uid, pageId, { withSubpages: true })}>
                <CopyPlus className="h-4 w-4" aria-hidden /> Duplicate with subpages
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Look and share</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => { window.setTimeout(() => setAppearanceOpen(true), 0); }}>
                <Palette className="h-4 w-4" /> Appearance…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { window.setTimeout(() => setShareOpen(true), 0); }} disabled={loadState.kind !== "ready"}>
                <Share2 className="h-4 w-4" /> Share…
              </DropdownMenuItem>
              <DropdownMenuItem disabled={loadState.kind !== "ready"} onSelect={() => void handleCopyWholeNote()}>
                <Copy className="h-4 w-4" /> Copy whole note
              </DropdownMenuItem>
              <DropdownMenuItem
                className="md:hidden"
                disabled={loadState.kind !== "ready"}
                onSelect={() => { window.setTimeout(() => setExportSheetOpen(true), 0); }}
              >
                <Download className="h-4 w-4" /> Export &amp; print…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Templates</DropdownMenuLabel>
              {!reading && readOnlyReason === null && editor.isEditable && loadState.kind === "ready" && (
                <DropdownMenuItem
                  onSelect={() => {
                    window.setTimeout(() => setInsertTemplateOpen(true), 0);
                  }}
                >
                  <LayoutTemplate className="h-4 w-4" aria-hidden /> Insert template
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() => {
                  setTemplateName(title);
                  window.setTimeout(() => setTemplateOpen(true), 0);
                }}
              >
                <LayoutTemplate className="h-4 w-4" aria-hidden /> Save as template
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Manage</DropdownMenuLabel>
              {storedInDrive && canMoveBack && (
                <DropdownMenuItem disabled={restoring} onSelect={() => void moveBackToFirebase()}>
                  <Database className="h-4 w-4" aria-hidden /> Move back to Firebase
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => void toggleArchive(uid, pageId)}>
                <Archive className="h-4 w-4" />
                {page?.status === "archived" ? "Unarchive" : "Archive"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      </div>
      )}

      {readOnlyReason === "other-tab" && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 border-b border-amber-300/60 bg-amber-50 px-4 py-2 text-xs text-warning dark:bg-amber-950/40 dark:text-amber-200"
        >
          <span className="flex-1">
            Editing is open in another tab. This tab is read-only so edits cannot overwrite each other.
          </span>
          <Button size="sm" variant="outline" disabled={takingOver} onClick={() => void handleTakeOver()}>
            {takingOver ? "Switching…" : "Edit here"}
          </Button>
        </div>
      )}

      {unreadableDraftWarning && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 border-b border-destructive/40 bg-destructive/10 px-4 py-2 text-xs text-destructive"
        >
          <span className="flex-1">
            Needs your attention: an earlier encrypted draft on this device could not be read and was set aside so nothing overwrites it.
          </span>
          <Button size="sm" variant="outline" onClick={() => setUnreadableDraftWarning(false)}>
            Dismiss
          </Button>
        </div>
      )}

      {status === "conflict" && (
        <div className="flex flex-wrap items-center gap-2 border-b border-destructive/40 bg-destructive/10 px-4 py-2 text-xs">
          <span className="flex-1 text-destructive">
            This page changed elsewhere. Choose how to keep both versions without losing your edits.
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={restoring}
            onClick={async () => {
              const latest = await loadPageBody(uid, pageId).catch(() => null);
              setConflictModal({
                serverContent: latest?.content ?? cloudBodyRef.current ?? EMPTY_DOC,
                serverRev: latest?.rev ?? (loadState.kind === "ready" ? loadState.rev + 1 : 1),
                sideBySide: true,
              });
            }}
          >
            Open both side by side
          </Button>
          <Button size="sm" variant="outline" disabled={restoring} onClick={() => void loadNewerVersion()}>
            Use theirs
          </Button>
          <Button size="sm" variant="outline" disabled={restoring} onClick={() => void saveMineAsCopy()}>
            Keep mine as a copy
          </Button>
        </div>
      )}

      {status === "local-only" && (
        <div className="flex flex-wrap items-center gap-2 border-b border-amber-300/60 bg-amber-50 px-4 py-2 text-xs text-warning dark:bg-amber-950/40 dark:text-amber-200">
          <span className="flex-1">
            {driveReady === "connected"
              ? "Not saved to the cloud yet. Choose where this page should live."
              : "Not saved to the cloud. Connect Google Drive to sync this large page."}
          </span>
          <Button size="sm" variant="outline" onClick={openAsk}>
            Choose where to save
          </Button>
          {driveReady !== "connected" && (
            <Button size="sm" variant="outline" onClick={connectDrive}>
              Connect Google Drive
            </Button>
          )}
        </div>
      )}

      {!reading && readOnlyReason === null ? (
        <EditorToolbar
          editor={editor}
          findOpen={findOpen}
          switchState={hasToggledReading ? "open" : undefined}
          onToggleFind={() => {
            if (findOpen) closeFindPanel();
            else openFindPanel(false);
          }}
        >
          {findPanelNode}
        </EditorToolbar>
      ) : !reading && readOnlyReason !== null ? (
        <div className="sticky top-[var(--app-header-offset)] z-20 print:hidden">
          {findPanelNode}
        </div>
      ) : null}

      {!reading && painterInfo.armed && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-center gap-2 border-b border-primary/30 bg-primary/10 px-3 py-1 text-xs text-foreground"
        >
          <Paintbrush className="h-3.5 w-3.5 text-primary" aria-hidden />
          <span>
            Painting style (<strong>{painterInfo.label}</strong>) · select text to apply · Esc to cancel
          </span>
          <button
            type="button"
            onClick={() => editor.chain().focus().cancelPainter().run()}
            className="cursor-pointer rounded border border-border bg-background px-2 py-0.5 text-xs hover:bg-secondary"
          >
            Cancel
          </button>
        </div>
      )}

          <div className="note-column">
            <EditorContent editor={editor} />
            <div
              aria-hidden
              className="end-of-note-mark"
              style={{
                "--end-note-stretch": `${endStretch}px`,
                "--end-note-ratio": `${Math.min(1, endStretch / 40)}`,
                opacity: endStretch > 0 ? Math.min(1, 0.25 + (endStretch / 40) * 0.75) : 0,
              } as React.CSSProperties}
            >
              End of note
            </div>
          </div>
        </div>
        <NoteScrollThumb scrollRef={scrollRef} hasToolbar={!reading && readOnlyReason === null} />
        </div>
        {reading && (
          <div className="page-enter-fade print:hidden">
            <OutlineRail headings={outline} onSelect={scrollToHeading} />
          </div>
        )}
      </div>

      {!reading && readOnlyReason === null && <div className="print:hidden"><BlockToolbar editor={editor} /></div>}
      {!reading && readOnlyReason === null && <div className="print:hidden"><InsertPlusButton editor={editor} /></div>}
      {!reading && readOnlyReason === null && <div className="print:hidden"><TableAddHandles editor={editor} /></div>}
      {!reading && readOnlyReason === null && <div className="print:hidden"><TableRowResizeHandle editor={editor} /></div>}
      {!reading && (
        <div className="print:hidden">
          <NoteStatusBar
            editor={editor}
            status={status}
            hasAttention={unreadableDraftWarning}
            storageInDrive={storedInDrive}
            lastEditedAt={page?.updatedAt?.toMillis?.() ?? null}
          />
        </div>
      )}
      {!reading && readOnlyReason === null && <div className="print:hidden"><SelectionToolbar editor={editor} /></div>}
      <div className="print:hidden">
        <TouchLinkBar editor={editor} editable={!reading && readOnlyReason === null} />
      </div>

      <LargePageDialog
        open={askOpen}
        onOpenChange={(open) => {
          setAskOpen(open);
          if (!open) askDismissedRef.current = true;
        }}
        onDrive={chooseDrive}
        onKeep={chooseKeep}
        onLocalOnly={chooseLocalOnly}
        onConnect={connectDrive}
        storedBytes={askInfo?.storedBytes ?? 0}
        chars={askInfo?.chars ?? 0}
        fitsInline={askInfo?.fits ?? true}
        driveReady={driveReady}
        remember={remember}
        onRememberChange={setRemember}
      />

      <NoteAppearanceDialog open={appearanceOpen} onOpenChange={setAppearanceOpen} />
      <NoteExportSheet
        open={exportSheetOpen}
        onOpenChange={setExportSheetOpen}
        pageId={pageId}
        getTitle={() => title}
        getTags={() => tags}
        getContentJson={() => editor.getJSON()}
        disabled={loadState.kind !== "ready"}
      />
      <NoteShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        uid={uid}
        pageId={pageId}
        title={title}
        onBeforePublish={async () => {
          await controllerRef.current?.flush();
          return !controllerRef.current?.hasUnsaved();
        }}
      />

      <Dialog open={Boolean(conflictModal)} onOpenChange={(open) => { if (!open && !restoring) setConflictModal(null); }}>
        <DialogContent className={conflictModal?.sideBySide ? "max-w-3xl" : "max-w-md"}>
          <DialogHeader>
            <DialogTitle>This note was edited on another device</DialogTitle>
            <DialogDescription>
              Nothing was overwritten. Keep your edits as a separate copy, switch to the newer cloud version, or compare both side by side.
            </DialogDescription>
          </DialogHeader>
          {conflictModal?.sideBySide && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border p-3">
                <p className="mb-1 text-xs font-semibold text-foreground">Your version (this device)</p>
                <p className="max-h-56 overflow-y-auto whitespace-pre-wrap text-xs text-muted-foreground">
                  {plainTextOf(editor.getJSON()) || "(empty)"}
                </p>
              </div>
              <div className="rounded-md border border-border p-3">
                <p className="mb-1 text-xs font-semibold text-foreground">Server version (rev {conflictModal.serverRev})</p>
                <p className="max-h-56 overflow-y-auto whitespace-pre-wrap text-xs text-muted-foreground">
                  {plainTextOf(conflictModal.serverContent) || "(empty)"}
                </p>
              </div>
            </div>
          )}
          <DialogFooter className="flex-wrap gap-2">
            {!conflictModal?.sideBySide && (
              <Button
                type="button"
                variant="outline"
                disabled={restoring}
                onClick={() => setConflictModal((prev) => (prev ? { ...prev, sideBySide: true } : prev))}
              >
                Open both side by side
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={restoring}
              onClick={async () => {
                await loadNewerVersion();
                setConflictModal(null);
              }}
            >
              Use theirs
            </Button>
            <Button
              type="button"
              disabled={restoring}
              onClick={async () => {
                await saveMineAsCopy();
                setConflictModal(null);
              }}
            >
              Keep mine as a copy
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TemplatesDialog
        uid={uid}
        open={insertTemplateOpen}
        onOpenChange={setInsertTemplateOpen}
        mode="apply-to-page"
        pageIsEmpty={isNoteDocEmpty(editor.state.doc)}
        onApplyTemplate={handleApplyTemplate}
      />

      <Dialog open={templateOpen} onOpenChange={setTemplateOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Save as template</DialogTitle>
            <DialogDescription>
              Creates an encrypted template from this page&apos;s current text. Using it always creates a new page.
            </DialogDescription>
          </DialogHeader>
          <input
            value={templateName}
            onChange={(event) => setTemplateName(event.target.value)}
            placeholder="Template name"
            aria-label="Template name"
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateOpen(false)} disabled={templateSaving}>
              Cancel
            </Button>
            <Button onClick={() => void saveAsTemplate()} disabled={templateSaving || !templateName.trim()}>
              {templateSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface PageEditorProps {
  uid: string;
  pageId: string;
}

function breadcrumbOf(
  page: NotePageMeta | undefined,
  pages: NotePageMeta[],
  meta: ReadonlyMap<string, { title: string; failed?: boolean }>
): string {
  if (!page?.parentId) return "";
  const parts: string[] = [];
  const byId = new Map(pages.map((item) => [item.id, item]));
  let current: string | null = page.parentId;
  for (let guard = 0; current && guard < 8; guard += 1) {
    const info = meta.get(current);
    if (info) parts.unshift(info.failed ? "Encrypted page" : info.title);
    current = byId.get(current)?.parentId ?? null;
  }
  return parts.join(" / ");
}
