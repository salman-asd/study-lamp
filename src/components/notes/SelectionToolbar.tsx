"use client";

import * as React from "react";
import { Editor } from "@tiptap/react";
import { cn } from "@/lib/utils";
import { askForUrl } from "@/lib/notes/urlPrompt";
import { HIGHLIGHT_COLORS, TEXT_COLORS } from "@/lib/notes/noteColors";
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
  Strikethrough,
  Underline,
  X,
} from "lucide-react";

export function SelectionToolbar({ editor }: { editor: Editor | null }) {
  const [visible, setVisible] = React.useState(false);
  const [position, setPosition] = React.useState({ x: 0, y: 0 });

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
      className="fixed z-50 flex max-w-[calc(100vw-16px)] flex-wrap items-center gap-0.5 rounded-md border border-border bg-popover p-1 shadow-lg"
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
      {TEXT_COLORS.map((color) => (
        <button
          key={color.id}
          type="button"
          aria-label={`Text colour ${color.label}`}
          title={color.label}
          className={cn("h-4 w-4 cursor-pointer rounded-full border border-border", editor.isActive("textStyle", { color: color.value }) && "ring-2 ring-primary")}
          style={{ backgroundColor: color.value }}
          onClick={() => editor.chain().focus().setColor(color.value).run()}
        />
      ))}
      <span className="mx-0.5 h-5 w-px bg-border" />
      {HIGHLIGHT_COLORS.slice(0, 4).map((color) => (
        <button
          key={color.id}
          type="button"
          aria-label={`Highlight ${color.label}`}
          title={`Highlight ${color.label}`}
          className={cn("h-4 w-4 cursor-pointer rounded-sm border border-border", editor.isActive("highlight", { color: color.value }) && "ring-2 ring-primary")}
          style={{ backgroundColor: color.value }}
          onClick={() => editor.chain().focus().setHighlight({ color: color.value }).run()}
        />
      ))}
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
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(
        "rounded p-1.5 transition-colors cursor-pointer hover:bg-secondary",
        active && "bg-primary text-primary-foreground"
      )}
    >
      {children}
    </button>
  );
}
