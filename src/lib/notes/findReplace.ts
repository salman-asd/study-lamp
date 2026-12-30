import { Extension } from "@tiptap/core";
import type { Mark, Node as PMNode } from "@tiptap/pm/model";
import { EditorState, Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const MAX_FIND_HIGHLIGHTS = 2000;
export const FIND_DEBOUNCE_MS = 150;

export interface FindOptions {
  matchCase: boolean;
  wholeWord: boolean;
}

export interface FindMatch {
  from: number;
  to: number;
}

export interface FindReplaceSnapshot {
  query: string;
  options: FindOptions;
  matches: FindMatch[];
  activeIndex: number;
  capped: boolean;
  lastReplacedCount: number;
}

interface FindPluginState extends FindReplaceSnapshot {
  decorations: DecorationSet;
}

type FindMeta =
  | { type: "setQuery"; query: string; options?: Partial<FindOptions> }
  | { type: "setActiveIndex"; activeIndex: number }
  | { type: "replaceDone"; activeIndex: number; lastReplacedCount?: number }
  | { type: "recompute" }
  | { type: "clear" };

export const FIND_REPLACE_PLUGIN_KEY = new PluginKey<FindPluginState>("findReplace");

const DEFAULT_OPTIONS: FindOptions = {
  matchCase: false,
  wholeWord: false,
};

const WORD_CHAR_RE = /[\p{L}\p{M}\p{N}]/u;

/**
 * Extracts raw text and parallel ProseMirror positions for one textblock.
 * Inline non-text atoms (e.g. hardBreak) emit U+FFFC separators so matches
 * never glue across line breaks.
 */
function extractTextblockWithPositions(block: PMNode, blockStartPos: number): {
  rawText: string;
  pmPositions: number[];
} {
  let rawText = "";
  const pmPositions: number[] = [];

  block.forEach((child, offset) => {
    const childStart = blockStartPos + offset;
    if (child.isText && child.text) {
      rawText += child.text;
      for (let i = 0; i < child.text.length; i += 1) {
        pmPositions.push(childStart + i);
      }
    } else {
      rawText += "\uFFFC";
      for (let i = 0; i < child.nodeSize; i += 1) {
        pmPositions.push(childStart + i);
      }
    }
  });

  return { rawText, pmPositions };
}

interface NormalizedSearchBuffer {
  nfcText: string;
  searchText: string;
  foldToNfcStart: number[];
  foldToNfcEnd: number[];
  nfcToRawStart: number[];
  nfcToRawEnd: number[];
}

/**
 * Normalizes `rawText` to NFC and (when `!matchCase`) lowercase while preserving
 * exact UTF-16 index mappings back to `rawText`.
 */
function buildSearchBuffer(rawText: string, matchCase: boolean): NormalizedSearchBuffer {
  // Fast path when rawText is already NFC.
  const fullNfc = rawText.normalize("NFC");
  let nfcText = "";
  const nfcToRawStart: number[] = [];
  const nfcToRawEnd: number[] = [];

  if (fullNfc === rawText) {
    nfcText = rawText;
    for (let i = 0; i < rawText.length; i += 1) {
      nfcToRawStart.push(i);
      nfcToRawEnd.push(i + 1);
    }
  } else {
    // Split into minimal clusters where NFC actually composes or reorders.
    let cluster = "";
    let clusterRawStart = 0;
    let clusterRawEnd = 0;

    const flushCluster = () => {
      if (!cluster) return;
      const normalized = cluster.normalize("NFC");
      nfcText += normalized;
      for (let i = 0; i < normalized.length; i += 1) {
        nfcToRawStart.push(clusterRawStart);
        nfcToRawEnd.push(clusterRawEnd);
      }
      cluster = "";
    };

    let idx = 0;
    while (idx < rawText.length) {
      const cp = rawText.codePointAt(idx)!;
      const cpLen = cp > 0xffff ? 2 : 1;
      const ch = rawText.slice(idx, idx + cpLen);

      if (!cluster) {
        cluster = ch;
        clusterRawStart = idx;
        clusterRawEnd = idx + cpLen;
      } else {
        const merged = (cluster + ch).normalize("NFC");
        const separate = cluster.normalize("NFC") + ch.normalize("NFC");
        if (merged !== separate) {
          cluster += ch;
          clusterRawEnd = idx + cpLen;
        } else {
          flushCluster();
          cluster = ch;
          clusterRawStart = idx;
          clusterRawEnd = idx + cpLen;
        }
      }
      idx += cpLen;
    }
    flushCluster();
  }

  if (matchCase) {
    const foldToNfcStart: number[] = [];
    const foldToNfcEnd: number[] = [];
    for (let i = 0; i < nfcText.length; i += 1) {
      foldToNfcStart.push(i);
      foldToNfcEnd.push(i + 1);
    }
    return {
      nfcText,
      searchText: nfcText,
      foldToNfcStart,
      foldToNfcEnd,
      nfcToRawStart,
      nfcToRawEnd,
    };
  }

  let searchText = "";
  const foldToNfcStart: number[] = [];
  const foldToNfcEnd: number[] = [];
  let idx = 0;
  while (idx < nfcText.length) {
    const cp = nfcText.codePointAt(idx)!;
    const cpLen = cp > 0xffff ? 2 : 1;
    const ch = nfcText.slice(idx, idx + cpLen);
    const folded = ch.toLowerCase();
    searchText += folded;
    for (let k = 0; k < folded.length; k += 1) {
      foldToNfcStart.push(idx);
      foldToNfcEnd.push(idx + cpLen);
    }
    idx += cpLen;
  }

  return {
    nfcText,
    searchText,
    foldToNfcStart,
    foldToNfcEnd,
    nfcToRawStart,
    nfcToRawEnd,
  };
}

function codePointBefore(str: string, index: number): string | null {
  if (index <= 0) return null;
  const prevUnit = str.charCodeAt(index - 1);
  if (prevUnit >= 0xdc00 && prevUnit <= 0xdfff && index >= 2) {
    const highUnit = str.charCodeAt(index - 2);
    if (highUnit >= 0xd800 && highUnit <= 0xdbff) {
      return str.slice(index - 2, index);
    }
  }
  return str.slice(index - 1, index);
}

function codePointAtPos(str: string, index: number): string | null {
  if (index >= str.length) return null;
  const cp = str.codePointAt(index)!;
  return str.slice(index, index + (cp > 0xffff ? 2 : 1));
}

function isWholeWordBoundary(nfcText: string, nfcStart: number, nfcEnd: number): boolean {
  const before = codePointBefore(nfcText, nfcStart);
  if (before && WORD_CHAR_RE.test(before)) return false;
  const after = codePointAtPos(nfcText, nfcEnd);
  if (after && WORD_CHAR_RE.test(after)) return false;
  return true;
}

/**
 * Searches all textblocks in `doc` and returns ProseMirror position ranges.
 * Caps collected matches at `maxMatches` and reports `capped: true` when more exist.
 */
export function findMatchesInDoc(
  doc: PMNode,
  rawQuery: string,
  options: FindOptions = DEFAULT_OPTIONS,
  maxMatches: number = MAX_FIND_HIGHLIGHTS,
): { matches: FindMatch[]; capped: boolean } {
  const normalizedQuery = rawQuery.normalize("NFC");
  if (!normalizedQuery) return { matches: [], capped: false };

  const needle = options.matchCase ? normalizedQuery : normalizedQuery.toLowerCase();
  if (!needle) return { matches: [], capped: false };

  const matches: FindMatch[] = [];
  let capped = false;

  doc.descendants((node, pos) => {
    if (capped) return false;
    if (!node.isTextblock) return true;
    if (node.content.size === 0) return false;

    const { rawText, pmPositions } = extractTextblockWithPositions(node, pos + 1);
    if (!rawText) return false;

    const buffer = buildSearchBuffer(rawText, options.matchCase);
    let cursor = 0;

    while (cursor <= buffer.searchText.length - needle.length) {
      const idx = buffer.searchText.indexOf(needle, cursor);
      if (idx === -1) break;

      const foldEnd = idx + needle.length;
      const nfcStart = buffer.foldToNfcStart[idx];
      const nfcEnd = buffer.foldToNfcEnd[foldEnd - 1];

      if (!options.wholeWord || isWholeWordBoundary(buffer.nfcText, nfcStart, nfcEnd)) {
        const rawStart = buffer.nfcToRawStart[nfcStart];
        const rawEnd = buffer.nfcToRawEnd[nfcEnd - 1];
        const from = pmPositions[rawStart];
        const to = pmPositions[rawEnd - 1] + 1;

        if (matches.length >= maxMatches) {
          capped = true;
          return false;
        }
        matches.push({ from, to });
        cursor = foldEnd;
      } else {
        // Advance by one code unit to avoid missing an adjacent word-aligned match.
        cursor = idx + 1;
      }
    }

    return false;
  });

  return { matches, capped };
}

function buildDecorations(doc: PMNode, matches: FindMatch[], activeIndex: number): DecorationSet {
  if (matches.length === 0) return DecorationSet.empty;
  const decorations = matches.map((match, index) =>
    Decoration.inline(match.from, match.to, {
      class: index === activeIndex ? "sl-find-match sl-find-match-active" : "sl-find-match",
    }),
  );
  return DecorationSet.create(doc, decorations);
}

function pickInitialActiveIndex(matches: FindMatch[], anchorPos: number): number {
  if (matches.length === 0) return -1;
  const found = matches.findIndex((match) => match.from >= anchorPos);
  return found >= 0 ? found : 0;
}

/**
 * Replaces a single match range in `tr` while preserving the marks present
 * at the start of the match (filtered by what the enclosing parent permits).
 */
function applyMatchReplacement(
  tr: Transaction,
  from: number,
  to: number,
  replacement: string,
): void {
  if (replacement === "") {
    tr.delete(from, to);
    return;
  }
  const $from = tr.doc.resolve(from);
  const startMarks: readonly Mark[] = $from.nodeAfter ? $from.nodeAfter.marks : $from.marks();
  const validMarks = startMarks.filter((mark) => $from.parent.type.allowsMarkType(mark.type));
  const textNode = tr.doc.type.schema.text(replacement, validMarks);
  tr.replaceWith(from, to, textNode);
}

export function getFindReplaceState(state: EditorState): FindReplaceSnapshot {
  const pluginState = FIND_REPLACE_PLUGIN_KEY.getState(state);
  if (!pluginState) {
    return {
      query: "",
      options: DEFAULT_OPTIONS,
      matches: [],
      activeIndex: -1,
      capped: false,
      lastReplacedCount: 0,
    };
  }
  return {
    query: pluginState.query,
    options: pluginState.options,
    matches: pluginState.matches,
    activeIndex: pluginState.activeIndex,
    capped: pluginState.capped,
    lastReplacedCount: pluginState.lastReplacedCount,
  };
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    findReplace: {
      setQuery: (query: string, options?: Partial<FindOptions>) => ReturnType;
      next: () => ReturnType;
      previous: () => ReturnType;
      replaceCurrent: (replacement: string) => ReturnType;
      replaceAll: (replacement: string) => ReturnType;
      clear: () => ReturnType;
    };
  }
}

