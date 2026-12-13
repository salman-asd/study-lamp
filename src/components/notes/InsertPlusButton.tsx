"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import { Plus } from "lucide-react";

/**
 * The "+" button on an empty line (v11.3 N4). Clicking it types "/" so the
 * existing slash menu opens; no second menu implementation.
 */
export function InsertPlusButton({ editor }: { editor: Editor }) {
  const [, force] = React.useReducer((value: number) => value + 1, 0);
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null);

  React.useEffect(() => {
    const update = () => {
      force();
      if (!editor.isEditable) {
        setPosition(null);
        return;
      }
      const { state } = editor;
      const { selection } = state;
      if (!selection.empty) {
        setPosition(null);
        return;
      }
      const parent = selection.$from.parent;
      if (parent.type.name !== "paragraph" || parent.content.size !== 0) {
        setPosition(null);
        return;
      }
      try {
        const coords = editor.view.coordsAtPos(selection.from);
        setPosition({ top: coords.top + 2, left: Math.max(4, coords.left - 26) });
      } catch {
        setPosition(null);
      }
    };
    update();
    editor.on("selectionUpdate", update);
    editor.on("update", update);
    editor.on("focus", update);
    return () => {
      editor.off("selectionUpdate", update);
      editor.off("update", update);
      editor.off("focus", update);
    };
  }, [editor]);

  if (!position) return null;

  return (
    <button
      type="button"
      aria-label="Insert block"
      title="Insert block (/)"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => editor.chain().focus().insertContent("/").run()}
      className="fixed z-30 grid h-5 w-5 place-items-center rounded border border-border bg-popover text-muted-foreground shadow-sm transition-colors hover:bg-secondary hover:text-foreground"
      style={{ top: position.top, left: position.left }}
    >
      <Plus className="h-3.5 w-3.5" />
    </button>
  );
}
