"use client";

import * as React from "react";
import { Editor } from "@tiptap/react";
import { cn } from "@/lib/utils";
import { askForUrl } from "@/lib/notes/urlPrompt";
import {
  clampFloatingPosition,
  getPinnedToolbarPosition,
  isVisibleChromeElement,
  setPinnedToolbarPosition,
  TOOLBAR_DOCK_CHANGED_EVENT,
  TOOLBAR_POSITION_OPTIONS,
  type NoteToolbarPosition,
  type Point,
  type ViewportBox,
} from "@/lib/notes/toolbarPosition";
import { useNoteToolbarLayout } from "@/hooks/useNoteToolbarLayout";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AppTooltip } from "@/components/ui/tooltip";
import { ColorPicker } from "./ColorPicker";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Code,
  GripHorizontal,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  Link as LinkIcon,
  Move,
  Palette,
  PanelBottom,
  PanelTop,
  Pin,
  PinOff,
  RotateCcw,
  Sparkles,
  Strikethrough,
  Underline,
  X,
} from "lucide-react";

const MARGIN = 8;
const KEYBOARD_MOVE_STEP = 16;

const POSITION_ICONS: Record<NoteToolbarPosition, React.ComponentType<{ className?: string }>> = {
  auto: Sparkles,
  floating: Move,
  bottom: PanelBottom,
  top: PanelTop,
};

function visiblePhoneNoteBarHeight(viewportTop: number, viewportHeight: number): number {
  if (typeof document === "undefined") return 0;
  const navEl = document.querySelector<HTMLElement>('[data-chrome-bar="note-nav"]');
  if (!isVisibleChromeElement(navEl)) return 0;
  const rect = navEl.getBoundingClientRect();
  const viewportBottom = viewportTop + viewportHeight;
  if (rect.top >= viewportBottom) return 0;
  return Math.max(0, Math.round(viewportBottom - rect.top));
}

