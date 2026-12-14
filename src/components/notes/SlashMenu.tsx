"use client";

import { Extension } from "@tiptap/core";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import {
  SLASH_GROUPS,
  filterCommands,
  type SlashCommandDef,
} from "@/lib/notes/slashCommands";

interface MenuState {
  menu: HTMLDivElement | null;
  items: SlashCommandDef[];
  selected: number;
  command: (item: SlashCommandDef) => void;
  position: (rect: DOMRect | null) => void;
}

/** Slash menu as a real Tiptap extension (Suggestion returns a ProseMirror plugin). */
export const SlashCommand = Extension.create({
  name: "slashCommand",
  addProseMirrorPlugins() {
    const editor = this.editor;
    const state: MenuState = {
      menu: null,
      items: [],
      selected: 0,
      command: () => {},
      position: () => {},
    };

    return [
      Suggestion<SlashCommandDef>({
        editor,
        char: "/",
        startOfLine: false,
        allowSpaces: true,
        items: ({ query }) => filterCommands(query),
        allow: ({ state: editorState, range }) => {
          const $from = editorState.doc.resolve(range.from);
          const previous =
            range.from > $from.start() ? editorState.doc.textBetween(range.from - 1, range.from) : " ";
          return !$from.parent.type.name.toLowerCase().includes("codeblock") && /\s/.test(previous);
        },
        command: ({ editor: currentEditor, range, props }) => {
          if (props.canRun && !props.canRun(currentEditor)) return;
          currentEditor.chain().focus().deleteRange(range).run();
          props.run(currentEditor);
        },
        render: () => ({
          onStart: (props: SuggestionProps<SlashCommandDef>) => {
            state.items = props.items;
            state.selected = 0;
            state.command = (item) => props.command(item);
            state.menu = document.createElement("div");
            state.menu.id = "note-slash-menu";
            state.menu.className =
              "fixed z-50 max-h-80 min-w-[260px] max-w-[calc(100vw-8px)] overflow-y-auto overscroll-contain rounded-md border border-border bg-popover p-1 shadow-lg";
            state.menu.setAttribute("role", "listbox");
            state.menu.setAttribute("aria-label", "Insert block");
            state.menu.setAttribute("aria-activedescendant", "note-slash-option-0");
            state.position = (rect) => {
              if (!state.menu || !rect) return;
              // Use the *visible* viewport so the menu is not hidden behind a phone keyboard.
              const viewport = window.visualViewport;
              const viewTop = viewport?.offsetTop ?? 0;
              const viewLeft = viewport?.offsetLeft ?? 0;
              const viewHeight = viewport?.height ?? window.innerHeight;
              const viewWidth = viewport?.width ?? window.innerWidth;
              const gap = 4;
              const margin = 8;
              const estimatedHeight = Math.min(320, state.items.length * 46 + 8);
              const roomBelow = viewTop + viewHeight - rect.bottom - gap - margin;
              const roomAbove = rect.top - viewTop - gap - margin;
              const flipUp = roomBelow < Math.min(estimatedHeight, 200) && roomAbove > roomBelow;
              state.menu.style.maxHeight = `${Math.min(320, Math.max(120, flipUp ? roomAbove : roomBelow))}px`;
              const width = state.menu.offsetWidth || Math.min(280, viewWidth - 2 * gap);
              const maxLeft = viewLeft + viewWidth - width - gap;
              state.menu.style.left = `${Math.max(viewLeft + gap, Math.min(rect.left, maxLeft))}px`;
              if (flipUp) {
                state.menu.style.top = "auto";
                state.menu.style.bottom = `${window.innerHeight - rect.top + gap}px`;
              } else {
                state.menu.style.bottom = "auto";
                state.menu.style.top = `${rect.bottom + gap}px`;
              }
            };
            state.position(props.clientRect?.() ?? null);
            document.body.appendChild(state.menu);
            paintMenu(state, editor);
          },
          onUpdate: (props: SuggestionProps<SlashCommandDef>) => {
            state.items = props.items;
            state.selected = 0;
            state.command = (item) => props.command(item);
            state.position(props.clientRect?.() ?? null);
            paintMenu(state, editor);
          },
          onKeyDown: ({ event }) => {
            if (event.key === "Escape") {
              state.menu?.remove();
              state.menu = null;
              return true;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (state.items.length === 0) return false;
              state.selected =
                (state.selected + (event.key === "ArrowDown" ? 1 : -1) + state.items.length) %
                state.items.length;
              paintMenu(state, editor);
              return true;
            }
            if (event.key === "Enter") {
              const item = state.items[state.selected];
              if (item) {
                if (item.canRun && !item.canRun(editor)) return true;
                state.command(item);
                state.menu?.remove();
                state.menu = null;
                return true;
              }
            }
            return false;
          },
          onExit: () => {
            state.menu?.remove();
            state.menu = null;
          },
        }),
      }),
    ];
  },
});

function paintMenu(state: MenuState, editor: Parameters<SlashCommandDef["run"]>[0]) {
  if (!state.menu) return;
  state.menu.innerHTML = "";
  if (state.items.length === 0) {
    state.menu.remove();
    state.menu = null;
    return;
  }
  state.menu.setAttribute("aria-activedescendant", `note-slash-option-${state.selected}`);

  let flatIndex = 0;
  for (const group of SLASH_GROUPS) {
    const items = state.items.filter((item) => item.group === group);
    if (items.length === 0) continue;
    const heading = document.createElement("div");
    heading.className = "px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground";
    heading.textContent = group;
    state.menu.appendChild(heading);

    for (const item of items) {
      const index = flatIndex++;
      const disabled = Boolean(item.canRun && !item.canRun(editor));
      const button = document.createElement("button");
      button.type = "button";
      button.id = `note-slash-option-${index}`;
      button.dataset.index = String(index);
      button.disabled = disabled;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(index === state.selected));
      button.className =
        "flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors " +
        (disabled
          ? "cursor-not-allowed opacity-50 "
          : "cursor-pointer ") +
        (index === state.selected ? "bg-secondary" : "hover:bg-secondary/60");

      const icon = document.createElement("span");
      icon.className = "mt-0.5 w-5 shrink-0 text-center text-xs text-muted-foreground";
      icon.textContent = item.icon;

      const copy = document.createElement("span");
      copy.className = "min-w-0";
      const title = document.createElement("span");
      title.className = "block truncate";
      title.textContent = item.title;
      const description = document.createElement("span");
      description.className = "block truncate text-xs text-muted-foreground";
      description.textContent = disabled && item.disabledHint ? item.disabledHint : item.description;
      copy.append(title, description);

      button.append(icon, copy);
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
        if (disabled) return;
        state.command(item);
        state.menu?.remove();
        state.menu = null;
      });
      state.menu.appendChild(button);
    }
  }
}
