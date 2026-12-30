"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import { autoUpdate, flip, offset, shift, useFloating } from "@floating-ui/react-dom";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  Grid,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Rows3,
  Columns3,
  Square,
  Trash2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AppTooltip } from "@/components/ui/tooltip";
import { useConfirm } from "@/components/ui/confirm-provider";
import { CALLOUT_EMOJIS, CALLOUT_TONES, type CalloutTone } from "@/lib/notes/callout";
import {
  TABLE_BORDER_STYLES,
  type TableBorderStyle,
} from "@/lib/notes/noteTable";
import {
  MAX_COL_WIDTH,
  MAX_ROW_HEIGHT,
  MIN_COL_WIDTH,
  MIN_ROW_HEIGHT,
  activeTableCellInfo,
  buildResetTableStyleTr,
  equalizeColumns,
  setColumnWidth,
  setRowHeight,
} from "@/lib/notes/tableSize";
import { TOOLBAR_DOCK_CHANGED_EVENT } from "@/lib/notes/toolbarPosition";
import { cn } from "@/lib/utils";
import { ColorPicker } from "./ColorPicker";

const FLOATING_MARGIN = 8;

function dockClearance(): number {
  if (typeof document === "undefined") return 0;
  const value = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--note-dock-height"),
  );
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Floating strip shown while the cursor is inside a table or a callout
 * (v11.3 N3/N4, v11.4 P5.5/P5.6/P5.7). Anchored via Floating UI so it tracks
 * scroll/resize and flips when near the top of the viewport.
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

  const tablePos = table?.pos ?? null;
  const calloutPos = callout?.pos ?? null;
  const anchorPos = tablePos ?? calloutPos;

  const [floatingEl, setFloatingEl] = React.useState<HTMLDivElement | null>(null);

  const { refs: floatingRefs, floatingStyles, update: updateFloating } = useFloating({
    elements: { floating: floatingEl },
    placement: "top-start",
    strategy: "fixed",
    middleware: [
      offset(8),
      flip(),
      shift({
        padding: {
          top: FLOATING_MARGIN,
          left: FLOATING_MARGIN,
          right: FLOATING_MARGIN,
          bottom: FLOATING_MARGIN + dockClearance(),
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  });

  // Re-position when the docked selection toolbar appears or disappears.
  React.useEffect(() => {
    const onDockChange = () => void updateFloating();
    window.addEventListener(TOOLBAR_DOCK_CHANGED_EVENT, onDockChange);
    return () => window.removeEventListener(TOOLBAR_DOCK_CHANGED_EVENT, onDockChange);
  }, [updateFloating]);

  React.useLayoutEffect(() => {
    if (anchorPos === null) {
      floatingRefs.setReference(null);
      return;
    }
    try {
      const dom = editor.view.nodeDOM(anchorPos);
      floatingRefs.setReference(dom instanceof Element ? dom : null);
    } catch {
      floatingRefs.setReference(null);
    }
  }, [editor, anchorPos, floatingRefs]);

  if (!anchor) return null;

  return (
    <div
      ref={setFloatingEl}
      data-note-block-toolbar
      style={floatingStyles}
      className="note-toolbar-scroll z-40 flex max-w-[calc(100vw-16px)] items-center gap-1 overflow-x-auto rounded-lg border border-border bg-popover p-1 shadow-lg"
      role="toolbar"
      aria-label={table ? "Table tools" : "Callout tools"}
    >
      {table ? (
        <TableTools editor={editor} tableAttrs={table.node.attrs} />
      ) : (
        <CalloutTools editor={editor} />
      )}
    </div>
  );
}

function TableTools({
  editor,
  tableAttrs,
}: {
  editor: Editor;
  tableAttrs: Record<string, unknown>;
}) {
  const confirm = useConfirm();
  const canMerge = editor.can().mergeCells();
  const canSplit = editor.can().splitCell();
  const inHeader = editor.isActive("tableHeader");

  const resetStyle = async () => {
    const ok = await confirm({
      title: "Reset table style?",
      description: "Reset borders, cell colours, widths and row heights on this table?",
      confirmLabel: "Reset",
      tone: "warning",
    });
    editor.chain().focus().run();
    if (!ok) return;
    const tr = buildResetTableStyleTr(editor.state);
    if (!tr) return;
    editor.view.dispatch(tr);
    editor.view.focus();
    toast("Table style reset", {
      action: { label: "Undo", onClick: () => editor.chain().focus().undo().run() },
    });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" onMouseDown={(e) => e.preventDefault()} className={stripTriggerClass} aria-label="Add row">
            <Plus className="h-3 w-3" aria-hidden /> Row <ChevronDown className="h-3 w-3 opacity-60" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-40">
          <DropdownMenuItem onSelect={() => editor.chain().focus().addRowBefore().run()}>
            Add row above
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => editor.chain().focus().addRowAfter().run()}>
            Add row below
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" onMouseDown={(e) => e.preventDefault()} className={stripTriggerClass} aria-label="Add column">
            <Plus className="h-3 w-3" aria-hidden /> Col <ChevronDown className="h-3 w-3 opacity-60" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-44">
          <DropdownMenuItem onSelect={() => editor.chain().focus().addColumnBefore().run()}>
            Add column left
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => editor.chain().focus().addColumnAfter().run()}>
            Add column right
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" onMouseDown={(e) => e.preventDefault()} className={stripTriggerClass} aria-label="Delete row or column">
            Delete <ChevronDown className="h-3 w-3 opacity-60" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-40">
          <DropdownMenuItem onSelect={() => editor.chain().focus().deleteRow().run()}>
            Delete row
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => editor.chain().focus().deleteColumn().run()}>
            Delete column
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <TableButton label="Toggle header row" active={inHeader} onClick={() => editor.chain().focus().toggleHeaderRow().run()}>
        Header
      </TableButton>

      {(canMerge || canSplit) && (
        <TableButton
          label={canMerge ? "Merge selected cells" : "Split cell"}
          onClick={() =>
            canMerge ? editor.chain().focus().mergeCells().run() : editor.chain().focus().splitCell().run()
          }
        >
          {canMerge ? "Merge" : "Split"}
        </TableButton>
      )}

      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" role="separator" aria-orientation="vertical" />

      <TableSizePopover editor={editor} />
      <TableBordersPopover editor={editor} tableAttrs={tableAttrs} />
      <CellColor editor={editor} />

      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" role="separator" aria-orientation="vertical" />

      <AppTooltip label="Reset table style">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={resetStyle}
          aria-label="Reset table style"
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-secondary"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden sm:inline">Reset</span>
        </button>
      </AppTooltip>

      <AppTooltip label="Delete table">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          aria-label="Delete table"
          onClick={async () => {
          const ok = await confirm({
            title: "Delete table?",
            description: "Delete this table?",
            confirmLabel: "Delete",
            tone: "danger",
          });
          editor.chain().focus().run();
          if (ok) editor.chain().focus().deleteTable().run();
        }}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-xs text-destructive hover:bg-destructive/10"
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden />
        </button>
      </AppTooltip>
    </>
  );
}