export function SelectionToolbar({ editor }: { editor: Editor | null }) {
  const { preference, resolved, coarsePointer, setPreference } = useNoteToolbarLayout();
  const docked = resolved !== "floating";
  const compact = docked && coarsePointer;

  const [visible, setVisible] = React.useState(false);
  const [anchor, setAnchor] = React.useState<Point>({ x: 0, y: 0 });
  const [dragPos, setDragPos] = React.useState<Point | null>(null);
  const [pinnedPos, setPinnedPos] = React.useState<Point | null>(() => getPinnedToolbarPosition());
  const [viewport, setViewport] = React.useState<ViewportBox>({ left: 0, top: 0, width: 0, height: 0 });
  const [barSize, setBarSize] = React.useState({ width: 0, height: 0 });
  const [navVersion, setNavVersion] = React.useState(0);
  const [announcement, setAnnouncement] = React.useState("");
  const [moveOpen, setMoveOpen] = React.useState(false);

  const barRef = React.useRef<HTMLDivElement>(null);
  const posRef = React.useRef<Point | null>(null);
  const dragRef = React.useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const announce = React.useCallback((message: string) => {
    setAnnouncement(message);
  }, []);

  React.useEffect(() => {
    if (!announcement) return;
    const timer = window.setTimeout(() => setAnnouncement(""), 1_200);
    return () => window.clearTimeout(timer);
  }, [announcement]);

  // Keep the bar inside the visible viewport, including when the phone keyboard changes it.
  React.useEffect(() => {
    if (!visible) return;
    const sync = () => {
      const vv = window.visualViewport;
      setViewport({
        left: vv?.offsetLeft ?? 0,
        top: vv?.offsetTop ?? 0,
        width: vv?.width ?? window.innerWidth,
        height: vv?.height ?? window.innerHeight,
      });
    };
    sync();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", sync);
    vv?.addEventListener("scroll", sync);
    const onBarChange = () => {
      sync();
      setNavVersion((n) => n + 1);
    };
    const navEl = document.querySelector<HTMLElement>('[data-chrome-bar="note-nav"]');
    const navObserver =
      navEl && typeof MutationObserver !== "undefined"
        ? new MutationObserver(onBarChange)
        : null;
    if (navEl && navObserver) {
      navObserver.observe(navEl, {
        attributes: true,
        attributeFilter: ["inert", "data-chrome-inert", "data-chrome-hidden", "aria-hidden"],
      });
    }
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    window.addEventListener("animationend", onBarChange);
    window.addEventListener("transitionend", onBarChange);
    return () => {
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
      window.removeEventListener("animationend", onBarChange);
      window.removeEventListener("transitionend", onBarChange);
      navObserver?.disconnect();
    };
  }, [visible]);

  React.useLayoutEffect(() => {
    const el = barRef.current;
    if (!visible || !el) return;
    const measure = () => setBarSize({ width: el.offsetWidth, height: el.offsetHeight });
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [visible, resolved, compact]);

  // Publish the dock height so other floating editor controls stay above a bottom-docked bar.
  React.useEffect(() => {
    if (!visible || resolved !== "bottom") return;
    const height = Math.max(barSize.height, barRef.current?.offsetHeight ?? 0);
    const vvTop = viewport.width > 0 ? viewport.top : (window.visualViewport?.offsetTop ?? 0);
    const vvHeight = viewport.height > 0 ? viewport.height : (window.visualViewport?.height ?? window.innerHeight);
    const bottomInset = visiblePhoneNoteBarHeight(vvTop, vvHeight);
    document.documentElement.style.setProperty("--note-dock-height", `${height + bottomInset}px`);
    window.dispatchEvent(new Event(TOOLBAR_DOCK_CHANGED_EVENT));
    return () => {
      document.documentElement.style.removeProperty("--note-dock-height");
      window.dispatchEvent(new Event(TOOLBAR_DOCK_CHANGED_EVENT));
    };
  }, [visible, resolved, barSize.height, viewport.top, viewport.height, viewport.width, navVersion]);

  const currentViewport = React.useCallback((): ViewportBox => {
    if (viewport.width > 0 && viewport.height > 0) return viewport;
    return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  }, [viewport]);

  // Position after render. Docked bars follow visualViewport (keyboard / safe area);
  // floating bars follow the selection (staying clear of the sticky editor toolbar)
  // unless dragged or pinned on this device.
  React.useLayoutEffect(() => {
    const el = barRef.current;
    if (!visible || !el) return;
    if (docked) {
      const vvTop = viewport.width > 0 ? viewport.top : 0;
      const vvHeight = viewport.height > 0 ? viewport.height : window.innerHeight;
      const bottomInset = resolved === "bottom" ? visiblePhoneNoteBarHeight(vvTop, vvHeight) : 0;
      el.style.top =
        resolved === "top"
          ? `${Math.max(0, vvTop)}px`
          : `${Math.max(vvTop, vvTop + vvHeight - (barSize.height || el.offsetHeight) - bottomInset)}px`;
      el.style.left = `${Math.max(0, viewport.left)}px`;
      el.style.width = `${viewport.width || window.innerWidth}px`;
      return;
    }
    const bar = el.getBoundingClientRect();
    const view = currentViewport();
    let desired: Point;
    if (dragPos) {
      desired = dragPos;
    } else if (pinnedPos) {
      desired = pinnedPos;
    } else {
      const stickyBottom =
        document.querySelector("[data-note-toolbar]")?.getBoundingClientRect().bottom ?? 0;
      const above = anchor.y - bar.height - MARGIN;
      const minAboveTop = Math.max(view.top + MARGIN, stickyBottom + 4);
      const top = above >= minAboveTop ? above : anchor.y + 28;
      desired = { x: anchor.x, y: top };
    }
    const clamped = clampFloatingPosition(
      desired,
      { width: bar.width, height: bar.height },
      view,
      MARGIN,
    );
    el.style.left = `${clamped.x}px`;
    el.style.top = `${clamped.y}px`;
    el.style.width = "";
    posRef.current = clamped;
  }, [visible, docked, resolved, anchor.x, anchor.y, dragPos, pinnedPos, viewport, barSize, compact, currentViewport, navVersion]);

  React.useEffect(() => {
    if (!editor) return;

    const update = () => {
      const { state } = editor;
      const { selection } = state;
      if (selection.empty) {
        setVisible(false);
        setMoveOpen(false);
        return;
      }
      const $from = state.doc.resolve(selection.from);
      const name = $from.parent.type.name;
      if (name !== "paragraph" && name !== "heading" && name !== "tableCell" && name !== "tableHeader") {
        setVisible(false);
        setMoveOpen(false);
        return;
      }
      try {
        const coords = editor.view.coordsAtPos(selection.from);
        setAnchor({ x: coords.left, y: coords.top });
        setDragPos(null);
        setVisible(true);
      } catch {
        setVisible(false);
      }
    };

    const hide = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && barRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-selection-toolbar-popover]")) return;
      if (!editor.view.hasFocus()) {
        setVisible(false);
        setMoveOpen(false);
      }
    };

    editor.on("selectionUpdate", update);
    document.addEventListener("pointerdown", hide);
    return () => {
      editor.off("selectionUpdate", update);
      document.removeEventListener("pointerdown", hide);
    };
  }, [editor]);

  if (!visible || !editor) return null;

  const addLink = () => {
    void askForUrl("link").then((url) => {
      if (url) editor.chain().focus().setLink({ href: url }).run();
    });
    setVisible(false);
  };

  const removeLink = () => {
    editor.chain().focus().unsetLink().run();
    setVisible(false);
  };

  const moveTo = (desired: Point) => {
    const bar = barRef.current;
    if (!bar) return null;
    const clamped = clampFloatingPosition(
      desired,
      { width: bar.offsetWidth, height: bar.offsetHeight },
      currentViewport(),
      MARGIN,
    );
    posRef.current = clamped;
    setDragPos(clamped);
    return clamped;
  };

  const onGripPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const bar = barRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
  };

  const onGripPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    moveTo({
      x: event.clientX - drag.offsetX,
      y: event.clientY - drag.offsetY,
    });
  };

  const onGripPointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors.
    }
    if (posRef.current) {
      if (pinnedPos) {
        setPinnedPos(posRef.current);
        setPinnedToolbarPosition(posRef.current);
      }
      announce("Selection toolbar moved");
    }
  };

  const onGripKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Home") {
      event.preventDefault();
      resetPinned();
      return;
    }
    const delta: Record<string, Point> = {
      ArrowLeft: { x: -KEYBOARD_MOVE_STEP, y: 0 },
      ArrowRight: { x: KEYBOARD_MOVE_STEP, y: 0 },
      ArrowUp: { x: 0, y: -KEYBOARD_MOVE_STEP },
      ArrowDown: { x: 0, y: KEYBOARD_MOVE_STEP },
    };
    const step = delta[event.key];
    if (!step) return;
    event.preventDefault();
    const bar = barRef.current;
    const base = posRef.current ?? (bar ? { x: bar.getBoundingClientRect().left, y: bar.getBoundingClientRect().top } : null);
    if (!base) return;
    const moved = moveTo({ x: base.x + step.x, y: base.y + step.y });
    if (moved && pinnedPos) {
      setPinnedPos(moved);
      setPinnedToolbarPosition(moved);
    }
    const dirLabel =
      event.key === "ArrowLeft"
        ? "left"
        : event.key === "ArrowRight"
          ? "right"
          : event.key === "ArrowUp"
            ? "up"
            : "down";
    announce(`Selection toolbar moved ${dirLabel}`);
  };

  const togglePinned = () => {
    if (pinnedPos) {
      setPinnedPos(null);
      setPinnedToolbarPosition(null);
      setDragPos(null);
      announce("Selection toolbar unpinned");
      return;
    }
    const bar = barRef.current;
    const current = posRef.current ?? (bar ? { x: bar.getBoundingClientRect().left, y: bar.getBoundingClientRect().top } : null);
    if (current) {
      setPinnedPos(current);
      setPinnedToolbarPosition(current);
      setDragPos(current);
      announce("Selection toolbar position pinned");
    }
  };

  const resetPinned = () => {
    setPinnedPos(null);
    setPinnedToolbarPosition(null);
    setDragPos(null);
    announce("Selection toolbar position reset");
  };

  const selectPlacement = (next: NoteToolbarPosition) => {
    setPreference(next);
    setMoveOpen(false);
    if (next === "bottom") announce("Selection toolbar docked at bottom");
    else if (next === "top") announce("Selection toolbar docked at top");
    else if (next === "floating") announce("Selection toolbar set to floating");
    else announce("Selection toolbar set to automatic");
  };

  const linkButton = editor.isActive("link") ? (
    <ToolButton label="Remove link" onClick={removeLink}>
      <X className="h-3.5 w-3.5" />
    </ToolButton>
  ) : (
    <ToolButton label="Add link" onClick={addLink}>
      <LinkIcon className="h-3.5 w-3.5" />
    </ToolButton>
  );

  return (
    <div
      ref={barRef}
      className={cn(
        "note-selection-toolbar fixed z-50 flex items-center gap-0.5 border border-border bg-popover p-1 shadow-lg",
        docked
          ? "note-toolbar-scroll flex-nowrap overflow-x-auto"
          : "w-max max-w-[calc(100vw-16px)] flex-wrap rounded-md",
        docked && "rounded-none",
        docked && resolved === "bottom" && "note-selection-dock-bottom border-x-0 border-b-0",
        docked && resolved === "top" && "note-selection-dock-top border-x-0 border-t-0",
      )}
      onMouseDown={(event) => event.preventDefault()}
      role="toolbar"
      aria-label="Text formatting"
      data-toolbar-placement={resolved}
    >
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      {!docked && (
        <>
          <button
            type="button"
            aria-label="Move toolbar. Drag or use arrow keys to move, Home to reset."
            title="Drag to move · Arrow keys to nudge · Double-click to reset"
            onPointerDown={onGripPointerDown}
            onPointerMove={onGripPointerMove}
            onPointerUp={onGripPointerUp}
            onPointerCancel={onGripPointerUp}
            onLostPointerCapture={() => {
              dragRef.current = null;
            }}
            onKeyDown={onGripKeyDown}
            onDoubleClick={resetPinned}
            onMouseDown={(event) => event.preventDefault()}
            className="note-selection-drag-handle flex h-7 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <GripHorizontal className="h-3.5 w-3.5" aria-hidden />
          </button>
          <AppTooltip label={pinnedPos ? "Unpin toolbar position" : "Pin toolbar position"}>
            <button
              type="button"
              aria-label={pinnedPos ? "Unpin toolbar position" : "Pin toolbar position"}
              aria-pressed={Boolean(pinnedPos)}
              onPointerDown={(event) => event.preventDefault()}
              onMouseDown={(event) => event.preventDefault()}
              onClick={togglePinned}
              className={cn(
                "flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-secondary",
                pinnedPos && "bg-primary text-primary-foreground hover:bg-primary/90",
              )}
            >
              {pinnedPos ? <PinOff className="h-3.5 w-3.5" aria-hidden /> : <Pin className="h-3.5 w-3.5" aria-hidden />}
            </button>
          </AppTooltip>
        </>
      )}

      <Popover open={moveOpen} onOpenChange={setMoveOpen}>
        <AppTooltip label="Move or dock toolbar">
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Move or dock toolbar"
              aria-expanded={moveOpen}
              onPointerDown={(event) => event.preventDefault()}
              onMouseDown={(event) => event.preventDefault()}
              className="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <Move className="h-3.5 w-3.5" aria-hidden />
              {docked && <span className="hidden sm:inline">Move</span>}
            </button>
          </PopoverTrigger>
        </AppTooltip>
        <PopoverContent
          align="start"
          side={resolved === "bottom" ? "top" : "bottom"}
          className="w-64 p-1.5"
          data-selection-toolbar-popover
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Toolbar position
          </p>
          <div className="space-y-0.5">
            {TOOLBAR_POSITION_OPTIONS.map((option) => {
              const Icon = POSITION_ICONS[option.value];
              const active = preference === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onPointerDown={(event) => event.preventDefault()}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => selectPlacement(option.value)}
                  className={cn(
                    "flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                    active ? "bg-primary/20 text-primary" : "hover:bg-secondary",
                  )}
                >
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{option.label}</span>
                    <span className="block text-[11px] text-muted-foreground">{option.hint}</span>
                  </span>
                  {active && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />}
                </button>
              );
            })}
          </div>
          {!docked && (dragPos || pinnedPos) && (
            <button
              type="button"
              onPointerDown={(event) => event.preventDefault()}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                resetPinned();
                setMoveOpen(false);
              }}
              className="mt-1 flex w-full cursor-pointer items-center gap-2 border-t border-border px-2 pt-2 pb-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Reset floating position
            </button>
          )}
        </PopoverContent>
      </Popover>

      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" role="separator" aria-orientation="vertical" />

      {!compact && (
        <>
          <ToolButton label="Heading 1" active={editor.isActive("heading", { level: 1 })} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>
            <Heading1 className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton label="Heading 2" active={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
            <Heading2 className="h-3.5 w-3.5" />
          </ToolButton>
          <span className="mx-0.5 h-5 w-px shrink-0 bg-border" role="separator" aria-orientation="vertical" />
        </>
      )}

      <ToolButton label="Bold" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Bold className="h-3.5 w-3.5" />
      </ToolButton>
      <ToolButton label="Italic" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Italic className="h-3.5 w-3.5" />
      </ToolButton>

      {compact ? (
        <>
          <ToolButton label="Underline" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}>
            <Underline className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton label="Highlight" active={editor.isActive("highlight")} onClick={() => editor.chain().focus().toggleHighlight().run()}>
            <Highlighter className="h-3.5 w-3.5" />
          </ToolButton>
          <SelectionColor
            icon={<Palette className="h-3.5 w-3.5" />}
            label="Text colour"
            kind="text"
            value={String(editor.getAttributes("textStyle").color ?? "")}
            onPick={(value) => editor.chain().focus().setColor(value).run()}
            onClear={() => editor.chain().focus().unsetColor().run()}
          />
          {linkButton}
        </>
      ) : (
        <>
          <ToolButton label="Underline" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}>
            <Underline className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton label="Strikethrough" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}>
            <Strikethrough className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton label="Inline code" active={editor.isActive("code")} onClick={() => editor.chain().focus().toggleCode().run()}>
            <Code className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton label="Highlight" active={editor.isActive("highlight")} onClick={() => editor.chain().focus().toggleHighlight().run()}>
            <Highlighter className="h-3.5 w-3.5" />
          </ToolButton>
          <span className="mx-0.5 h-5 w-px shrink-0 bg-border" role="separator" aria-orientation="vertical" />
          <SelectionColor
            icon={<Palette className="h-3.5 w-3.5" />}
            label="Text colour"
            kind="text"
            value={String(editor.getAttributes("textStyle").color ?? "")}
            onPick={(value) => editor.chain().focus().setColor(value).run()}
            onClear={() => editor.chain().focus().unsetColor().run()}
          />
          <SelectionColor
            icon={<Highlighter className="h-3.5 w-3.5" />}
            label="Highlight colour"
            kind="highlight"
            value={String(editor.getAttributes("highlight").color ?? "")}
            onPick={(value) => editor.chain().focus().setHighlight({ color: value }).run()}
            onClear={() => editor.chain().focus().unsetHighlight().run()}
          />
          <span className="mx-0.5 h-5 w-px shrink-0 bg-border" role="separator" aria-orientation="vertical" />
          <ToolButton label="Align left" active={editor.isActive({ textAlign: "left" })} onClick={() => editor.chain().focus().setTextAlign("left").run()}>
            <AlignLeft className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton label="Align centre" active={editor.isActive({ textAlign: "center" })} onClick={() => editor.chain().focus().setTextAlign("center").run()}>
            <AlignCenter className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton label="Align right" active={editor.isActive({ textAlign: "right" })} onClick={() => editor.chain().focus().setTextAlign("right").run()}>
            <AlignRight className="h-3.5 w-3.5" />
          </ToolButton>
          <span className="mx-0.5 h-5 w-px shrink-0 bg-border" role="separator" aria-orientation="vertical" />
          {linkButton}
        </>
      )}
    </div>
  );
}

function SelectionColor({
  icon,
  label,
  kind,
  value,
  onPick,
  onClear,
}: {
  icon: React.ReactNode;
  label: string;
  kind: "text" | "highlight";
  value: string;
  onPick: (value: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <AppTooltip label={label}>
        <PopoverTrigger asChild>
          <button
            type="button"
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            aria-label={label}
            className="shrink-0 cursor-pointer rounded p-1.5 transition-colors hover:bg-secondary"
          >
            {icon}
          </button>
        </PopoverTrigger>
      </AppTooltip>
      <PopoverContent
        align="start"
        className="w-auto p-2"
        data-selection-toolbar-popover
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <ColorPicker
          kind={kind}
          value={value || null}
          onPick={(next) => {
            onPick(next);
            setOpen(false);
          }}
          onClear={() => {
            onClear();
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function ToolButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <AppTooltip label={label}>
      <button
        type="button"
        onPointerDown={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          "shrink-0 cursor-pointer rounded p-1.5 transition-colors hover:bg-secondary",
          active && "bg-primary text-primary-foreground",
        )}
      >
        {children}
      </button>
    </AppTooltip>
  );
}
