"use client";

import * as React from "react";
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  GripVertical,
  Loader2,
  Minus,
  MoreHorizontal,
  Plus,
  Trash2,
  Type,
  WandSparkles,
  WrapText,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-provider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AppTooltip } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { LANGUAGE_LABELS, NOTE_LANGUAGES } from "@/lib/notes/codeLanguages";
import {
  buildApplyFormattedCodeTr,
  buildDeleteCodeBlockTr,
  buildRestoreOriginalCodeTr,
  buildTurnCodeBlockIntoTextTr,
} from "@/lib/notes/codeBlockCommands";
import {
  MAX_CODE_HEIGHT,
  MAX_CODE_WIDTH,
  MIN_CODE_HEIGHT,
  MIN_CODE_WIDTH,
  clampCodeHeight,
  clampCodeWidth,
  parseCodeBlockDimension,
} from "@/lib/notes/codeBlockLayout";
import {
  buildMoveCodeBlockStepTr,
  buildMoveCodeBlockToPosTr,
  canMoveCodeBlock,
  findValidCodeBlockDropPos,
  isNoOpCodeBlockDrop,
} from "@/lib/notes/codeBlockMove";
import {
  formatCodeBlockText,
  getFormatSupport,
  hashCodeText,
  isFormattedCodeEdited,
} from "@/lib/notes/codeFormatter";
import {
  CODE_ZOOM_STEPS,
  DEFAULT_CODE_FONT_SIZE,
  DEFAULT_TAB_WIDTH,
  MIN_CODE_FIT_SIZE,
  countLongestLineChars,
  doesCodeSizeFit,
  fitSize,
  nextSize,
  previousSize,
  zoomPercent,
} from "@/lib/notes/codeBlockZoom";
import { cn } from "@/lib/utils";

const AUTO_SCROLL_EDGE_PX = 56;
const AUTO_SCROLL_MAX_STEP_PX = 16;

function findScrollContainer(editorDom: HTMLElement): HTMLElement {
  let cur: HTMLElement | null = editorDom.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = getComputedStyle(cur);
    if (/(auto|scroll)/.test(style.overflowY)) return cur;
    cur = cur.parentElement;
  }
  return editorDom.parentElement ?? document.documentElement;
}

function measureCodeMetrics(pre: HTMLPreElement): {
  charWidthPerPx: number;
  availableWidth: number;
  tabWidth: number;
} | null {
  const codeEl = pre.querySelector("code") ?? pre;
  const style = getComputedStyle(codeEl);
  const fontPx = Number.parseFloat(style.fontSize) || DEFAULT_CODE_FONT_SIZE;
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
  const paddingRight = Number.parseFloat(style.paddingRight) || 0;
  const availableWidth = Math.max(0, pre.clientWidth - paddingLeft - paddingRight);
  const parsedTab = Number.parseInt(style.tabSize, 10);
  const tabWidth = Number.isFinite(parsedTab) && parsedTab > 0 ? parsedTab : DEFAULT_TAB_WIDTH;

  const sample = "MMMMMMMMMM0123456789abcdefghijABCDEFGHIJ";
  let sampleWidth = 0;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.font = `${style.fontStyle} ${style.fontWeight} ${fontPx}px ${style.fontFamily}`;
    sampleWidth = ctx.measureText(sample).width;
  }

  if (sampleWidth <= 0) {
    const probe = document.createElement("span");
    probe.textContent = sample;
    probe.style.position = "fixed";
    probe.style.visibility = "hidden";
    probe.style.whiteSpace = "pre";
    probe.style.fontFamily = style.fontFamily;
    probe.style.fontSize = `${fontPx}px`;
    probe.style.fontWeight = style.fontWeight;
    probe.style.fontStyle = style.fontStyle;
    document.body.appendChild(probe);
    sampleWidth = probe.getBoundingClientRect().width;
    probe.remove();
  }

  if (sampleWidth <= 0) return null;
  return {
    charWidthPerPx: sampleWidth / sample.length / fontPx,
    availableWidth,
    tabWidth,
  };
}

