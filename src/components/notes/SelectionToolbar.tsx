"use client";

import * as React from "react";
import { Editor } from "@tiptap/react";
import { cn } from "@/lib/utils";
import { askForUrl } from "@/lib/notes/urlPrompt";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AppTooltip } from "@/components/ui/tooltip";
import { ColorPicker } from "./ColorPicker";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  Link as LinkIcon,
  Palette,
  Strikethrough,
  Underline,
  X,
} from "lucide-react";

export function SelectionToolbar({ editor }: { editor: Editor | null }) {
  const [visible, setVisible] = React.useState(false);
  const [position, setPosition] = React.useState({ x: 0, y: 0 });
  const barRef = React.useRef<HTMLDivElement>(null);

  // Keep the bar fully on screen: clamp to the visible width, and drop below the line when there
  // is no room above (small screens, or the sticky editor toolbar is in the way).
  React.useLayoutEffect(() => {
    const el = barRef.current;
    if (!visible || !el) return;
    const margin = 8;
    const viewport = window.visualViewport;
    const viewWidth = viewport?.width ?? window.innerWidth;
    const { width, height } = el.getBoundingClientRect();
    const stickyBottom =
      document.querySelector("[data-note-toolbar]")?.getBoundingClientRect().bottom ?? 0;
    const left = Math.min(Math.max(margin, position.x), Math.max(margin, viewWidth - width - margin));
    const above = position.y - height - 8;
    const top = above >= Math.max(margin, stickyBottom + 4) ? above : position.y + 28;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [visible, position.x, position.y]);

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
        setPosition({ x: coords.left, y: coords.top });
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

  return (
    <div
      ref={barRef}
      className="fixed z-50 flex w-max max-w-[calc(100vw-16px)] flex-wrap items-center gap-0.5 rounded-md border border-border bg-popover p-1 shadow-lg"
      style={{ left: Math.max(8, position.x), top: Math.max(8, position.y - 48) }}
      role="toolbar"
      aria-label="Text formatting"
    >
      <ToolButton label="Heading 1" active={editor.isActive("heading", { level: 1 })} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>
        <Heading1 className="h-3.5 w-3.5" />
      </ToolButton>
      <ToolButton label="Heading 2" active={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
        <Heading2 className="h-3.5 w-3.5" />
      </ToolButton>
      <span className="mx-0.5 h-5 w-px bg-border" />
      <ToolButton label="Bold" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Bold className="h-3.5 w-3.5" />
      </ToolButton>
      <ToolButton label="Italic" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Italic className="h-3.5 w-3.5" />
      </ToolButton>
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
      {editor.isActive("link") ? (
        <ToolButton label="Remove link" onClick={removeLink}>
          <X className="h-3.5 w-3.5" />
        </ToolButton>
      ) : (
        <ToolButton label="Add link" onClick={addLink}>
          <LinkIcon className="h-3.5 w-3.5" />
        </ToolButton>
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
            onMouseDown={(event) => event.preventDefault()}
            aria-label={label}
            className="cursor-pointer rounded p-1.5 transition-colors hover:bg-secondary"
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
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          "rounded p-1.5 transition-colors cursor-pointer hover:bg-secondary",
          active && "bg-primary text-primary-foreground"
        )}
      >
        {children}
      </button>
    </AppTooltip>
  );
}
