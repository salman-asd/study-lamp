"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  CheckSquare,
  ChevronDown,
  Code,
  Eraser,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  MoreHorizontal,
  Paintbrush,
  Palette,
  Quote,
  Redo2,
  Search,
  SquareCode,
  Strikethrough,
  Table as TableIcon,
  Type,
  Underline,
  Undo2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AppTooltip } from "@/components/ui/tooltip";
import { toast } from "sonner";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { clearAllFormatting, clearBlockFormatting, clearTextFormatting } from "@/lib/notes/clearFormatting";
import { getPainterStorage } from "@/lib/notes/formatPainter";
import { askForUrl } from "@/lib/notes/urlPrompt";
import { insertToggle } from "@/lib/notes/editorCommands";
import { ALIGNMENT_LABELS, activeAlignment, activeBlockLabel, type Alignment } from "@/lib/notes/editorLabel";
import { cn } from "@/lib/utils";
import { ColorPicker, type ColorKind } from "./ColorPicker";

/** Re-render the toolbar whenever the document or selection changes. */
function useEditorRender(editor: Editor) {
  const [, force] = React.useReducer((value: number) => value + 1, 0);
  React.useEffect(() => {
    const update = () => force();
    editor.on("transaction", update);
    return () => {
      editor.off("transaction", update);
    };
  }, [editor]);
}

/**
 * Keeps the edge fades of the scrolling tool strip in sync (no React state, so no extra renders)
 * and lets a mouse wheel scroll the strip sideways when it overflows.
 */
function useToolbarScroll(ref: React.RefObject<HTMLDivElement | null>) {
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      el.dataset.fadeStart = String(el.scrollLeft > 1);
      el.dataset.fadeEnd = String(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    };
    let rafId: number | null = null;
    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        update();
      });
    };
    const onWheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      event.preventDefault();
      el.scrollLeft += event.deltaY;
    };
    update();
    el.addEventListener("scroll", scheduleUpdate, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleUpdate);
    if (observer) {
      observer.observe(el);
      Array.from(el.children).forEach((child) => observer.observe(child));
    }
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      el.removeEventListener("scroll", scheduleUpdate);
      el.removeEventListener("wheel", onWheel);
      observer?.disconnect();
    };
  }, [ref]);
}

/**
 * Tracks when the sticky toolbar is docked at the top of its scroll container so
 * browsers without CSS scroll-state container queries still get the stuck style.
 */
function useToolbarStuck(ref: React.RefObject<HTMLDivElement | null>) {
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (typeof CSS !== "undefined" && CSS.supports?.("container-type", "scroll-state")) {
      return;
    }

    let root: HTMLElement | null = el.parentElement;
    while (root && root !== document.body && root !== document.documentElement) {
      const style = getComputedStyle(root);
      if (/(auto|scroll)/.test(style.overflowY)) break;
      root = root.parentElement;
    }
    const observerRoot = root && root !== document.body && root !== document.documentElement ? root : null;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        el.dataset.stuck = String(entry.intersectionRatio < 1);
      },
      {
        root: observerRoot,
        threshold: [1],
        rootMargin: "-1px 0px 0px 0px",
      },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
}

const ALIGN_ICONS = {
  left: AlignLeft,
  center: AlignCenter,
  right: AlignRight,
  justify: AlignJustify,
} as const;

export interface EditorToolbarProps {
  editor: Editor;
  findOpen?: boolean;
  onToggleFind?: () => void;
  switchState?: "open" | "closing";
  children?: React.ReactNode;
}

