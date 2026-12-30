"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import {
  CaseSensitive,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  WholeWord,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AppTooltip } from "@/components/ui/tooltip";
import {
  FIND_REPLACE_PLUGIN_KEY,
  MAX_FIND_HIGHLIGHTS,
  getFindReplaceState,
  type FindMatch,
} from "@/lib/notes/findReplace";
import { cn } from "@/lib/utils";

const PANEL_CLOSE_MS = 180;

export interface FindReplacePanelProps {
  editor: Editor;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  open: boolean;
  replaceExpanded: boolean;
  onReplaceExpandedChange: (expanded: boolean) => void;
  canReplace: boolean;
  focusTick: number;
  prefillQuery?: string | null;
  onClose: () => void;
}

/**
 * Reveals any collapsed toggle (`details`) containing `pos`, then scrolls the
 * active match into view below the toolbar and find panel without stealing focus.
 */
function revealAndScrollMatchIntoView(
  editor: Editor,
  scrollEl: HTMLDivElement | null,
  match: FindMatch,
): void {
  try {
    const domAt = editor.view.domAtPos(match.from);
    let node: Node | null = domAt.node;
    let openedToggle = false;
    while (node && node !== editor.view.dom) {
      if (node instanceof HTMLElement && node.matches('div[data-type="details"]')) {
        const detailsContent = node.querySelector<HTMLElement>(
          ':scope > div > div[data-type="detailsContent"]',
        );
        if (!node.classList.contains("is-open") || detailsContent?.hasAttribute("hidden")) {
          node.classList.add("is-open");
          if (detailsContent?.hasAttribute("hidden")) {
            detailsContent.dispatchEvent(new Event("toggleDetailsContent"));
          }
          openedToggle = true;
        }
      }
      node = node.parentNode;
    }

    const scrollMatch = () => {
      if (editor.isDestroyed || !scrollEl) return;
      const activeEl = editor.view.dom.querySelector<HTMLElement>(".sl-find-match-active");
      const targetRect = activeEl
        ? activeEl.getBoundingClientRect()
        : (() => {
            const c = editor.view.coordsAtPos(match.from);
            return { top: c.top, bottom: c.bottom, left: c.left, right: c.right };
          })();

      const scrollRect = scrollEl.getBoundingClientRect();
      const panelEl = document.querySelector<HTMLElement>("[data-note-find-panel]");
      const toolbarEl = document.querySelector<HTMLElement>("[data-note-toolbar]");
      const navEl = document.querySelector<HTMLElement>('[data-chrome-bar="note-nav"]');
      const navHidden =
        !navEl ||
        navEl.inert ||
        navEl.hasAttribute("inert") ||
        navEl.getAttribute("data-chrome-hidden") === "true" ||
        navEl.getAttribute("data-chrome-inert") === "true";

      const obstructedTop = Math.max(
        scrollRect.top,
        toolbarEl ? toolbarEl.getBoundingClientRect().bottom : 0,
        panelEl ? panelEl.getBoundingClientRect().bottom : 0,
      );
      const obstructedBottom = Math.min(
        scrollRect.bottom,
        !navHidden && navEl ? navEl.getBoundingClientRect().top : Infinity,
      );

      const safeTop = obstructedTop + 12;
      const safeBottom = Math.max(safeTop + 24, obstructedBottom - 16);

      if (targetRect.top < safeTop) {
        scrollEl.scrollTop -= safeTop - targetRect.top;
      } else if (targetRect.bottom > safeBottom) {
        scrollEl.scrollTop += targetRect.bottom - safeBottom;
      }

      if (activeEl) {
        const pre = activeEl.closest("pre");
        if (pre && pre.scrollWidth > pre.clientWidth) {
          const preRect = pre.getBoundingClientRect();
          const elRect = activeEl.getBoundingClientRect();
          if (elRect.left < preRect.left + 12) {
            pre.scrollLeft -= preRect.left + 12 - elRect.left;
          } else if (elRect.right > preRect.right - 12) {
            pre.scrollLeft += elRect.right - (preRect.right - 12);
          }
        }
      }
    };

    if (openedToggle) {
      window.requestAnimationFrame(scrollMatch);
    } else {
      window.requestAnimationFrame(scrollMatch);
    }
  } catch {
    // Ignore transient position resolution errors while editing.
  }
}

