"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Plus, X } from "lucide-react";
import { Dialog, DialogOverlay, DialogPortal } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AppTooltip } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { SLASH_GROUPS, filterCommands, type SlashCommandDef } from "@/lib/notes/slashCommands";
import { isVisibleChromeElement, TOOLBAR_DOCK_CHANGED_EVENT } from "@/lib/notes/toolbarPosition";
import {
  computePlusButtonPosition,
  type PlusButtonLayoutResult,
  type PlusButtonMode,
  type Rect,
} from "@/lib/notes/plusButtonPosition";
import { cn } from "@/lib/utils";

interface MenuPlacement {
  preferUpward: boolean;
  collisionPadding: { top: number; bottom: number; left: number; right: number };
}

const DEFAULT_MENU_PLACEMENT: MenuPlacement = {
  preferUpward: false,
  collisionPadding: { top: 8, bottom: 8, left: 8, right: 8 },
};

function findScrollContainer(editorDom: HTMLElement): HTMLElement {
  let cur: HTMLElement | null = editorDom.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = getComputedStyle(cur);
    if (/(auto|scroll)/.test(style.overflowY)) return cur;
    cur = cur.parentElement;
  }
  return editorDom.parentElement ?? document.documentElement;
}

function isElementVisible(el: HTMLElement | null): el is HTMLElement {
  return isVisibleChromeElement(el);
}

function measureBlockBounds(
  editor: Editor,
  pos: number,
  fallback: { left: number; right: number },
  mode: PlusButtonMode,
) {
  try {
    const domAt = editor.view.domAtPos(pos);
    const baseEl = domAt.node instanceof Element ? domAt.node : domAt.node.parentElement;
    const paragraphEl = baseEl?.closest("p") ?? null;
    if (!paragraphEl) return fallback;

    const pRect = paragraphEl.getBoundingClientRect();
    let left = pRect.left;
    let right = pRect.right;
    const editorDom = editor.view.dom;

    let cur: HTMLElement | null = paragraphEl.parentElement;
    while (cur && cur !== editorDom) {
      if (cur.tagName === "TABLE" && cur.parentElement?.classList.contains("tableWrapper")) {
        cur = cur.parentElement;
        continue;
      }
      if (
        cur.matches('li, ul, ol, blockquote, .callout, div[data-type="details"], .tableWrapper, table')
      ) {
        const rect = cur.getBoundingClientRect();
        left = Math.min(left, rect.left);
        if (
          mode === "desktop" &&
          cur.matches('.callout, blockquote, div[data-type="details"], .tableWrapper')
        ) {
          right = Math.max(right, rect.right);
        }
      }
      cur = cur.parentElement;
    }

    return { left, right };
  } catch {
    return fallback;
  }
}

/**
 * The "+" button on an empty paragraph.
 * - Desktop: 24px button in the left gutter (outside lists, checkboxes, callouts, tables).
 * - Below 768px or touch: 32px visible button (44px tap area) at the right end of the line.
 * - Visible only while the editor is focused and the empty line is inside the unobstructed
 *   visible scroll area. Uses a bottom sheet on phones and opens upward when needed on desktop.
 */