/** Formatting tools only. Save, reading mode, appearance and counts live in the page header. */
export function EditorToolbar({ editor, findOpen = false, onToggleFind, switchState, children }: EditorToolbarProps) {
  useEditorRender(editor);
  const blockLabel = activeBlockLabel(editor);
  const alignment = activeAlignment(editor);
  const AlignIcon = ALIGN_ICONS[alignment];
  const toolbarRef = React.useRef<HTMLDivElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  useToolbarScroll(scrollRef);
  useToolbarStuck(toolbarRef);

  return (
    <div
      ref={toolbarRef}
      data-state={switchState}
      className={cn(
        "note-toolbar sticky top-[var(--app-header-offset)] z-20 w-full print:hidden",
        switchState ? "sl-switch-bar" : "page-enter-fade",
      )}
      data-note-toolbar
    >
      <div className="note-toolbar-surface flex w-full items-center">
      {/* Tools: one line that scrolls sideways when the screen is narrow. */}
      <div
        ref={scrollRef}
        className="note-toolbar-scroll flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto px-2 py-1.5"
      >
        {/* Block type */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={triggerClass} aria-label={`Text style: ${blockLabel}`}>
              <Type className="h-4 w-4" />
              <span className="hidden min-w-[5.5rem] text-left sm:inline">{blockLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-60" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            <DropdownMenuItem onSelect={() => editor.chain().focus().setParagraph().run()}>
              <Type className="h-4 w-4" /> Normal text
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>
              <Heading1 className="h-4 w-4" /> Heading 1
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
              <Heading2 className="h-4 w-4" /> Heading 2
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
              <Heading3 className="h-4 w-4" /> Heading 3
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().toggleHeading({ level: 4 }).run()}>
              <Heading4 className="h-4 w-4" /> Heading 4
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => editor.chain().focus().toggleBlockquote().run()}>
              <Quote className="h-4 w-4" /> Quote
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().toggleCodeBlock().run()}>
              <SquareCode className="h-4 w-4" /> Code block
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Divider />

        <ToolButton label="Bold (Ctrl/Cmd+B)" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
          <Bold className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Italic (Ctrl/Cmd+I)" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
          <Italic className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Underline (Ctrl/Cmd+U)" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}>
          <Underline className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Strikethrough" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}>
          <Strikethrough className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Inline code" active={editor.isActive("code")} onClick={() => editor.chain().focus().toggleCode().run()}>
          <Code className="h-4 w-4" />
        </ToolButton>

        <Divider />

        {/* Text colour */}
        <ColorPopover
          kind="text"
          label="Text colour"
          icon={<Palette className="h-4 w-4" />}
          activeValue={String(editor.getAttributes("textStyle").color ?? "")}
          onPick={(value) => editor.chain().focus().setColor(value).run()}
          onClear={() => editor.chain().focus().unsetColor().run()}
        />

        {/* Highlight */}
        <ColorPopover
          kind="highlight"
          label="Highlight colour"
          icon={<Highlighter className="h-4 w-4" />}
          activeValue={String(editor.getAttributes("highlight").color ?? "")}
          onPick={(value) => editor.chain().focus().setHighlight({ color: value }).run()}
          onClear={() => editor.chain().focus().unsetHighlight().run()}
        />

        {/* Alignment */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={triggerClass} aria-label={`Alignment: ${ALIGNMENT_LABELS[alignment]}`}>
              <AlignIcon className="h-4 w-4" />
              <ChevronDown className="h-3.5 w-3.5 opacity-60" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-44">
            {(["left", "center", "right", "justify"] as Alignment[]).map((value) => {
              const Icon = ALIGN_ICONS[value];
              return (
                <DropdownMenuItem key={value} onSelect={() => editor.chain().focus().setTextAlign(value).run()}>
                  <Icon className="h-4 w-4" /> {ALIGNMENT_LABELS[value]}
                  {alignment === value && <Check className="ml-auto h-3.5 w-3.5" />}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        <Divider />

        <ToolButton label="Bullet list (Ctrl/Cmd+Shift+8)" active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>
          <List className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Numbered list (Ctrl/Cmd+Shift+7)" active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
          <ListOrdered className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="To-do list (Ctrl/Cmd+Shift+9)" active={editor.isActive("taskList")} onClick={() => editor.chain().focus().toggleTaskList().run()}>
          <CheckSquare className="h-4 w-4" />
        </ToolButton>

        <Divider />

        {/* Insert */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={triggerClass} aria-label="Insert block">
              <Minus className="h-4 w-4 rotate-90" />
              <span className="hidden sm:inline">Insert</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-60" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem
              disabled={editor.isActive("table")}
              onSelect={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
            >
              <TableIcon className="h-4 w-4" /> Table
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().toggleTaskList().run()}>
              <CheckSquare className="h-4 w-4" /> To-do list
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => insertToggle(editor)}>
              <MoreHorizontal className="h-4 w-4" /> Toggle
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Callout</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => editor.chain().focus().setCallout({ tone: "info", emoji: "💡" }).run()}>
              <span aria-hidden>💡</span> Info
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().setCallout({ tone: "note", emoji: "📌" }).run()}>
              <span aria-hidden>📌</span> Note
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().setCallout({ tone: "warning", emoji: "⚠️" }).run()}>
              <span aria-hidden>⚠️</span> Warning
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().setCallout({ tone: "success", emoji: "✅" }).run()}>
              <span aria-hidden>✅</span> Success
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().setCallout({ tone: "danger", emoji: "🚫" }).run()}>
              <span aria-hidden>🚫</span> Danger
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => editor.chain().focus().setHorizontalRule().run()}>
              <Minus className="h-4 w-4" /> Divider
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().toggleCodeBlock().run()}>
              <SquareCode className="h-4 w-4" /> Code block
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => editor.chain().focus().toggleBlockquote().run()}>
              <Quote className="h-4 w-4" /> Quote
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                void askForUrl("image").then((url) => {
                  if (url) editor.chain().focus().setImage({ src: url }).run();
                });
              }}
            >
              <ImageIcon className="h-4 w-4" /> Image (URL)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <ToolButton
          label="Add link"
          active={editor.isActive("link")}
          onClick={() =>
            void askForUrl("link").then((url) => {
              if (url) editor.chain().focus().setLink({ href: url }).run();
            })
          }
        >
          <LinkIcon className="h-4 w-4" />
        </ToolButton>

        <Divider />

        <ToolButton label="Undo (Ctrl/Cmd+Z)" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>
          <Undo2 className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Redo (Ctrl/Cmd+Shift+Z)" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>
          <Redo2 className="h-4 w-4" />
        </ToolButton>
        <ClearFormattingControl editor={editor} />
        <FormatPainterControl editor={editor} disabled={!editor.isEditable} />
        {onToggleFind && (
          <>
            <Divider />
            <ToolButton
              label="Find and replace (Ctrl/Cmd+F)"
              active={findOpen}
              onClick={onToggleFind}
            >
              <Search className="h-4 w-4" />
            </ToolButton>
          </>
        )}
      </div>
      </div>
      {children}
    </div>
  );
}