function TableSizePopover({ editor }: { editor: Editor }) {
  const [open, setOpen] = React.useState(false);
  const info = activeTableCellInfo(editor.state);
  const [colInput, setColInput] = React.useState("");
  const [rowInput, setRowInput] = React.useState("");

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next && info) {
      setColInput(info.colWidth ? String(info.colWidth) : "");
      setRowInput(info.rowHeight ? String(info.rowHeight) : "");
    }
  };

  const applyCol = () => {
    if (!info) return;
    const parsed = Number.parseFloat(colInput);
    if (!Number.isFinite(parsed)) return;
    setColumnWidth(editor, info.colIndex, parsed);
    editor.view.focus();
  };

  const applyRow = () => {
    if (!info) return;
    const parsed = Number.parseFloat(rowInput);
    if (!Number.isFinite(parsed)) return;
    setRowHeight(editor, info.rowIndex, parsed);
    editor.view.focus();
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button type="button" onMouseDown={(e) => e.preventDefault()} className={stripTriggerClass} aria-label="Table size">
          Size <ChevronDown className="h-3 w-3 opacity-60" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-3 p-3">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Column width (px)
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={MIN_COL_WIDTH}
              max={MAX_COL_WIDTH}
              value={colInput}
              onChange={(e) => setColInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyCol();
                }
              }}
              placeholder="Auto"
              aria-label="Column width in pixels"
              className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-primary/40"
            />
            <button
              type="button"
              onClick={applyCol}
              className="h-7 cursor-pointer rounded border border-border px-2 text-xs hover:bg-secondary"
            >
              Set
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              equalizeColumns(editor);
              setColInput("");
              editor.view.focus();
            }}
            className="w-full cursor-pointer rounded border border-border px-2 py-1 text-xs hover:bg-secondary"
          >
            Equal columns
          </button>
        </div>

        <div className="space-y-1.5 border-t border-border pt-2.5">
          <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Row height (px)
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={MIN_ROW_HEIGHT}
              max={MAX_ROW_HEIGHT}
              value={rowInput}
              onChange={(e) => setRowInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyRow();
                }
              }}
              placeholder="Auto"
              aria-label="Row height in pixels"
              className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-primary/40"
            />
            <button
              type="button"
              onClick={applyRow}
              className="h-7 cursor-pointer rounded border border-border px-2 text-xs hover:bg-secondary"
            >
              Set
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              if (info) setRowHeight(editor, info.rowIndex, null);
              setRowInput("");
              editor.view.focus();
            }}
            className="w-full cursor-pointer rounded border border-border px-2 py-1 text-xs hover:bg-secondary"
          >
            Auto height
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const BORDER_PRESET_ICON: Record<TableBorderStyle, React.ReactNode> = {
  grid: <Grid className="h-3.5 w-3.5" aria-hidden />,
  outer: <Square className="h-3.5 w-3.5" aria-hidden />,
  rows: <Rows3 className="h-3.5 w-3.5" aria-hidden />,
  columns: <Columns3 className="h-3.5 w-3.5" aria-hidden />,
  none: <Minus className="h-3.5 w-3.5" aria-hidden />,
};