class CodeDropGuide {
  private el: HTMLDivElement | null = null;

  show(top: number, left: number, width: number) {
    if (typeof document === "undefined") return;
    if (!this.el) {
      const el = document.createElement("div");
      el.className = "sl-codeblock-drop-line";
      el.setAttribute("aria-hidden", "true");
      document.body.appendChild(el);
      this.el = el;
    }
    this.el.style.top = `${Math.round(top)}px`;
    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.width = `${Math.round(width)}px`;
  }

  hide() {
    this.el?.remove();
    this.el = null;
  }
}

/**
 * Code block node view: drag handle, language picker, Original/Formatted switch,
 * copy button, actions menu (Move up/down, Turn into text, Delete), and
 * pointer-based height/corner resize handles.
 */
export function CodeBlockView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const confirm = useConfirm();
  const isPhone = useMediaQuery("(max-width: 767.98px)");
  const language = typeof node.attrs.language === "string" ? node.attrs.language : "";
  const originalCode = typeof node.attrs.originalCode === "string" ? node.attrs.originalCode : null;
  const formattedHash = typeof node.attrs.formattedHash === "string" ? node.attrs.formattedHash : null;
  const storedWidth = parseCodeBlockDimension(node.attrs.width, MIN_CODE_WIDTH, MAX_CODE_WIDTH);
  const storedHeight = parseCodeBlockDimension(node.attrs.height, MIN_CODE_HEIGHT, MAX_CODE_HEIGHT);
  const storedWrap = Boolean(node.attrs.wrap);
  const isFormattedView = originalCode !== null;

  const [copied, setCopied] = React.useState(false);
  const [formatting, setFormatting] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [viewWrapOverride, setViewWrapOverride] = React.useState<boolean | null>(null);
  const [codeFontSize, setCodeFontSize] = React.useState<number>(DEFAULT_CODE_FONT_SIZE);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [containerBands, setContainerBands] = React.useState({ narrowWrap: false, narrowZoom: false });
  const [moveAvailability, setMoveAvailability] = React.useState({ up: true, down: true });
  const errorKey = `${language}:${node.textContent}`;
  const [formatErrorState, setFormatErrorState] = React.useState<{
    key: string;
    message: string;
  } | null>(null);
  const formatError = formatErrorState?.key === errorKey ? formatErrorState.message : null;

  const wrapperRef = React.useRef<HTMLDivElement | null>(null);
  const preRef = React.useRef<HTMLPreElement | null>(null);
  const actedRef = React.useRef(false);
  const cleanupInteractionRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    return () => {
      cleanupInteractionRef.current?.();
      cleanupInteractionRef.current = null;
    };
  }, []);

  React.useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const syncBands = (width: number) => {
      const narrowWrap = width < 340;
      const narrowZoom = width < 480;
      setContainerBands((prev) =>
        prev.narrowWrap === narrowWrap && prev.narrowZoom === narrowZoom
          ? prev
          : { narrowWrap, narrowZoom },
      );
    };
    syncBands(wrapper.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      syncBands(entry.contentRect.width);
    });
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, []);

  const formatSupport = getFormatSupport(language);
  const editable = editor.isEditable;
  const wrap = viewWrapOverride ?? storedWrap;

  const toggleWrap = () => {
    const next = !wrap;
    if (editable) {
      setViewWrapOverride(null);
      if (next !== storedWrap) {
        updateAttributes({ wrap: next });
      }
    } else {
      setViewWrapOverride(next);
    }
  };

  const fitToWidth = () => {
    const pre = preRef.current;
    if (!pre) return;
    const metrics = measureCodeMetrics(pre);
    if (!metrics) return;
    const longestLineChars = countLongestLineChars(node.textContent, metrics.tabWidth);
    const next = fitSize({
      longestLineChars,
      charWidthPerPx: metrics.charWidthPerPx,
      availableWidth: metrics.availableWidth,
    });
    setCodeFontSize(next);
    setViewWrapOverride(false);
    if (
      !doesCodeSizeFit({
        longestLineChars,
        charWidthPerPx: metrics.charWidthPerPx,
        availableWidth: metrics.availableWidth,
        fontSize: MIN_CODE_FIT_SIZE,
      })
    ) {
      toast("Some lines are still wider than the screen. Turn on wrap to read them.");
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(node.textContent);
      setCopied(true);
      toast.success("Code copied");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy the code");
    }
  };

  const handleLanguageChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextLanguage = event.target.value || null;
    updateAttributes({ language: nextLanguage, languageLocked: true });
  };

  const switchToFormatted = async () => {
    if (!editable || isFormattedView || !formatSupport.supported || formatting) return;
    const pos = getPos();
    if (typeof pos !== "number") return;
    const sourceText = node.textContent;
    setFormatErrorState(null);
    setFormatting(true);

    try {
      const formatted = await formatCodeBlockText(sourceText, language);
      if (editor.isDestroyed) return;
      const latestPos = getPos();
      if (typeof latestPos !== "number") return;
      const latestNode = editor.state.doc.nodeAt(latestPos);
      if (!latestNode || latestNode.type.name !== "codeBlock") return;
      if (latestNode.textContent !== sourceText) {
        const msg = "Code changed while loading formatter; try again";
        setFormatErrorState({ key: `${language}:${latestNode.textContent}`, message: msg });
        toast.error(msg);
        return;
      }

      const nextHash = hashCodeText(formatted);
      const tr = buildApplyFormattedCodeTr(
        editor.state,
        latestPos,
        formatted,
        sourceText,
        nextHash,
      );
      if (!tr) return;
      editor.view.dispatch(tr);
      editor.view.focus();
    } catch (error) {
      const detail = error instanceof Error && error.message ? error.message.split("\n")[0] : "";
      const shortMsg = detail
        ? `Couldn't format: ${detail.slice(0, 72)}`
        : "Couldn't format this code";
      setFormatErrorState({ key: errorKey, message: shortMsg });
      toast.error(shortMsg);
    } finally {
      setFormatting(false);
    }
  };

  const switchToTypeScriptAndFormat = async () => {
    if (!editable || isFormattedView || formatting) return;
    setFormatErrorState(null);
    updateAttributes({ language: "typescript", languageLocked: true });
    setFormatting(true);
    try {
      const sourceText = node.textContent;
      const formatted = await formatCodeBlockText(sourceText, "typescript");
      if (editor.isDestroyed) return;
      const latestPos = getPos();
      if (typeof latestPos !== "number") return;
      const latestNode = editor.state.doc.nodeAt(latestPos);
      if (!latestNode || latestNode.type.name !== "codeBlock" || latestNode.textContent !== sourceText) {
        return;
      }
      const nextHash = hashCodeText(formatted);
      const tr = buildApplyFormattedCodeTr(
        editor.state,
        latestPos,
        formatted,
        sourceText,
        nextHash,
      );
      if (!tr) return;
      editor.view.dispatch(tr);
      editor.view.focus();
    } catch (error) {
      const detail = error instanceof Error && error.message ? error.message.split("\n")[0] : "";
      const shortMsg = detail
        ? `Couldn't format: ${detail.slice(0, 72)}`
        : "Couldn't format this code";
      setFormatErrorState({ key: `typescript:${node.textContent}`, message: shortMsg });
      toast.error(shortMsg);
    } finally {
      setFormatting(false);
    }
  };

  const switchToOriginal = async () => {
    if (!editable || !isFormattedView) return;
    const pos = getPos();
    if (typeof pos !== "number") return;

    if (isFormattedCodeEdited(node.textContent, formattedHash)) {
      const ok = await confirm({
        title: "Restore original code?",
        description:
          "You edited the formatted code. Switching back to Original will replace those edits with the original text.",
        confirmLabel: "Restore original",
        tone: "warning",
      });
      if (!ok || editor.isDestroyed) return;
    }

    const latestPos = getPos();
    if (typeof latestPos !== "number") return;
    const tr = buildRestoreOriginalCodeTr(editor.state, latestPos);
    if (!tr) return;
    setFormatErrorState(null);
    editor.view.dispatch(tr);
    editor.view.focus();
  };

  const syncMenuState = (nextOpen: boolean) => {
    setMenuOpen(nextOpen);
    if (!nextOpen) return;
    const wrapper = wrapperRef.current;
    if (wrapper) {
      const width = wrapper.getBoundingClientRect().width;
      setContainerBands({ narrowWrap: width < 340, narrowZoom: width < 480 });
    }
    if (!editable) return;
    const pos = getPos();
    if (typeof pos !== "number") {
      setMoveAvailability({ up: false, down: false });
      return;
    }
    setMoveAvailability({
      up: canMoveCodeBlock(editor.state, pos, "up"),
      down: canMoveCodeBlock(editor.state, pos, "down"),
    });
  };

  const moveStep = (direction: "up" | "down") => {
    const pos = getPos();
    if (typeof pos !== "number") return;
    const tr = buildMoveCodeBlockStepTr(editor.state, pos, direction);
    if (!tr) return;
    actedRef.current = true;
    editor.view.dispatch(tr);
    editor.view.focus();
  };

  const turnIntoText = () => {
    const pos = getPos();
    if (typeof pos !== "number") return;
    const tr = buildTurnCodeBlockIntoTextTr(editor.state, pos);
    if (!tr) return;
    actedRef.current = true;
    editor.view.dispatch(tr);
    editor.view.focus();
  };

  const deleteBlock = () => {
    const pos = getPos();
    if (typeof pos !== "number") return;
    const tr = buildDeleteCodeBlockTr(editor.state, pos);
    if (!tr) return;
    actedRef.current = true;
    editor.view.dispatch(tr);
    editor.view.focus();
    toast("Code block deleted", {
      action: {
        label: "Undo",
        onClick: () => editor.chain().focus().undo().run(),
      },
    });
  };

  const startResize = (
    event: React.PointerEvent<HTMLElement>,
    mode: "height" | "corner",
  ) => {
    if (!editable) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const wrapper = wrapperRef.current;
    const pre = preRef.current;
    if (!wrapper || !pre) return;

    cleanupInteractionRef.current?.();
    window.getSelection()?.removeAllRanges();
    document.documentElement.classList.add("note-code-resizing");

    const handleEl = event.currentTarget;
    try {
      handleEl.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }

    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = wrapper.getBoundingClientRect().width;
    const startHeight = pre.getBoundingClientRect().height;
    const containerWidth =
      wrapper.parentElement?.clientWidth ?? editor.view.dom.clientWidth ?? MAX_CODE_WIDTH;

    let latestWidth = clampCodeWidth(startWidth, containerWidth);
    let latestHeight = clampCodeHeight(startHeight);
    let moved = false;

    const cleanup = () => {
      handleEl.removeEventListener("pointermove", onMove);
      handleEl.removeEventListener("pointerup", onUp);
      handleEl.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKeyDown);
      document.documentElement.classList.remove("note-code-resizing");
      try {
        if (handleEl.hasPointerCapture(event.pointerId)) {
          handleEl.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore release errors.
      }
      cleanupInteractionRef.current = null;
    };

    const restorePreview = () => {
      wrapper.style.width = storedWidth && !isPhone ? `${storedWidth}px` : "";
      pre.style.height = storedHeight ? `${storedHeight}px` : "";
    };

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== event.pointerId) return;
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      moved = true;

      latestHeight = clampCodeHeight(startHeight + dy);
      pre.style.height = `${latestHeight}px`;

      if (mode === "corner" && !isPhone) {
        latestWidth = clampCodeWidth(startWidth + dx, containerWidth);
        wrapper.style.width = `${latestWidth}px`;
      }
    };

    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== event.pointerId) return;
      cleanup();
      if (!moved) {
        restorePreview();
        return;
      }
      if (mode === "corner" && !isPhone) {
        updateAttributes({ width: latestWidth, height: latestHeight });
      } else {
        updateAttributes({ height: latestHeight });
      }
    };

    const onCancel = () => {
      cleanup();
      restorePreview();
    };

    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") {
        keyEvent.preventDefault();
        onCancel();
      }
    };

    handleEl.addEventListener("pointermove", onMove);
    handleEl.addEventListener("pointerup", onUp);
    handleEl.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKeyDown);
    cleanupInteractionRef.current = onCancel;
  };

  const startDragMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!editable) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const sourcePos = getPos();
    if (typeof sourcePos !== "number") return;

    event.preventDefault();
    event.stopPropagation();

    cleanupInteractionRef.current?.();
    window.getSelection()?.removeAllRanges();
    document.documentElement.classList.add("note-dragging");
    setDragging(true);

    const gripEl = event.currentTarget;
    try {
      gripEl.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }

    const scrollEl = findScrollContainer(editor.view.dom);
    const guide = new CodeDropGuide();
    let pointerX = event.clientX;
    let pointerY = event.clientY;
    let targetInsertPos: number | null = null;
    let rafId: number | null = null;
    let active = true;

    const resolveDropTarget = (x: number, y: number) => {
      if (editor.isDestroyed) return;
      const editorDom = editor.view.dom;
      const editorRect = editorDom.getBoundingClientRect();
      const probeX = Math.min(Math.max(x, editorRect.left + 8), editorRect.right - 8);

      let rawPos: number | null = null;
      if (y < editorRect.top) {
        rawPos = 0;
      } else if (y > editorRect.bottom) {
        rawPos = editor.state.doc.content.size;
      } else {
        const coords = editor.view.posAtCoords({ left: probeX, top: y });
        rawPos = coords?.pos ?? null;
      }

      if (rawPos === null) {
        targetInsertPos = null;
        guide.hide();
        return;
      }

      const validPos = findValidCodeBlockDropPos(editor.state.doc, sourcePos, rawPos);
      if (validPos === null || isNoOpCodeBlockDrop(editor.state.doc, sourcePos, validPos)) {
        targetInsertPos = null;
        guide.hide();
        return;
      }

      targetInsertPos = validPos;
      try {
        const $ins = editor.state.doc.resolve(validPos);
        const parent = $ins.parent;
        const idx = $ins.index();
        const afterDom = idx < parent.childCount ? editor.view.nodeDOM(validPos) : null;
        const beforePos = idx > 0 ? validPos - parent.child(idx - 1).nodeSize : null;
        const beforeDom = beforePos !== null ? editor.view.nodeDOM(beforePos) : null;

        const afterRect = afterDom instanceof Element ? afterDom.getBoundingClientRect() : null;
        const beforeRect = beforeDom instanceof Element ? beforeDom.getBoundingClientRect() : null;
        const lineY =
          beforeRect && afterRect
            ? (beforeRect.bottom + afterRect.top) / 2
            : afterRect
              ? afterRect.top - 2
              : beforeRect
                ? beforeRect.bottom + 2
                : editorRect.top;
        const refRect = afterRect ?? beforeRect ?? editorRect;
        guide.show(lineY, refRect.left, Math.max(40, refRect.width));
      } catch {
        guide.hide();
      }
    };

    const tickAutoScroll = () => {
      rafId = null;
      if (!active) return;

      const scrollRect = scrollEl.getBoundingClientRect();
      const toolbarEl = document.querySelector<HTMLElement>("[data-note-toolbar]");
      const toolbarBottom = toolbarEl ? toolbarEl.getBoundingClientRect().bottom : -Infinity;
      const statusEl = document.querySelector<HTMLElement>("[data-note-status-bar]");
      const statusTop = statusEl ? statusEl.getBoundingClientRect().top : Infinity;

      const vv = window.visualViewport;
      const vvTop = vv?.offsetTop ?? 0;
      const vvBottom = vvTop + (vv?.height ?? window.innerHeight);

      const topEdge = Math.max(scrollRect.top, toolbarBottom, vvTop);
      const bottomEdge = Math.min(scrollRect.bottom, statusTop, vvBottom);

      let delta = 0;
      if (pointerY < topEdge + AUTO_SCROLL_EDGE_PX && scrollEl.scrollTop > 0) {
        const ratio = Math.min(1, Math.max(0.15, (topEdge + AUTO_SCROLL_EDGE_PX - pointerY) / AUTO_SCROLL_EDGE_PX));
        delta = -Math.round(ratio * AUTO_SCROLL_MAX_STEP_PX);
      } else if (
        pointerY > bottomEdge - AUTO_SCROLL_EDGE_PX &&
        scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight
      ) {
        const ratio = Math.min(1, Math.max(0.15, (pointerY - (bottomEdge - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX));
        delta = Math.round(ratio * AUTO_SCROLL_MAX_STEP_PX);
      }

      if (delta !== 0) {
        scrollEl.scrollTop += delta;
        resolveDropTarget(pointerX, pointerY);
      }

      rafId = window.requestAnimationFrame(tickAutoScroll);
    };

    const cleanup = () => {
      active = false;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      guide.hide();
      gripEl.removeEventListener("pointermove", onMove);
      gripEl.removeEventListener("pointerup", onUp);
      gripEl.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKeyDown);
      document.documentElement.classList.remove("note-dragging");
      setDragging(false);
      try {
        if (gripEl.hasPointerCapture(event.pointerId)) {
          gripEl.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore release errors.
      }
      cleanupInteractionRef.current = null;
    };

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== event.pointerId) return;
      pointerX = moveEvent.clientX;
      pointerY = moveEvent.clientY;
      resolveDropTarget(pointerX, pointerY);
    };

    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== event.pointerId) return;
      const dropPos = targetInsertPos;
      cleanup();
      if (dropPos !== null && !editor.isDestroyed) {
        const tr = buildMoveCodeBlockToPosTr(editor.state, sourcePos, dropPos);
        if (tr) {
          editor.view.dispatch(tr);
          editor.view.focus();
        }
      }
    };

    const onCancel = () => {
      cleanup();
    };

    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") {
        keyEvent.preventDefault();
        cleanup();
      }
    };

    gripEl.addEventListener("pointermove", onMove);
    gripEl.addEventListener("pointerup", onUp);
    gripEl.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKeyDown);
    cleanupInteractionRef.current = cleanup;
    resolveDropTarget(pointerX, pointerY);
    rafId = window.requestAnimationFrame(tickAutoScroll);
  };

  const formatUnsupported = editable && !formatSupport.supported && !isFormattedView;
  const formatTooltip = formatUnsupported
    ? formatSupport.reason
    : isFormattedView
      ? "Show original"
      : "Format code";
  const showMenu = editable || containerBands.narrowZoom || containerBands.narrowWrap;
  const minZoom = CODE_ZOOM_STEPS[0];
  const maxZoom = CODE_ZOOM_STEPS[CODE_ZOOM_STEPS.length - 1];
  const percent = zoomPercent(codeFontSize);

  return (
    <NodeViewWrapper
      ref={wrapperRef}
      data-wrap={wrap ? "true" : undefined}
      className={cn("sl-codeblock", dragging && "is-dragging")}
      style={{
        maxWidth: "100%",
        width: storedWidth && !isPhone ? `${storedWidth}px` : undefined,
        ...(codeFontSize !== DEFAULT_CODE_FONT_SIZE
          ? { "--sl-code-size": `${codeFontSize}px` }
          : {}),
      } as React.CSSProperties}
    >
      <div className="sl-codeblock-bar" contentEditable={false}>
        <div className="flex min-w-0 flex-1 items-center gap-0.5">
          {editable && (
            <AppTooltip label="Drag to move code block">
              <button
                type="button"
                className="sl-codeblock-drag"
                onPointerDown={startDragMove}
                onMouseDown={(event) => event.preventDefault()}
                aria-label="Drag to move code block"
              >
                <GripVertical className="h-4 w-4" aria-hidden />
              </button>
            </AppTooltip>
          )}
          <div className="sl-codeblock-lang">
            <select
              value={language}
              disabled={!editable}
              onChange={handleLanguageChange}
              aria-label="Code language"
            >
              <option value="">Plain text</option>
              {NOTE_LANGUAGES.map((item) => (
                <option key={item} value={item}>
                  {LANGUAGE_LABELS[item] ?? item}
                </option>
              ))}
            </select>
            <ChevronDown className="sl-codeblock-lang-chevron" aria-hidden />
          </div>
        </div>

        <div className="sl-codeblock-zoom-group" role="group" aria-label="Code text size">
          <AppTooltip label="Decrease text size">
            <button
              type="button"
              className="sl-codeblock-btn"
              disabled={codeFontSize <= minZoom}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setCodeFontSize((prev) => previousSize(prev))}
              aria-label="Decrease text size"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden />
            </button>
          </AppTooltip>
          <AppTooltip label="Reset text size">
            <button
              type="button"
              className="sl-codeblock-btn min-w-[2.75rem] tabular-nums"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setCodeFontSize(DEFAULT_CODE_FONT_SIZE)}
              aria-label={`Reset text size (${percent}%)`}
            >
              {percent}%
            </button>
          </AppTooltip>
          <AppTooltip label="Increase text size">
            <button
              type="button"
              className="sl-codeblock-btn"
              disabled={codeFontSize >= maxZoom}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setCodeFontSize((prev) => nextSize(prev))}
              aria-label="Increase text size"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
            </button>
          </AppTooltip>
          <AppTooltip label="Fit to width">
            <button
              type="button"
              className="sl-codeblock-btn px-2"
              onMouseDown={(event) => event.preventDefault()}
              onClick={fitToWidth}
              aria-label="Fit code to width"
            >
              Fit
            </button>
          </AppTooltip>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {editable && (
            <AppTooltip label={formatTooltip}>
              <button
                type="button"
                className="sl-codeblock-btn"
                aria-label="Format code"
                aria-pressed={isFormattedView}
                aria-disabled={formatUnsupported || formatting ? "true" : undefined}
                disabled={formatting}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (formatUnsupported || formatting) return;
                  if (isFormattedView) void switchToOriginal();
                  else void switchToFormatted();
                }}
              >
                {formatting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <WandSparkles className="h-4 w-4" aria-hidden />
                )}
              </button>
            </AppTooltip>
          )}
          <AppTooltip label={wrap ? "Disable line wrap" : "Wrap long lines"}>
            <button
              type="button"
              className="sl-codeblock-btn sl-codeblock-wrap-btn"
              aria-pressed={wrap}
              onMouseDown={(event) => event.preventDefault()}
              onClick={toggleWrap}
              aria-label={wrap ? "Disable line wrap" : "Wrap long lines"}
            >
              <WrapText className="h-4 w-4" aria-hidden />
            </button>
          </AppTooltip>
          <AppTooltip label={copied ? "Copied" : "Copy code"}>
            <button
              type="button"
              className="sl-codeblock-btn"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void copy()}
              aria-label="Copy code"
            >
              {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            </button>
          </AppTooltip>
          {showMenu && (
            <DropdownMenu open={menuOpen} onOpenChange={syncMenuState}>
              <AppTooltip label="Code block actions" disabled={menuOpen}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="sl-codeblock-btn"
                    onMouseDown={(event) => event.preventDefault()}
                    aria-label="Code block actions"
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden />
                  </button>
                </DropdownMenuTrigger>
              </AppTooltip>
              <DropdownMenuContent
                align="end"
                className="w-56"
                onCloseAutoFocus={(event) => {
                  if (actedRef.current) {
                    actedRef.current = false;
                    event.preventDefault();
                    editor.view.focus();
                  }
                }}
              >
                {containerBands.narrowZoom && (
                  <>
                    <div className="flex items-center justify-between gap-2 px-2 py-1">
                      <span className="text-(length:--control-text) text-muted-foreground">Text size</span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={codeFontSize <= minZoom}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => setCodeFontSize((prev) => previousSize(prev))}
                          aria-label="Decrease text size"
                          className="inline-flex h-10 min-w-9 cursor-pointer items-center justify-center rounded-md text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <Minus className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => setCodeFontSize(DEFAULT_CODE_FONT_SIZE)}
                          aria-label={`Reset text size (${percent}%)`}
                          className="inline-flex h-10 min-w-11 cursor-pointer items-center justify-center rounded-md px-1 text-xs font-medium tabular-nums text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {percent}%
                        </button>
                        <button
                          type="button"
                          disabled={codeFontSize >= maxZoom}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => setCodeFontSize((prev) => nextSize(prev))}
                          aria-label="Increase text size"
                          className="inline-flex h-10 min-w-9 cursor-pointer items-center justify-center rounded-md text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                    </div>
                    <DropdownMenuItem onSelect={fitToWidth} className="min-h-10">
                      <span className="flex-1">Fit to width</span>
                    </DropdownMenuItem>
                  </>
                )}
                {containerBands.narrowWrap && (
                  <DropdownMenuItem onSelect={toggleWrap} className="min-h-10">
                    <WrapText className="h-4 w-4" aria-hidden />
                    <span className="flex-1">Wrap long lines</span>
                    {wrap && <Check className="h-3.5 w-3.5" aria-hidden />}
                  </DropdownMenuItem>
                )}
                {formatUnsupported && (
                  <DropdownMenuItem disabled className="min-h-10 text-xs">
                    <WandSparkles className="h-4 w-4" aria-hidden />
                    <span className="flex-1">{formatSupport.reason}</span>
                  </DropdownMenuItem>
                )}
                {editable && (containerBands.narrowZoom || containerBands.narrowWrap || formatUnsupported) && (
                  <DropdownMenuSeparator />
                )}
                {editable && (
                  <>
                    <DropdownMenuItem
                      disabled={!moveAvailability.up}
                      onSelect={() => moveStep("up")}
                      className="min-h-10"
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden /> Move up
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!moveAvailability.down}
                      onSelect={() => moveStep("down")}
                      className="min-h-10"
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden /> Move down
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={turnIntoText} className="min-h-10">
                      <Type className="h-4 w-4" aria-hidden /> Turn into text
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={deleteBlock}
                      className="min-h-10 text-destructive focus:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden /> Delete code block
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {formatError && (
        <div role="alert" contentEditable={false} className="sl-codeblock-error">
          <span className="min-w-0 flex-1">{formatError}</span>
          {editable &&
            language === "javascript" &&
            !isFormattedView &&
            formatError.includes("TypeScript") && (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void switchToTypeScriptAndFormat()}
                className="shrink-0 cursor-pointer rounded border border-destructive/40 bg-background px-2 py-0.5 text-xs font-medium text-foreground hover:bg-secondary"
              >
                Use TypeScript
              </button>
            )}
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setFormatErrorState(null)}
            aria-label="Dismiss format error"
            className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded text-destructive/80 hover:bg-destructive/15 hover:text-destructive"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}
      <pre
        ref={preRef}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        onWheel={(event) => {
          const pre = preRef.current;
          if (!pre || wrap) return;
          if (event.shiftKey && event.deltaX === 0 && event.deltaY !== 0 && pre.scrollWidth > pre.clientWidth + 1) {
            pre.scrollLeft += event.deltaY;
            event.preventDefault();
          }
        }}
        style={{
          height: storedHeight ? `${storedHeight}px` : undefined,
        }}
      >
        <NodeViewContent<"code">
          as="code"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          style={{ whiteSpace: wrap ? "pre-wrap" : "pre" }}
        />
      </pre>
      {editable && (
        <>
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize code block height (double-click to reset)"
            title="Drag to resize height · Double-click to reset"
            contentEditable={false}
            onPointerDown={(event) => startResize(event, "height")}
            onDoubleClick={() => updateAttributes({ height: null })}
            className="sl-codeblock-resize-h"
          >
            <span className="sl-codeblock-resize-pill" aria-hidden />
          </div>
          {!isPhone && (
            <div
              role="separator"
              aria-label="Resize code block width and height (double-click to reset)"
              title="Drag to resize width and height · Double-click to reset"
              contentEditable={false}
              onPointerDown={(event) => startResize(event, "corner")}
              onDoubleClick={() => updateAttributes({ width: null, height: null })}
              className="sl-codeblock-resize-corner"
            />
          )}
        </>
      )}
    </NodeViewWrapper>
  );
}