export const FindReplace = Extension.create({
  name: "findReplace",

  addStorage() {
    return {
      lastReplacedCount: 0,
    };
  },

  addCommands() {
    return {
      setQuery:
        (query: string, options?: Partial<FindOptions>) =>
        ({ state, tr, dispatch }) => {
          if (dispatch) {
            dispatch(
              tr.setMeta(FIND_REPLACE_PLUGIN_KEY, {
                type: "setQuery",
                query,
                options,
              } satisfies FindMeta),
            );
          }
          return true;
        },

      next:
        () =>
        ({ state, tr, dispatch }) => {
          const pluginState = FIND_REPLACE_PLUGIN_KEY.getState(state);
          if (!pluginState || pluginState.matches.length === 0) return false;
          const nextIndex =
            pluginState.activeIndex < 0
              ? 0
              : (pluginState.activeIndex + 1) % pluginState.matches.length;
          if (dispatch) {
            dispatch(
              tr.setMeta(FIND_REPLACE_PLUGIN_KEY, {
                type: "setActiveIndex",
                activeIndex: nextIndex,
              } satisfies FindMeta),
            );
          }
          return true;
        },

      previous:
        () =>
        ({ state, tr, dispatch }) => {
          const pluginState = FIND_REPLACE_PLUGIN_KEY.getState(state);
          if (!pluginState || pluginState.matches.length === 0) return false;
          const count = pluginState.matches.length;
          const prevIndex =
            pluginState.activeIndex <= 0 ? count - 1 : pluginState.activeIndex - 1;
          if (dispatch) {
            dispatch(
              tr.setMeta(FIND_REPLACE_PLUGIN_KEY, {
                type: "setActiveIndex",
                activeIndex: prevIndex,
              } satisfies FindMeta),
            );
          }
          return true;
        },

      replaceCurrent:
        (replacement: string) =>
        ({ editor, state, tr, dispatch }) => {
          if (!editor.isEditable) return false;
          const pluginState = FIND_REPLACE_PLUGIN_KEY.getState(state);
          if (!pluginState || pluginState.matches.length === 0) return false;
          const currentIndex = pluginState.activeIndex >= 0 ? pluginState.activeIndex : 0;
          const match = pluginState.matches[currentIndex];
          if (!match) return false;

          if (dispatch) {
            applyMatchReplacement(tr, match.from, match.to, replacement);
            const replacedEnd = match.from + replacement.length;
            const { matches: nextMatches } = findMatchesInDoc(
              tr.doc,
              pluginState.query,
              pluginState.options,
            );
            let nextIndex = -1;
            if (nextMatches.length > 0) {
              const after = nextMatches.findIndex((item) => item.from >= replacedEnd);
              nextIndex = after >= 0 ? after : 0;
            }
            tr.setMeta(FIND_REPLACE_PLUGIN_KEY, {
              type: "replaceDone",
              activeIndex: nextIndex,
              lastReplacedCount: 1,
            } satisfies FindMeta);
            dispatch(tr);
          }
          return true;
        },

      replaceAll:
        (replacement: string) =>
        ({ editor, state, tr, dispatch }) => {
          if (!editor.isEditable) return false;
          const pluginState = FIND_REPLACE_PLUGIN_KEY.getState(state);
          if (!pluginState || !pluginState.query) return false;
          const { matches } = findMatchesInDoc(
            state.doc,
            pluginState.query,
            pluginState.options,
            Infinity,
          );
          if (matches.length === 0) return false;

          if (dispatch) {
            for (let i = matches.length - 1; i >= 0; i -= 1) {
              const match = matches[i];
              applyMatchReplacement(tr, match.from, match.to, replacement);
            }
            tr.setMeta(FIND_REPLACE_PLUGIN_KEY, {
              type: "replaceDone",
              activeIndex: -1,
              lastReplacedCount: matches.length,
            } satisfies FindMeta);
            dispatch(tr);
          }
          return true;
        },

      clear:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) {
            dispatch(
              tr.setMeta(FIND_REPLACE_PLUGIN_KEY, {
                type: "clear",
              } satisfies FindMeta),
            );
          }
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    const extensionStorage = this.storage as { lastReplacedCount: number };

    return [
      new Plugin<FindPluginState>({
        key: FIND_REPLACE_PLUGIN_KEY,
        state: {
          init: () => ({
            query: "",
            options: DEFAULT_OPTIONS,
            matches: [],
            activeIndex: -1,
            capped: false,
            lastReplacedCount: 0,
            decorations: DecorationSet.empty,
          }),
          apply: (tr, prev, _oldState, newState) => {
            const meta = tr.getMeta(FIND_REPLACE_PLUGIN_KEY) as FindMeta | undefined;

            if (meta?.type === "clear") {
              extensionStorage.lastReplacedCount = 0;
              return {
                query: "",
                options: prev.options,
                matches: [],
                activeIndex: -1,
                capped: false,
                lastReplacedCount: 0,
                decorations: DecorationSet.empty,
              };
            }

            if (meta?.type === "setQuery") {
              const nextOptions: FindOptions = {
                ...prev.options,
                ...meta.options,
              };
              const { matches, capped } = findMatchesInDoc(newState.doc, meta.query, nextOptions);
              const anchorPos =
                prev.query && prev.activeIndex >= 0 && prev.matches[prev.activeIndex]
                  ? prev.matches[prev.activeIndex].from
                  : newState.selection.from;
              const activeIndex = pickInitialActiveIndex(matches, anchorPos);
              return {
                query: meta.query,
                options: nextOptions,
                matches,
                activeIndex,
                capped,
                lastReplacedCount: 0,
                decorations: buildDecorations(newState.doc, matches, activeIndex),
              };
            }

            if (meta?.type === "setActiveIndex") {
              const activeIndex =
                prev.matches.length === 0
                  ? -1
                  : ((meta.activeIndex % prev.matches.length) + prev.matches.length) %
                    prev.matches.length;
              return {
                ...prev,
                activeIndex,
                decorations: buildDecorations(newState.doc, prev.matches, activeIndex),
              };
            }

            if (meta?.type === "replaceDone") {
              const { matches, capped } = findMatchesInDoc(newState.doc, prev.query, prev.options);
              const activeIndex =
                matches.length === 0
                  ? -1
                  : Math.min(Math.max(0, meta.activeIndex), matches.length - 1);
              const lastReplacedCount = meta.lastReplacedCount ?? 0;
              extensionStorage.lastReplacedCount = lastReplacedCount;
              return {
                ...prev,
                matches,
                activeIndex,
                capped,
                lastReplacedCount,
                decorations: buildDecorations(newState.doc, matches, activeIndex),
              };
            }

            if (meta?.type === "recompute") {
              if (!prev.query) {
                return {
                  ...prev,
                  matches: [],
                  activeIndex: -1,
                  capped: false,
                  decorations: DecorationSet.empty,
                };
              }
              const { matches, capped } = findMatchesInDoc(newState.doc, prev.query, prev.options);
              const prevFrom =
                prev.activeIndex >= 0 && prev.matches[prev.activeIndex]
                  ? prev.matches[prev.activeIndex].from
                  : newState.selection.from;
              const activeIndex = pickInitialActiveIndex(matches, prevFrom);
              return {
                ...prev,
                matches,
                activeIndex,
                capped,
                decorations: buildDecorations(newState.doc, matches, activeIndex),
              };
            }

            if (tr.docChanged) {
              if (!prev.query) return prev;
              const mappedMatches = prev.matches
                .map((match) => ({
                  from: tr.mapping.map(match.from, 1),
                  to: tr.mapping.map(match.to, -1),
                }))
                .filter((match) => match.to > match.from);
              const activeIndex =
                mappedMatches.length === 0
                  ? -1
                  : Math.min(Math.max(0, prev.activeIndex), mappedMatches.length - 1);
              return {
                ...prev,
                matches: mappedMatches,
                activeIndex,
                decorations: prev.decorations.map(tr.mapping, newState.doc),
              };
            }

            return prev;
          },
        },
        props: {
          decorations(state) {
            return FIND_REPLACE_PLUGIN_KEY.getState(state)?.decorations ?? DecorationSet.empty;
          },
        },
        view(editorView) {
          let timer: number | undefined;
          return {
            update(view, prevState) {
              const curr = FIND_REPLACE_PLUGIN_KEY.getState(view.state);
              if (!curr || !curr.query) {
                if (timer !== undefined) {
                  window.clearTimeout(timer);
                  timer = undefined;
                }
                return;
              }
              if (view.state.doc.eq(prevState.doc)) return;
              // Recompute immediately only for replaceDone; regular edits debounce 150 ms.
              const prev = FIND_REPLACE_PLUGIN_KEY.getState(prevState);
              if (prev && curr.lastReplacedCount !== prev.lastReplacedCount && curr.lastReplacedCount > 0) {
                return;
              }
              if (timer !== undefined) window.clearTimeout(timer);
              timer = window.setTimeout(() => {
                timer = undefined;
                if (view.isDestroyed) return;
                view.dispatch(
                  view.state.tr.setMeta(FIND_REPLACE_PLUGIN_KEY, {
                    type: "recompute",
                  } satisfies FindMeta),
                );
              }, FIND_DEBOUNCE_MS);
            },
            destroy() {
              if (timer !== undefined) {
                window.clearTimeout(timer);
                timer = undefined;
              }
            },
          };
        },
      }),
    ];
  },
});