const triggerClass =
  "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground";

function ColorPopover({
  kind,
  label,
  icon,
  activeValue,
  onPick,
  onClear,
}: {
  kind: ColorKind;
  label: string;
  icon: React.ReactNode;
  activeValue: string;
  onPick: (value: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <AppTooltip label={label}>
        <PopoverTrigger asChild>
          <button type="button" className={triggerClass} aria-label={label}>
            {icon}
            <ChevronDown className="h-3.5 w-3.5 opacity-60" />
          </button>
        </PopoverTrigger>
      </AppTooltip>
      <PopoverContent align="start" className="w-auto p-2">
        <ColorPicker
          kind={kind}
          value={activeValue || null}
          onPick={(value) => {
            onPick(value);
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

function runClear(editor: Editor, build: (state: EditorState) => Transaction | null) {
  const tr = build(editor.state);
  if (!tr) return;
  editor.view.dispatch(tr);
  editor.view.focus();
  toast("Formatting cleared", {
    action: { label: "Undo", onClick: () => editor.chain().focus().undo().run() },
  });
}

function ClearFormattingControl({ editor }: { editor: Editor }) {
  return (
    <div className="inline-flex shrink-0 items-center">
      <ToolButton
        label="Clear text formatting (Ctrl/Cmd+Shift+0)"
        onClick={() => runClear(editor, (state) => clearTextFormatting(state, { keepLinks: true }))}
      >
        <Eraser className="h-4 w-4" />
      </ToolButton>
      <DropdownMenu>
        <AppTooltip label="Clear formatting options">
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              className="note-tool-mini inline-flex shrink-0 cursor-pointer items-center rounded-md px-0.5 py-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              aria-label="Clear formatting options"
            >
              <ChevronDown className="h-3.5 w-3.5 opacity-60" />
            </button>
          </DropdownMenuTrigger>
        </AppTooltip>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuItem onSelect={() => runClear(editor, (state) => clearTextFormatting(state, { keepLinks: true }))}>
            Clear text formatting
            <span className="ml-auto text-xs text-muted-foreground">Ctrl+Shift+0</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => runClear(editor, clearBlockFormatting)}>
            Clear block formatting
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => runClear(editor, clearAllFormatting)}>
            Clear everything (incl. links)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function FormatPainterControl({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const painter = getPainterStorage(editor);

  return (
    <div className="inline-flex shrink-0 items-center">
      <ToolButton
        label={
          painter.armed
            ? painter.sticky
              ? "Format painter active (sticky) — click or press Esc to cancel"
              : "Format painter active — select text to apply, or Esc to cancel"
            : "Format painter (click for once, double-click to keep painting)"
        }
        active={painter.armed}
        disabled={disabled}
        onClick={() => {
          if (painter.armed) editor.chain().focus().cancelPainter().run();
          else editor.chain().focus().armPainter({ sticky: false }).run();
        }}
        onDoubleClick={() => {
          editor.chain().focus().armPainter({ sticky: true }).run();
        }}
      >
        <Paintbrush className="h-4 w-4" />
      </ToolButton>
      <DropdownMenu>
        <AppTooltip label="Format painter options">
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              className="note-tool-mini inline-flex shrink-0 cursor-pointer items-center rounded-md px-0.5 py-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Format painter options"
            >
              <ChevronDown className="h-3.5 w-3.5 opacity-60" />
            </button>
          </DropdownMenuTrigger>
        </AppTooltip>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuItem
            onSelect={() => editor.chain().focus().setPainterIncludeBlock(!painter.includeBlock).run()}
          >
            <span className="flex h-4 w-4 items-center justify-center">
              {painter.includeBlock && <Check className="h-3.5 w-3.5" />}
            </span>
            Also copy paragraph style (heading &amp; alignment)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => editor.chain().focus().copyStyle().run()}>
            Copy style
            <span className="ml-auto text-xs text-muted-foreground">Ctrl+Alt+C</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!painter.snapshot}
            onSelect={() => editor.chain().focus().pastePainter().run()}
          >
            Apply copied style
            <span className="ml-auto text-xs text-muted-foreground">Ctrl+Alt+V</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function Divider() {
  return <span className="mx-0.5 h-5 w-px shrink-0 bg-border" aria-hidden />;
}

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  onDoubleClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  onDoubleClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <AppTooltip label={label}>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        disabled={disabled}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          "shrink-0 cursor-pointer rounded-md p-1.5 transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40",
          active && "bg-primary text-primary-foreground"
        )}
      >
        {children}
      </button>
    </AppTooltip>
  );
}