export function InsertPlusButton({ editor }: { editor: Editor }) {
  const isPhone = useMediaQuery("(max-width: 767.98px)");
  const isCoarsePointer = useMediaQuery("(pointer: coarse)");
  const mode: PlusButtonMode = isPhone || isCoarsePointer ? "compact" : "desktop";

  // Holds the initial/last-committed layout when shown; scroll frames update transform via ref.
  const [shownLayout, setShownLayout] = React.useState<PlusButtonLayoutResult | null>(null);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState(0);
  const [menuPlacement, setMenuPlacement] = React.useState<MenuPlacement>(DEFAULT_MENU_PLACEMENT);
  const [vvSheetStyle, setVvSheetStyle] = React.useState<{ bottom: number; maxHeight: number } | null>(
    null,
  );

  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const visibleRef = React.useRef(false);
  const modeRef = React.useRef<PlusButtonMode>(mode);
  const openRef = React.useRef(false);
  const rafRef = React.useRef<number | null>(null);
  const preventCloseFocusRef = React.useRef(false);

  React.useEffect(() => {
    openRef.current = open;
  }, [open]);

  React.useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const computeAndApply = React.useCallback(() => {
    const hide = (closeMenu: boolean) => {
      if (visibleRef.current) {
        visibleRef.current = false;
        setShownLayout(null);
      }
      if (closeMenu && openRef.current) {
        openRef.current = false;
        setOpen(false);
      }
    };

    if (!editor.isEditable) {
      hide(true);
      return;
    }

    if (!openRef.current && !editor.view.hasFocus()) {
      hide(false);
      return;
    }

    const { state } = editor;
    const { selection } = state;
    if (!selection.empty) {
      hide(true);
      return;
    }

    const { $from } = selection;
    const parent = $from.parent;
    if (parent.type.name !== "paragraph" || parent.content.size !== 0) {
      hide(true);
      return;
    }

    for (let d = $from.depth; d > 0; d -= 1) {
      const name = $from.node(d).type.name;
      if (name === "codeBlock" || name === "detailsSummary") {
        hide(true);
        return;
      }
    }

    try {
      const coords = editor.view.coordsAtPos(selection.from);
      const scrollEl = findScrollContainer(editor.view.dom);
      const scrollRect = scrollEl.getBoundingClientRect();
      const scrollRight = scrollRect.left + scrollEl.clientWidth;
      const scrollBottom = scrollRect.top + scrollEl.clientHeight;

      const vv = window.visualViewport;
      const vvLeft = vv?.offsetLeft ?? 0;
      const vvTop = vv?.offsetTop ?? 0;
      const vvRight = vvLeft + (vv?.width ?? window.innerWidth);
      const vvBottom = vvTop + (vv?.height ?? window.innerHeight);

      const toolbarEl = document.querySelector<HTMLElement>("[data-note-toolbar]");
      const toolbarBottom = isElementVisible(toolbarEl)
        ? toolbarEl.getBoundingClientRect().bottom
        : -Infinity;

      const statusEl = document.querySelector<HTMLElement>("[data-note-status-bar]");
      const statusTop = isElementVisible(statusEl)
        ? statusEl.getBoundingClientRect().top
        : Infinity;

      const navEl =
        document.querySelector<HTMLElement>('[data-chrome-bar="note-nav"]') ??
        document.querySelector<HTMLElement>('[data-chrome-bar="nav"]');
      const navTop = isElementVisible(navEl) ? navEl.getBoundingClientRect().top : Infinity;

      const dockRaw = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue("--note-dock-height"),
      );
      const dockHeight = Number.isFinite(dockRaw) && dockRaw > 0 ? dockRaw : 0;

      const visibleArea: Rect = {
        left: Math.max(scrollRect.left, vvLeft),
        top: Math.max(scrollRect.top, toolbarBottom, vvTop),
        right: Math.min(scrollRight, vvRight),
        bottom: Math.min(scrollBottom, statusTop, navTop, vvBottom - dockHeight),
      };

      const obstacles: Rect[] = [];
      for (const selector of [
        "[data-note-block-toolbar]",
        ".note-selection-toolbar",
        '[data-chrome-bar="fab"]',
      ]) {
        const el = document.querySelector<HTMLElement>(selector);
        if (isElementVisible(el)) {
          obstacles.push(el.getBoundingClientRect());
        }
      }

      const blockBounds = measureBlockBounds(
        editor,
        selection.from,
        {
          left: coords.left,
          right: coords.right,
        },
        mode,
      );

      const nextLayout = computePlusButtonPosition({
        mode,
        line: { top: coords.top, bottom: coords.bottom },
        blockBounds,
        visibleArea,
        obstacles,
      });

      if (!nextLayout) {
        // Keep an already-open menu mounted until it closes; otherwise hide immediately.
        if (!openRef.current) hide(false);
        return;
      }

      if (triggerRef.current) {
        triggerRef.current.style.transform = `translate3d(${nextLayout.left}px, ${nextLayout.top}px, 0)`;
      }

      if (!visibleRef.current || openRef.current) {
        const nextPlacement: MenuPlacement = {
          preferUpward: nextLayout.preferUpward,
          collisionPadding: {
            top: Math.max(8, Math.round(visibleArea.top + 8)),
            bottom: Math.max(8, Math.round(window.innerHeight - visibleArea.bottom + 8)),
            left: 8,
            right: 8,
          },
        };
        setMenuPlacement((prev) =>
          prev.preferUpward === nextPlacement.preferUpward &&
          prev.collisionPadding.top === nextPlacement.collisionPadding.top &&
          prev.collisionPadding.bottom === nextPlacement.collisionPadding.bottom
            ? prev
            : nextPlacement,
        );
      }

      const nextMode: PlusButtonMode = nextLayout.tapSize === 44 ? "compact" : "desktop";
      if (!visibleRef.current || modeRef.current !== nextMode || !triggerRef.current) {
        // Commit state when appearing or switching between desktop and compact layouts.
        visibleRef.current = true;
        modeRef.current = nextMode;
        setShownLayout(nextLayout);
      }
    } catch {
      if (!openRef.current) hide(false);
    }
  }, [editor, mode]);

  const scheduleUpdate = React.useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      computeAndApply();
    });
  }, [computeAndApply]);

  React.useEffect(() => {
    const cancelRaf = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const immediateUpdate = () => {
      cancelRaf();
      computeAndApply();
    };

    const handleBlur = ({ event }: { event: FocusEvent }) => {
      if (openRef.current) return;
      const related = event.relatedTarget;
      if (related instanceof Node && triggerRef.current?.contains(related)) return;
      cancelRaf();
      visibleRef.current = false;
      setShownLayout(null);
    };

    scheduleUpdate();
    editor.on("selectionUpdate", immediateUpdate);
    editor.on("update", immediateUpdate);
    editor.on("focus", immediateUpdate);
    editor.on("blur", handleBlur);

    window.addEventListener("scroll", scheduleUpdate, { capture: true, passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });
    window.visualViewport?.addEventListener("resize", scheduleUpdate);
    window.visualViewport?.addEventListener("scroll", scheduleUpdate);
    window.addEventListener(TOOLBAR_DOCK_CHANGED_EVENT, scheduleUpdate);
    window.addEventListener("animationend", scheduleUpdate);
    window.addEventListener("transitionend", scheduleUpdate);

    const navEl = document.querySelector<HTMLElement>('[data-chrome-bar="note-nav"]');
    const navObserver =
      navEl && typeof MutationObserver !== "undefined"
        ? new MutationObserver(scheduleUpdate)
        : null;
    if (navEl && navObserver) {
      navObserver.observe(navEl, {
        attributes: true,
        attributeFilter: ["inert", "data-chrome-inert", "data-chrome-hidden", "aria-hidden"],
      });
    }

    const scrollContainer = findScrollContainer(editor.view.dom);
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleUpdate);
    resizeObserver?.observe(scrollContainer);
    resizeObserver?.observe(editor.view.dom);

    return () => {
      cancelRaf();
      editor.off("selectionUpdate", immediateUpdate);
      editor.off("update", immediateUpdate);
      editor.off("focus", immediateUpdate);
      editor.off("blur", handleBlur);
      window.removeEventListener("scroll", scheduleUpdate, true);
      window.removeEventListener("resize", scheduleUpdate);
      window.visualViewport?.removeEventListener("resize", scheduleUpdate);
      window.visualViewport?.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener(TOOLBAR_DOCK_CHANGED_EVENT, scheduleUpdate);
      window.removeEventListener("animationend", scheduleUpdate);
      window.removeEventListener("transitionend", scheduleUpdate);
      navObserver?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [editor, computeAndApply, scheduleUpdate]);

  // Keep the phone bottom sheet sized and positioned above the on-screen keyboard.
  React.useEffect(() => {
    if (!open || !isPhone) return;
    const syncSheet = () => {
      const vv = window.visualViewport;
      if (!vv) {
        setVvSheetStyle({
          bottom: 0,
          maxHeight: Math.round(window.innerHeight * 0.75),
        });
        return;
      }
      const bottomOffset = Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height)));
      const maxHeight = Math.max(180, Math.min(Math.round(vv.height * 0.78), vv.height - 16));
      setVvSheetStyle({ bottom: bottomOffset, maxHeight });
    };
    const id = window.requestAnimationFrame(syncSheet);
    window.visualViewport?.addEventListener("resize", syncSheet);
    window.visualViewport?.addEventListener("scroll", syncSheet);
    window.addEventListener("resize", syncSheet);
    return () => {
      window.cancelAnimationFrame(id);
      window.visualViewport?.removeEventListener("resize", syncSheet);
      window.visualViewport?.removeEventListener("scroll", syncSheet);
      window.removeEventListener("resize", syncSheet);
    };
  }, [open, isPhone]);

  // Keep the keyboard-highlighted option visible in the scrollable menu.
  React.useEffect(() => {
    if (!open) return;
    const active = listRef.current?.querySelector<HTMLElement>(`[data-plus-option="${selected}"]`);
    active?.scrollIntoView?.({ block: "nearest" });
  }, [open, selected]);

  const items = React.useMemo(() => filterCommands(query), [query]);

  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      if (next) {
        computeAndApply();
      } else {
        setVvSheetStyle(null);
      }
      openRef.current = next;
      setOpen(next);
      if (!next) {
        setQuery("");
        scheduleUpdate();
      }
      setSelected(0);
    },
    [computeAndApply, scheduleUpdate],
  );

  const pick = React.useCallback(
    (item: SlashCommandDef) => {
      if (item.canRun && !item.canRun(editor)) return;
      preventCloseFocusRef.current = true;
      openRef.current = false;
      setOpen(false);
      setVvSheetStyle(null);
      setQuery("");
      item.run(editor);
    },
    [editor],
  );

  const groupedItems = React.useMemo(() => {
    let flatIndex = 0;
    return SLASH_GROUPS.map((group) => {
      const groupItems = items
        .filter((item) => item.group === group)
        .map((item) => ({ item, index: flatIndex++ }));
      return { group, groupItems };
    }).filter((entry) => entry.groupItems.length > 0);
  }, [items]);

  if (!shownLayout && !open) return null;

  const isCompact = mode === "compact";

  const triggerEl = (
    <button
      ref={triggerRef}
      type="button"
      aria-label="Insert block"
      aria-expanded={open}
      aria-haspopup={isPhone ? "dialog" : "listbox"}
      onMouseDown={(event) => event.preventDefault()}
      onClick={isPhone ? () => handleOpenChange(!open) : undefined}
      style={{
        transform: shownLayout
          ? `translate3d(${shownLayout.left}px, ${shownLayout.top}px, 0)`
          : undefined,
      }}
      className={cn(
        "fixed top-0 left-0 z-20 grid cursor-pointer place-items-center transition-colors focus-visible:outline-none [&_*]:cursor-pointer",
        isCompact
          ? "h-11 w-11"
          : "h-6 w-6 rounded border border-border bg-popover text-muted-foreground shadow-sm hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/40",
      )}
    >
      {isCompact ? (
        <span className="pointer-events-none grid h-8 w-8 place-items-center rounded-md border border-border bg-popover text-muted-foreground shadow-sm hover:bg-secondary hover:text-foreground">
          <Plus className="pointer-events-none h-4 w-4" aria-hidden />
        </span>
      ) : (
        <Plus className="pointer-events-none h-3.5 w-3.5" aria-hidden />
      )}
    </button>
  );

  const renderMenuBody = () => (
    <>
      <input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setSelected(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            handleOpenChange(false);
            editor.commands.focus();
            return;
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (items.length === 0) return;
            event.preventDefault();
            setSelected(
              (prev) => (prev + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length,
            );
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
        className={cn(
          "w-full rounded border border-border bg-background px-2.5 outline-none focus:ring-2 focus:ring-primary/40",
          isPhone ? "mb-2 h-10 text-base" : "mb-1.5 h-8 text-xs",
        )}
      />
      <div
        ref={listRef}
        className={cn(
          "overflow-y-auto overscroll-contain",
          isPhone
            ? "min-h-0 flex-1 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
            : "max-h-[min(18rem,calc(var(--radix-popover-content-available-height,100vh)-4.5rem))]",
        )}
        role="listbox"
        aria-label="Insert block"
      >
        {groupedItems.length === 0 ? (
          <p className="px-2 py-3 text-center text-xs text-muted-foreground">No matching blocks</p>
        ) : (
          groupedItems.map(({ group, groupItems }) => (
            <div key={group}>
              <div className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {group}
              </div>
              {groupItems.map(({ item, index }) => {
                const disabled = Boolean(item.canRun && !item.canRun(editor));
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-plus-option={index}
                    disabled={disabled}
                    role="option"
                    aria-selected={index === selected}
                    onMouseEnter={() => setSelected(index)}
                    onClick={() => pick(item)}
                    className={cn(
                      "flex w-full items-start gap-2.5 rounded px-2 text-left text-sm transition-colors",
                      isPhone ? "min-h-11 items-center py-2" : "py-1.5",
                      disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                      index === selected ? "bg-secondary" : "hover:bg-secondary/60",
                    )}
                  >
                    <span
                      className={cn(
                        "w-5 shrink-0 text-center text-xs text-muted-foreground",
                        !isPhone && "mt-0.5",
                      )}
                      aria-hidden
                    >
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{item.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {disabled && item.disabledHint ? item.disabledHint : item.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
    </>
  );

  if (isPhone) {
    return (
      <>
        {shownLayout && triggerEl}
        <Dialog open={open} onOpenChange={handleOpenChange}>
          <DialogPortal>
            <DialogOverlay className="md:hidden" />
            <DialogPrimitive.Content
              onCloseAutoFocus={(event) => {
                if (preventCloseFocusRef.current) {
                  preventCloseFocusRef.current = false;
                  event.preventDefault();
                  return;
                }
                event.preventDefault();
                editor.commands.focus();
              }}
              style={
                vvSheetStyle
                  ? { bottom: `${vvSheetStyle.bottom}px`, maxHeight: `${vvSheetStyle.maxHeight}px` }
                  : undefined
              }
              className="fixed inset-x-0 bottom-0 z-50 flex max-h-[75dvh] flex-col rounded-t-2xl border-t border-border bg-popover px-3 pt-2 pb-2 text-popover-foreground shadow-2xl outline-none md:hidden"
            >
              <div className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" aria-hidden />
              <div className="mb-2 flex shrink-0 items-center justify-between gap-2 px-1">
                <DialogPrimitive.Title className="font-display text-base font-semibold">
                  Insert block
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="sr-only">
                  Choose a block to insert at the cursor
                </DialogPrimitive.Description>
                <DialogPrimitive.Close
                  aria-label="Close insert block menu"
                  className="-mr-2 grid h-11 w-11 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden />
                </DialogPrimitive.Close>
              </div>
              {renderMenuBody()}
            </DialogPrimitive.Content>
          </DialogPortal>
        </Dialog>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <AppTooltip label="Insert block (/)" side="right" disabled={open || isCompact}>
        <PopoverTrigger asChild>{triggerEl}</PopoverTrigger>
      </AppTooltip>
      <PopoverContent
        side={menuPlacement.preferUpward ? "top" : "bottom"}
        align={isCompact ? "end" : "start"}
        sideOffset={6}
        avoidCollisions
        collisionPadding={menuPlacement.collisionPadding}
        onCloseAutoFocus={(event) => {
          if (preventCloseFocusRef.current) {
            preventCloseFocusRef.current = false;
            event.preventDefault();
          }
        }}
        className="w-72 p-1.5"
      >
        {renderMenuBody()}
      </PopoverContent>
    </Popover>
  );
}
