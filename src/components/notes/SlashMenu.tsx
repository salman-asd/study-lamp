"use client";

import { Extension } from "@tiptap/core";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import {
  SLASH_GROUPS,
  filterCommands,
  type SlashCommandDef,
} from "@/lib/notes/slashCommands";

type Anchor = { left: number; top: number; bottom: number };

interface MenuState {
  menu: HTMLDivElement | null;
  items: SlashCommandDef[];
  selected: number;
  command: (item: SlashCommandDef) => void;
  getAnchor: () => Anchor | null;
  /** Set by Escape: keep the menu closed until the suggestion really exits. */
  dismissed: boolean;
}

type EditorLike = Parameters<SlashCommandDef["run"]>[0];

/**
 * Slash menu as a real Tiptap extension (Suggestion returns a ProseMirror plugin).
 *
 * Newer @tiptap/suggestion versions call `onStart` BEFORE the items are loaded
 * (items = []) and deliver the real list through `onUpdate`. The menu element is
 * therefore created lazily whenever there is something to show, never in onStart
 * alone, and an empty list only hides it (it never throws the state away).
 */
export const SlashCommand = Extension.create({
  name: "slashCommand",
  addProseMirrorPlugins() {
    const editor = this.editor;
    const state: MenuState = {
      menu: null,
      items: [],
      selected: 0,
      command: () => {},
      getAnchor: () => null,
      dismissed: false,
    };

    const sync = (props: SuggestionProps<SlashCommandDef>) => {
      state.items = props.items;
      state.selected = 0;
      state.command = (item) => props.command(item);
      state.getAnchor = () => {
        const rect = props.clientRect?.();
        if (rect) return { left: rect.left, top: rect.top, bottom: rect.bottom };
        // The decoration node may not exist yet: fall back to the caret position.
        try {
          const coords = editor.view.coordsAtPos(props.range.to);
          return { left: coords.left, top: coords.top, bottom: coords.bottom };
        } catch {
          return null;
        }
      };
      refresh(state, editor);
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
            state.dismissed = false;
            sync(props);
          },
          onUpdate: (props: SuggestionProps<SlashCommandDef>) => {
            sync(props);
          },
          onKeyDown: ({ event }) => {
            if (event.key === "Escape") {
              state.dismissed = true;
              removeMenu(state);
              return true;
            }
            if (!state.menu) return false;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (state.items.length === 0) return false;
              state.selected =
                (state.selected + (event.key === "ArrowDown" ? 1 : -1) + state.items.length) %
                state.items.length;
              paintMenu(state, editor);
              return true;
            }
            if (event.key === "Enter" || event.key === "Tab") {
              const item = state.items[state.selected];
              if (item) {
                if (item.canRun && !item.canRun(editor)) return true;
                state.command(item);
                removeMenu(state);
                return true;
              }
            }
            return false;
          },
          onExit: () => {
            state.dismissed = false;
            state.items = [];
            removeMenu(state);
          },
        }),
      }),
    ];
  },
});

function removeMenu(state: MenuState) {
  state.menu?.remove();
  state.menu = null;
}

/** Create / update / hide the menu to match the current items. */
function refresh(state: MenuState, editor: EditorLike) {
  if (state.dismissed || state.items.length === 0) {
    removeMenu(state);
    return;
  }
  if (!state.menu) {
    const menu = document.createElement("div");
    menu.id = "note-slash-menu";
    menu.className =
      "note-slash-menu fixed z-50 max-h-80 min-w-[260px] max-w-[calc(100vw-8px)] overflow-y-auto overscroll-contain rounded-md border border-border bg-popover p-1 shadow-lg";
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", "Insert block");
    document.body.appendChild(menu);
    state.menu = menu;
  }
  paintMenu(state, editor);
  positionMenu(state);
}

function positionMenu(state: MenuState) {
  const menu = state.menu;
  const anchor = state.getAnchor();
  if (!menu || !anchor) return;
  // Use the *visible* viewport so the menu is not hidden behind a phone keyboard.
  const viewport = window.visualViewport;
  const viewTop = viewport?.offsetTop ?? 0;
  const viewLeft = viewport?.offsetLeft ?? 0;
  const viewHeight = viewport?.height ?? window.innerHeight;
  const viewWidth = viewport?.width ?? window.innerWidth;
  const gap = 4;
  const margin = 8;
  const estimatedHeight = Math.min(320, state.items.length * 46 + 8);
  const roomBelow = viewTop + viewHeight - anchor.bottom - gap - margin;
  const roomAbove = anchor.top - viewTop - gap - margin;
  const flipUp = roomBelow < Math.min(estimatedHeight, 200) && roomAbove > roomBelow;
  menu.style.maxHeight = `${Math.min(320, Math.max(120, flipUp ? roomAbove : roomBelow))}px`;
  const width = menu.offsetWidth || Math.min(280, viewWidth - 2 * gap);
  const maxLeft = viewLeft + viewWidth - width - gap;
  menu.style.left = `${Math.max(viewLeft + gap, Math.min(anchor.left, maxLeft))}px`;
  if (flipUp) {
    menu.style.top = "auto";
    menu.style.bottom = `${window.innerHeight - anchor.top + gap}px`;
  } else {
    menu.style.bottom = "auto";
    menu.style.top = `${anchor.bottom + gap}px`;
  }
}

function paintMenu(state: MenuState, editor: EditorLike) {
  const menu = state.menu;
  if (!menu) return;
  menu.innerHTML = "";
  menu.setAttribute("aria-activedescendant", `note-slash-option-${state.selected}`);

  let flatIndex = 0;
  for (const group of SLASH_GROUPS) {
    const items = state.items.filter((item) => item.group === group);
    if (items.length === 0) continue;
    const heading = document.createElement("div");
    heading.className = "px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground";
    heading.textContent = group;
    menu.appendChild(heading);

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
        (disabled ? "cursor-not-allowed opacity-50 " : "cursor-pointer ") +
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
        removeMenu(state);
      });
      menu.appendChild(button);
      if (index === state.selected) button.scrollIntoView?.({ block: "nearest" });
    }
  }
}