export function FindReplacePanel({
  editor,
  scrollRef,
  open,
  replaceExpanded,
  onReplaceExpandedChange,
  canReplace,
  focusTick,
  prefillQuery,
  onClose,
}: FindReplacePanelProps) {
  const [rendered, setRendered] = React.useState(open);
  const [query, setQuery] = React.useState("");
  const [replacement, setReplacement] = React.useState("");
  const [matchCase, setMatchCase] = React.useState(false);
  const [wholeWord, setWholeWord] = React.useState(false);
  const [snapshot, setSnapshot] = React.useState(() => getFindReplaceState(editor.state));

  const findInputRef = React.useRef<HTMLInputElement | null>(null);
  const mounted = open || rendered;
  const state = open ? "open" : "closing";

  // Keep mounted through the 180 ms closing transition.
  React.useEffect(() => {
    if (open) {
      if (!rendered) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- keep mounted while opening
        setRendered(true);
      }
      return;
    }
    if (!rendered) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setRendered(false);
      return;
    }
    const timer = window.setTimeout(() => setRendered(false), PANEL_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  // Sync find state whenever the editor updates.
  React.useEffect(() => {
    const sync = () => setSnapshot(getFindReplaceState(editor.state));
    sync();
    editor.on("transaction", sync);
    return () => {
      editor.off("transaction", sync);
    };
  }, [editor]);

  // Apply prefilled selection and focus the Find input whenever opened or re-triggered.
  React.useEffect(() => {
    if (!open) return;
    if (prefillQuery !== undefined && prefillQuery !== null && prefillQuery !== "") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- prefill find input from editor selection on open
      setQuery(prefillQuery);
      editor.commands.setQuery(prefillQuery, { matchCase, wholeWord });
    } else if (query) {
      editor.commands.setQuery(query, { matchCase, wholeWord });
    }
    const frame = window.requestAnimationFrame(() => {
      const input = findInputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      input.select();
    });
    return () => window.cancelAnimationFrame(frame);
    // Only re-run when opened or re-triggered via focusTick / prefillQuery.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, focusTick, prefillQuery]);

  // Clear decorations on unmount as well (e.g. page change).
  React.useEffect(() => {
    return () => {
      if (!editor.isDestroyed) {
        const current = FIND_REPLACE_PLUGIN_KEY.getState(editor.state);
        if (current?.query) editor.commands.clear();
      }
    };
  }, [editor]);

  // Scroll the active match into view whenever activeIndex or matches update while open.
  const activeMatch =
    snapshot.activeIndex >= 0 ? snapshot.matches[snapshot.activeIndex] ?? null : null;
  const activeMatchFrom = activeMatch?.from ?? -1;
  const activeMatchTo = activeMatch?.to ?? -1;

  React.useEffect(() => {
    if (!open || activeMatchFrom < 0) return;
    revealAndScrollMatchIntoView(editor, scrollRef.current, {
      from: activeMatchFrom,
      to: activeMatchTo,
    });
  }, [open, editor, scrollRef, activeMatchFrom, activeMatchTo, snapshot.activeIndex]);

  if (!mounted) return null;

  const updateSearch = (nextQuery: string, nextCase: boolean, nextWholeWord: boolean) => {
    setQuery(nextQuery);
    setMatchCase(nextCase);
    setWholeWord(nextWholeWord);
    editor.commands.setQuery(nextQuery, {
      matchCase: nextCase,
      wholeWord: nextWholeWord,
    });
  };

  const handleNext = () => {
    if (snapshot.matches.length === 0) return;
    editor.commands.next();
  };

  const handlePrevious = () => {
    if (snapshot.matches.length === 0) return;
    editor.commands.previous();
  };

  const handleReplaceCurrent = () => {
    if (!canReplace || !editor.isEditable || snapshot.matches.length === 0) return;
    editor.commands.replaceCurrent(replacement);
  };

  const handleReplaceAll = () => {
    if (!canReplace || !editor.isEditable || snapshot.matches.length === 0) return;
    const ok = editor.commands.replaceAll(replacement);
    if (!ok) return;
    const count = getFindReplaceState(editor.state).lastReplacedCount;
    toast(`Replaced ${count} ${count === 1 ? "match" : "matches"}`, {
      action: {
        label: "Undo",
        onClick: () => {
          editor.chain().focus().undo().run();
        },
      },
    });
  };

  const matchCount = snapshot.matches.length;
  const counterLabel =
    matchCount > 0
      ? `${snapshot.activeIndex + 1} of ${matchCount}${snapshot.capped ? "+" : ""}`
      : query
        ? "0 of 0"
        : "";
  const showReplaceRow = canReplace && replaceExpanded;

  return (
    <div
      data-note-find-panel
      data-note-find-open={open ? "true" : undefined}
      data-state={state}
      role="search"
      aria-label="Find and replace"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
      className="sl-find-panel border-b border-border bg-card/98 px-2 py-1.5 backdrop-blur-sm"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <div className="flex min-w-[11rem] flex-1 items-center gap-1">
            {canReplace && (
              <AppTooltip label={replaceExpanded ? "Hide replace" : "Show replace"}>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onReplaceExpandedChange(!replaceExpanded)}
                  aria-label={replaceExpanded ? "Hide replace" : "Show replace"}
                  aria-expanded={replaceExpanded}
                  className="grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground md:min-h-8 md:min-w-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
                >
                  {replaceExpanded ? (
                    <ChevronDown className="h-4 w-4" aria-hidden />
                  ) : (
                    <ChevronRight className="h-4 w-4" aria-hidden />
                  )}
                </button>
              </AppTooltip>
            )}

            <div className="relative flex min-w-0 flex-1 items-center rounded-md border border-input bg-background focus-within:ring-1 focus-within:ring-ring">
              <input
                ref={findInputRef}
                type="text"
                value={query}
                onChange={(event) => updateSearch(event.target.value, matchCase, wholeWord)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (event.shiftKey) handlePrevious();
                    else handleNext();
                  }
                }}
                placeholder="Find in note…"
                aria-label="Find in note"
                className="h-10 min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none md:h-8"
              />
              {counterLabel && (
                <span
                  className={cn(
                    "shrink-0 pr-2 text-xs tabular-nums",
                    matchCount === 0 ? "text-destructive" : "text-muted-foreground",
                  )}
                  title={
                    snapshot.capped
                      ? `Highlighting first ${MAX_FIND_HIGHLIGHTS.toLocaleString()} matches`
                      : undefined
                  }
                >
                  {counterLabel}
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <AppTooltip label="Match case">
              <button
                type="button"
                aria-label="Match case"
                aria-pressed={matchCase}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => updateSearch(query, !matchCase, wholeWord)}
                className={cn(
                  "grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-md transition-colors md:min-h-8 md:min-w-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11",
                  matchCase
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                <CaseSensitive className="h-4 w-4" aria-hidden />
              </button>
            </AppTooltip>

            <AppTooltip label="Whole word">
              <button
                type="button"
                aria-label="Whole word"
                aria-pressed={wholeWord}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => updateSearch(query, matchCase, !wholeWord)}
                className={cn(
                  "grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-md transition-colors md:min-h-8 md:min-w-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11",
                  wholeWord
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                <WholeWord className="h-4 w-4" aria-hidden />
              </button>
            </AppTooltip>

            <AppTooltip label="Previous match (Shift+Enter)">
              <button
                type="button"
                aria-label="Previous match"
                disabled={matchCount === 0}
                onMouseDown={(event) => event.preventDefault()}
                onClick={handlePrevious}
                className="grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 md:min-h-8 md:min-w-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
              >
                <ChevronUp className="h-4 w-4" aria-hidden />
              </button>
            </AppTooltip>

            <AppTooltip label="Next match (Enter)">
              <button
                type="button"
                aria-label="Next match"
                disabled={matchCount === 0}
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleNext}
                className="grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 md:min-h-8 md:min-w-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
              >
                <ChevronDown className="h-4 w-4" aria-hidden />
              </button>
            </AppTooltip>

            <AppTooltip label="Close (Esc)">
              <button
                type="button"
                aria-label="Close find and replace"
                onMouseDown={(event) => event.preventDefault()}
                onClick={onClose}
                className="grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground md:min-h-8 md:min-w-8 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </AppTooltip>
          </div>
        </div>

        {showReplaceRow && (
          <div className="flex flex-wrap items-center gap-1.5 pl-0 md:pl-9">
            <input
              type="text"
              value={replacement}
              onChange={(event) => setReplacement(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  handleReplaceCurrent();
                }
              }}
              placeholder="Replace with…"
              aria-label="Replace with"
              className="h-10 min-w-[10rem] flex-1 rounded-md border border-input bg-background px-2.5 text-sm outline-none focus:ring-1 focus:ring-ring md:h-8"
            />
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={matchCount === 0}
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleReplaceCurrent}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-border bg-background px-3 text-xs font-medium hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40 md:min-h-8 [@media(pointer:coarse)]:min-h-11"
              >
                Replace
              </button>
              <button
                type="button"
                disabled={matchCount === 0}
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleReplaceAll}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40 md:min-h-8 [@media(pointer:coarse)]:min-h-11"
              >
                Replace all
              </button>
            </div>
          </div>
        )}

        <span className="sr-only" aria-live="polite">
          {snapshot.capped
            ? `Showing first ${MAX_FIND_HIGHLIGHTS.toLocaleString()} matches. ${counterLabel}.`
            : counterLabel}
        </span>
      </div>
    </div>
  );
}
