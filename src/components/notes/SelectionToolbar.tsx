"use client";

import * as React from "react";
import { Editor } from "@tiptap/react";
import { cn } from "@/lib/utils";
import { askForUrl } from "@/lib/notes/urlPrompt";
import {
  clampFloatingPosition,
  getPinnedToolbarPosition,
  setPinnedToolbarPosition,
  TOOLBAR_DOCK_CHANGED_EVENT,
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
  Code,
  GripHorizontal,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  Link as LinkIcon,
  Palette,
  Pin,
  PinOff,
  Strikethrough,
  Underline,
  X,
} from "lucide-react";

const MARGIN = 8;

export function SelectionToolbar({ editor }: { editor: Editor | null }) {
  const { resolved, coarsePointer } = useNoteToolbarLayout();
  const docked = resolved !== "floating";
  const compact = docked && coarsePointer;

  const [visible, setVisible] = React.useState(false);
  const [anchor, setAnchor] = React.useState<Point>({ x: 0, y: 0 });
  const [dragPos, setDragPos] = React.useState<Point | null>(null);
  const [pinnedPos, setPinnedPos] = React.useState<Point | null>(null);
  const [viewport, setViewport] = React.useState<ViewportBox>({ left: 0, top: 0, width: 0, height: 0 });
  const [barSize, setBarSize] = React.useState({ width: 0, height: 0 });
  const barRef = React.useRef<HTMLDivElement>(null);
  const posRef = React.useRef<Point | null>(null);
  const dragRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origin: Point;
  } | null>(null);

  React.useEffect(() => {
    setPinnedPos(getPinnedToolbarPosition());
  }, []);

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
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    return () => {
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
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

  // Publish the dock height so other floating editor controls can stay above it.
  React.useEffect(() => {
    if (!visible || !docked) return;
    const height = Math.max(barSize.height, barRef.current?.offsetHeight ?? 0);
    document.documentElement.style.setProperty("--note-dock-height", `${height}px`);
    window.dispatchEvent(new Event(TOOLBAR_DOCK_CHANGED_EVENT));
    return () => {
      document.documentElement.style.removeProperty("--note-dock-height");
      window.dispatchEvent(new Event(TOOLBAR_DOCK_CHANGED_EVENT));
    };
  }, [visible, docked, barSize.height]);

  // Position after render. Docked bars follow visualViewport (keyboard / safe area),
  // floating bars follow the selection unless dragged or pinned on this device.
  React.useLayoutEffect(() => {
    const el = barRef.current;
    if (!visible || !el) return;
    if (docked) {
      el.style.top =
        resolved === "top"
          ? `${Math.max(0, viewport.top)}px`
          : `${Math.max(viewport.top, viewport.top + viewport.height - (barSize.height || el.offsetHeight))}px`;
      el.style.left = `${Math.max(0, viewport.left)}px`;
      el.style.width = `${viewport.width || window.innerWidth}px`;
      return;
    }
    const bar = el.getBoundingClientRect();
    const view: ViewportBox =
      viewport.width > 0 && viewport.height > 0
        ? viewport
        : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    let desired: Point;
    if (dragPos) {
      desired = dragPos;
    } else if (pinnedPos) {
      desired = pinnedPos;
    } else {
      const stickyTop =
        document.querySelector("[data-note-toolbar]")?.getBoundingClientRect().top ?? 0;
      const above = anchor.y - bar.height - MARGIN;
      const top = above >= Math.max(MARGIN, stickyTop + 4) ? above : anchor.y + 28;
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
  }, [visible, docked, resolved, anchor.x, anchor.y, dragPos, pinnedPos, viewport, barSize, compact]);

  React.useEffect(() => {
    if (!editor) return;

    const update = () => {
      const { state } = editor;
      const { selection } = state;
      if (selection.empty) {
        setVisible(false);
        return;
      }
      const $from = state.doc.resolve(selection.from);
      const name = $from.parent.type.name;
      if (name !== "paragraph" && name !== "heading" && name !== "tableCell" && name !== "tableHeader") {
        setVisible(false);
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

    const hide = () => {
      if (!editor.view.hasFocus()) setVisible(false);
    };

    editor.on("selectionUpdate", update);
    document.addEventListener("mousedown", hide);
    return () => {
      editor.off("selectionUpdate", update);
      document.removeEventListener("mousedown", hide);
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

  const onGripPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const bar = barRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const origin = posRef.current ?? { x: rect.left, y: rect.top };
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
  };

  const onGripPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    const bar = barRef.current;
    if (!drag || !bar || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const view: ViewportBox =
      viewport.width > 0 && viewport.height > 0
        ? viewport
        : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    const next = clampFloatingPosition(
      {
        x: drag.origin.x + (event.clientX - drag.startX),
        y: drag.origin.y + (event.clientY - drag.startY),
      },
      { width: bar.offsetWidth, height: bar.offsetHeight },
      view,
      MARGIN,
    );
    posRef.current = next;
    setDragPos(next);
  };

  const onGripPointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release errors.
    }
    if (pinnedPos && posRef.current) {
      setPinnedPos(posRef.current);
      setPinnedToolbarPosition(posRef.current);
    }
  };

  const togglePinned = () => {
    if (pinnedPos) {
      setPinnedPos(null);
      setPinnedToolbarPosition(null);
      setDragPos(null);
      return;
    }
    const bar = barRef.current;
    const current = posRef.current ?? (bar ? { x: bar.getBoundingClientRect().left, y: bar.getBoundingClientRect().top } : null);
    if (current) {
      setPinnedPos(current);
      setPinnedToolbarPosition(current);
      setDragPos(current);
    }
  };

  const resetPinned = () => {
    setPinnedPos(null);
    setPinnedToolbarPosition(null);
    setDragPos(null);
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
      {!docked && (
        <>
          <button
            type="button"
            aria-label="Move toolbar"
            title="Drag to move · Double-click to reset"
            onPointerDown={onGripPointerDown}
            onPointerMove={onGripPointerMove}
            onPointerUp={onGripPointerUp}
            onPointerCancel={onGripPointerUp}
            onDoubleClick={resetPinned}
            onMouseDown={(event) => event.preventDefault()}
            className="flex h-7 w-5 shrink-0 touch-none cursor-grab items-center justify-center rounded text-muted-foreground hover:bg-secondary active:cursor-grabbing"
          >
            <GripHorizontal className="h-3.5 w-3.5" />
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
              {pinnedPos ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            </button>
          </AppTooltip>
          <span className="mx-0.5 h-5 w-px bg-border" />
        </>
      )}

      {!compact && (
        <>
          <ToolButton label="Heading 1" active={editor.isActive("heading", { level: 1 })} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>
            <Heading1 className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton label="Heading 2" active={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
            <Heading2 className="h-3.5 w-3.5" />
          </ToolButton>
          <span className="mx-0.5 h-5 w-px bg-border" />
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
          <span className="mx-0.5 h-5 w-px bg-border" />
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
          <span className="mx-0.5 h-5 w-px bg-border" />
          <ToolButton label="Align left" active={editor.isActive({ textAlign: "left" })} onClick={() => editor.chain().focus().setTextAlign("left").run()}>
            <AlignLeft className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton label="Align centre" active={editor.isActive({ textAlign: "center" })} onClick={() => editor.chain().focus().setTextAlign("center").run()}>
            <AlignCenter className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton label="Align right" active={editor.isActive({ textAlign: "right" })} onClick={() => editor.chain().focus().setTextAlign("right").run()}>
            <AlignRight className="h-3.5 w-3.5" />
          </ToolButton>
          <span className="mx-0.5 h-5 w-px bg-border" />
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
      <PopoverContent align="start" className="w-auto p-2">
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
          "shrink-0 rounded p-1.5 transition-colors cursor-pointer hover:bg-secondary",
          active && "bg-primary text-primary-foreground"
        )}
      >
        {children}
      </button>
    </AppTooltip>
  );
}
