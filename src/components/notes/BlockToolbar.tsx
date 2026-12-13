"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import { Check, Palette, Trash2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { HIGHLIGHT_COLORS } from "@/lib/notes/noteColors";
import { CALLOUT_EMOJIS, CALLOUT_TONES, type CalloutTone } from "@/lib/notes/callout";
import { cn } from "@/lib/utils";

/**
 * A floating strip shown only while the cursor is inside a table or a callout
 * (v11.3 N3/N4). It reuses the same fixed positioning idea as the selection
 * toolbar. Keyboard and menu paths keep working when it is hidden.
 */

function useEditorRender(editor: Editor) {
  const [, force] = React.useReducer((value: number) => value + 1, 0);
  React.useEffect(() => {
    const update = () => force();
    editor.on("transaction", update);
    editor.on("selectionUpdate", update);
    return () => {
      editor.off("transaction", update);
      editor.off("selectionUpdate", update);
    };
  }, [editor]);
}

interface Ancestor {
  node: { attrs: Record<string, unknown>; type: { name: string } };
  pos: number;
}

function findAncestor(editor: Editor, name: string): Ancestor | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === name) return { node, pos: $from.before(depth) };
  }
  return null;
}

export function BlockToolbar({ editor }: { editor: Editor }) {
  useEditorRender(editor);
  const table = findAncestor(editor, "table");
  const callout = table ? null : findAncestor(editor, "callout");
  const anchor = table ?? callout;
  if (!anchor) return null;

  let coords: { top: number; left: number } | null = null;
  try {
    const at = editor.view.coordsAtPos(anchor.pos + 1);
    coords = { top: Math.max(8, at.top - 44), left: Math.max(8, at.left) };
  } catch {
    coords = null;
  }
  if (!coords) return null;

  return (
    <div
      className="fixed z-40 flex max-w-[calc(100vw-16px)] items-center gap-1 overflow-x-auto rounded-lg border border-border bg-popover p-1 shadow-lg"
      style={{ top: coords.top, left: coords.left }}
      role="toolbar"
      aria-label={table ? "Table tools" : "Callout tools"}
    >
      {table ? <TableTools editor={editor} /> : <CalloutTools editor={editor} />}
    </div>
  );
}

function TableTools({ editor }: { editor: Editor }) {
  const canMerge = editor.can().mergeCells();
  const canSplit = editor.can().splitCell();

  return (
    <>
      <TableButton label="Add row above" onClick={() => editor.chain().focus().addRowBefore().run()}>Row ↑</TableButton>
      <TableButton label="Add row below" onClick={() => editor.chain().focus().addRowAfter().run()}>Row ↓</TableButton>
      <TableButton label="Add column left" onClick={() => editor.chain().focus().addColumnBefore().run()}>Col ←</TableButton>
      <TableButton label="Add column right" onClick={() => editor.chain().focus().addColumnAfter().run()}>Col →</TableButton>
      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />
      <TableButton label="Delete row" onClick={() => editor.chain().focus().deleteRow().run()}>Del row</TableButton>
      <TableButton label="Delete column" onClick={() => editor.chain().focus().deleteColumn().run()}>Del col</TableButton>
      <TableButton label="Toggle header row" onClick={() => editor.chain().focus().toggleHeaderRow().run()}>Header</TableButton>
      {canMerge && <TableButton label="Merge selected cells" onClick={() => editor.chain().focus().mergeCells().run()}>Merge</TableButton>}
      {canSplit && <TableButton label="Split cell" onClick={() => editor.chain().focus().splitCell().run()}>Split</TableButton>}
      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />
      <CellColor editor={editor} />
      <button
        type="button"
        aria-label="Delete table"
        title="Delete table"
        onClick={() => {
          if (window.confirm("Delete this table?")) editor.chain().focus().deleteTable().run();
        }}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-xs text-destructive hover:bg-destructive/10"
      >
        <Trash2 className="h-3.5 w-3.5" /> Table
      </button>
    </>
  );
}

function CellColor({ editor }: { editor: Editor }) {
  const [open, setOpen] = React.useState(false);
  const current = String(editor.getAttributes("tableCell").backgroundColor ?? editor.getAttributes("tableHeader").backgroundColor ?? "");
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-secondary" aria-label="Cell colour">
          <Palette className="h-3.5 w-3.5" /> Cell
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-2">
        <div className="grid grid-cols-3 gap-1.5">
          {HIGHLIGHT_COLORS.map((color) => (
            <button
              key={color.id}
              type="button"
              aria-label={`Cell colour ${color.label}`}
              title={color.label}
              onClick={() => {
                editor.chain().focus().setCellAttribute("backgroundColor", color.value).run();
                setOpen(false);
              }}
              className={cn(
                "h-7 w-7 cursor-pointer rounded border border-border hover:scale-105",
                current === color.value && "ring-2 ring-primary ring-offset-1"
              )}
              style={{ backgroundColor: color.value }}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            editor.chain().focus().setCellAttribute("backgroundColor", null).run();
            setOpen(false);
          }}
          className="mt-2 w-full cursor-pointer rounded border border-border px-2 py-1 text-xs hover:bg-secondary"
        >
          None
        </button>
      </PopoverContent>
    </Popover>
  );
}

const TONE_LABELS: Record<CalloutTone, string> = {
  info: "Info",
  note: "Note",
  warning: "Warning",
  success: "Success",
  danger: "Danger",
};

function CalloutTools({ editor }: { editor: Editor }) {
  const tone = String(editor.getAttributes("callout").tone ?? "info") as CalloutTone;
  const emoji = String(editor.getAttributes("callout").emoji ?? "💡");
  return (
    <>
      <span className="shrink-0 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Callout</span>
      {CALLOUT_TONES.map((value) => (
        <TableButton
          key={value}
          label={`Callout tone ${TONE_LABELS[value]}`}
          active={tone === value}
          onClick={() => editor.chain().focus().updateAttributes("callout", { tone: value }).run()}
        >
          {TONE_LABELS[value]}
        </TableButton>
      ))}
      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className="cursor-pointer rounded px-1.5 py-1 text-sm hover:bg-secondary" aria-label="Callout emoji">
            {emoji}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-2">
          <div className="grid grid-cols-6 gap-1">
            {CALLOUT_EMOJIS.map((value) => (
              <button
                key={value}
                type="button"
                aria-label={`Use ${value}`}
                onClick={() => editor.chain().focus().updateAttributes("callout", { emoji: value }).run()}
                className={cn("h-7 w-7 cursor-pointer rounded text-lg hover:bg-secondary", emoji === value && "bg-secondary")}
              >
                {value}
              </button>
            ))}
          </div>
          {emoji && <Check className="sr-only" />}
        </PopoverContent>
      </Popover>
    </>
  );
}

function TableButton({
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
        "shrink-0 cursor-pointer rounded px-1.5 py-1 text-xs transition-colors hover:bg-secondary",
        active && "bg-primary text-primary-foreground"
      )}
    >
      {children}
    </button>
  );
}
