"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import { Plus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AppTooltip } from "@/components/ui/tooltip";
import { SLASH_GROUPS, filterCommands, type SlashCommandDef } from "@/lib/notes/slashCommands";
import { TOOLBAR_DOCK_CHANGED_EVENT } from "@/lib/notes/toolbarPosition";
import { cn } from "@/lib/utils";

/**
 * The "+" button on an empty paragraph (v11.4 P5.1 Part A).
 * Opens a direct block-insert popover using SLASH_COMMANDS without relying
 * on typing "/" into ProseMirror (which failed inside table cells).
 */
export function InsertPlusButton({ editor }: { editor: Editor }) {
  const [position, setPosition] = React.useState<{ top: number; left: number } | null>(null);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState(0);

  React.useEffect(() => {
    const update = () => {
      if (!editor.isEditable) {
        setPosition(null);
        setOpen(false);
        return;
      }
      const { state } = editor;
      const { selection } = state;
      if (!selection.empty) {
        setPosition(null);
        return;
      }
      const { $from } = selection;
      const parent = $from.parent;
      if (parent.type.name !== "paragraph" || parent.content.size !== 0) {
        setPosition(null);
        return;
      }
      // Hide inside code blocks or toggle summaries.
      for (let d = $from.depth; d > 0; d -= 1) {
        const name = $from.node(d).type.name;
        if (name === "codeBlock" || name === "detailsSummary") {
          setPosition(null);
          return;
        }
      }
      try {
        const coords = editor.view.coordsAtPos(selection.from);
        const dock = Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue("--note-dock-height"),
        );
        const vv = window.visualViewport;
        // The on-screen keyboard shrinks the visual viewport, not innerHeight.
        const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
        const maxTop = visibleBottom - (Number.isFinite(dock) && dock > 0 ? dock : 0) - 28;
        setPosition({
          top: Math.min(coords.top + 2, maxTop),
          left: Math.max(4, coords.left - 26),
        });
      } catch {
        setPosition(null);
      }
    };

    update();
    editor.on("selectionUpdate", update);
    editor.on("update", update);
    editor.on("focus", update);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    window.addEventListener(TOOLBAR_DOCK_CHANGED_EVENT, update);
    return () => {
      editor.off("selectionUpdate", update);
      editor.off("update", update);
      editor.off("focus", update);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      window.removeEventListener(TOOLBAR_DOCK_CHANGED_EVENT, update);
    };
  }, [editor]);

  const items = React.useMemo(() => filterCommands(query), [query]);

  if (!position) return null;

  const pick = (item: SlashCommandDef) => {
    if (item.canRun && !item.canRun(editor)) return;
    setOpen(false);
    setQuery("");
    item.run(editor);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
        setSelected(0);
      }}
    >
      <AppTooltip label="Insert block (/)" side="right">
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Insert block"
            onMouseDown={(event) => event.preventDefault()}
            className="fixed z-30 grid h-5 w-5 cursor-pointer place-items-center rounded border border-border bg-popover text-muted-foreground shadow-sm transition-colors hover:bg-secondary hover:text-foreground"
            style={{ top: position.top, left: position.left }}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
          </button>
        </PopoverTrigger>
      </AppTooltip>
      <PopoverContent align="start" sideOffset={6} className="w-72 p-1.5">
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setOpen(false);
              editor.commands.focus();
              return;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (items.length === 0) return;
              event.preventDefault();
              setSelected((prev) => (prev + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
              return;
            }
            if (event.key === "Enter") {
              const target = items[selected];
              if (target) {
                event.preventDefault();
                pick(target);
              }
            }
          }}
          placeholder="Search blocks…"
          aria-label="Search blocks to insert"
          autoFocus
          className="mb-1.5 h-8 w-full rounded border border-border bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-primary/40"
        />
        <div className="max-h-[min(18rem,calc(var(--radix-popover-content-available-height,100vh)-4.5rem))] overflow-y-auto overscroll-contain" role="listbox" aria-label="Insert block">
          {items.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">No matching blocks</p>
          ) : (
            (() => {
              let flatIndex = 0;
              return SLASH_GROUPS.map((group) => {
                const groupItems = items.filter((item) => item.group === group);
                if (groupItems.length === 0) return null;
                return (
                  <div key={group}>
                    <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {group}
                    </div>
                    {groupItems.map((item) => {
                      const index = flatIndex++;
                      const disabled = Boolean(item.canRun && !item.canRun(editor));
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={disabled}
                          role="option"
                          aria-selected={index === selected}
                          onMouseEnter={() => setSelected(index)}
                          onClick={() => pick(item)}
                          className={cn(
                            "flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors",
                            disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                            index === selected ? "bg-secondary" : "hover:bg-secondary/60"
                          )}
                        >
                          <span className="mt-0.5 w-5 shrink-0 text-center text-xs text-muted-foreground" aria-hidden>
                            {item.icon}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate">{item.title}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {disabled && item.disabledHint ? item.disabledHint : item.description}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              });
            })()
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