function TableBordersPopover({
  editor,
  tableAttrs,
}: {
  editor: Editor;
  tableAttrs: Record<string, unknown>;
}) {
  const [open, setOpen] = React.useState(false);
  const [scope, setScope] = React.useState<"table" | "cells">("table");

  const borderStyle = (typeof tableAttrs.borderStyle === "string" ? tableAttrs.borderStyle : "grid") as TableBorderStyle;
  const borderWidth = typeof tableAttrs.borderWidth === "number" ? tableAttrs.borderWidth : 1;
  const borderColor = typeof tableAttrs.borderColor === "string" ? tableAttrs.borderColor : null;

  const cellAttrs = editor.isActive("tableHeader")
    ? editor.getAttributes("tableHeader")
    : editor.getAttributes("tableCell");
  const cellBorderWidth = typeof cellAttrs.cellBorderWidth === "number" ? cellAttrs.cellBorderWidth : null;
  const cellBorderColor = typeof cellAttrs.cellBorderColor === "string" ? cellAttrs.cellBorderColor : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" onMouseDown={(e) => e.preventDefault()} className={stripTriggerClass} aria-label="Table borders">
          Borders <ChevronDown className="h-3 w-3 opacity-60" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto space-y-3 p-3">
        <div className="grid grid-cols-2 gap-1 rounded-md border border-border p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setScope("table")}
            aria-pressed={scope === "table"}
            className={cn(
              "cursor-pointer rounded px-2 py-1 transition-colors",
              scope === "table" ? "bg-primary text-primary-foreground" : "hover:bg-secondary"
            )}
          >
            Whole table
          </button>
          <button
            type="button"
            onClick={() => setScope("cells")}
            aria-pressed={scope === "cells"}
            className={cn(
              "cursor-pointer rounded px-2 py-1 transition-colors",
              scope === "cells" ? "bg-primary text-primary-foreground" : "hover:bg-secondary"
            )}
          >
            Selected cells
          </button>
        </div>

        {scope === "table" && (
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Preset</p>
            <div className="grid grid-cols-5 gap-1">
              {TABLE_BORDER_STYLES.map((preset) => (
                <AppTooltip key={preset.value} label={preset.label}>
                  <button
                    type="button"
                    aria-label={`Borders: ${preset.label}`}
                    aria-pressed={borderStyle === preset.value}
                    onClick={() => editor.chain().focus().updateAttributes("table", { borderStyle: preset.value }).run()}
                    className={cn(
                      "flex h-8 cursor-pointer flex-col items-center justify-center rounded border text-xs transition-colors",
                      borderStyle === preset.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border hover:bg-secondary"
                    )}
                  >
                    {BORDER_PRESET_ICON[preset.value]}
                  </button>
                </AppTooltip>
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Width (px)</p>
          <div className="flex items-center gap-1">
            {scope === "cells" && (
              <button
                type="button"
                aria-pressed={cellBorderWidth === null}
                onClick={() => editor.chain().focus().setCellAttribute("cellBorderWidth", null).run()}
                className={cn(
                  "h-7 cursor-pointer rounded border px-2 text-xs transition-colors",
                  cellBorderWidth === null
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border hover:bg-secondary"
                )}
              >
                Auto
              </button>
            )}
            {[0, 1, 2, 3, 4].map((w) => {
              const active = scope === "table" ? borderWidth === w : cellBorderWidth === w;
              return (
                <button
                  key={w}
                  type="button"
                  aria-label={`Border width ${w}px`}
                  aria-pressed={active}
                  onClick={() =>
                    scope === "table"
                      ? editor.chain().focus().updateAttributes("table", { borderWidth: w }).run()
                      : editor.chain().focus().setCellAttribute("cellBorderWidth", w).run()
                  }
                  className={cn(
                    "h-7 min-w-[2rem] cursor-pointer rounded border px-2 text-xs transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border hover:bg-secondary"
                  )}
                >
                  {w}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Colour</p>
          <ColorPicker
            kind="text"
            value={scope === "table" ? borderColor : cellBorderColor}
            onPick={(color) =>
              scope === "table"
                ? editor.chain().focus().updateAttributes("table", { borderColor: color }).run()
                : editor.chain().focus().setCellAttribute("cellBorderColor", color).run()
            }
            onClear={() =>
              scope === "table"
                ? editor.chain().focus().updateAttributes("table", { borderColor: null }).run()
                : editor.chain().focus().setCellAttribute("cellBorderColor", null).run()
            }
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

function CellColor({ editor }: { editor: Editor }) {
  const [open, setOpen] = React.useState(false);
  const current = String(
    editor.getAttributes("tableCell").backgroundColor ??
      editor.getAttributes("tableHeader").backgroundColor ??
      ""
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          className={stripTriggerClass}
          aria-label="Cell colour"
        >
          <Palette className="h-3.5 w-3.5" aria-hidden /> Cell
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-2">
        <ColorPicker
          kind="highlight"
          value={current || null}
          onPick={(value) => {
            editor.chain().focus().setCellAttribute("backgroundColor", value).run();
            setOpen(false);
          }}
          onClear={() => {
            editor.chain().focus().setCellAttribute("backgroundColor", null).run();
            setOpen(false);
          }}
        />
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
      <span className="shrink-0 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Callout</span>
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
      <span className="mx-0.5 h-5 w-px shrink-0 bg-border" role="separator" aria-orientation="vertical" />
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

const stripTriggerClass =
  "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-xs transition-colors hover:bg-secondary";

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
    <AppTooltip label={label}>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          "shrink-0 cursor-pointer rounded px-1.5 py-1 text-xs transition-colors hover:bg-secondary",
          active && "bg-primary text-primary-foreground"
        )}
      >
        {children}
      </button>
    </AppTooltip>
  );
}
