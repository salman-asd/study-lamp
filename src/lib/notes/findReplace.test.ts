import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema, type Extension } from "@tiptap/core";
import { history, undo } from "@tiptap/pm/history";
import { EditorState, TextSelection, type Plugin, type Transaction } from "@tiptap/pm/state";
import { DecorationSet } from "@tiptap/pm/view";

import { createNoteExtensions } from "./editorExtensions";
import {
  FIND_DEBOUNCE_MS,
  FIND_REPLACE_PLUGIN_KEY,
  FindReplace,
  MAX_FIND_HIGHLIGHTS,
  findMatchesInDoc,
  getFindReplaceState,
  type FindOptions,
} from "./findReplace";

interface TestHarness {
  state: EditorState;
  editable: boolean;
  setQuery: (query: string, options?: Partial<FindOptions>) => boolean;
  next: () => boolean;
  previous: () => boolean;
  replaceCurrent: (replacement: string) => boolean;
  replaceAll: (replacement: string) => boolean;
  clear: () => boolean;
  undo: () => boolean;
  dispatch: (tr: Transaction) => void;
  decorations: () => ReturnType<DecorationSet["find"]>;
  storage: { lastReplacedCount: number };
}

function makeFindHarness(docJson: unknown, editable = true): TestHarness {
  const schema = getSchema(createNoteExtensions());
  const storage = { lastReplacedCount: 0 };
  const addPlugins = (FindReplace as Extension).config.addProseMirrorPlugins as (
    this: { editor: unknown; options: unknown; storage: typeof storage },
  ) => Plugin[];
  const findPlugins = addPlugins.call({ editor: null, options: {}, storage });

  const addCommands = (FindReplace as Extension).config.addCommands as (
    this: { editor: unknown; options: unknown; storage: typeof storage },
  ) => Record<
    string,
    (...args: unknown[]) => (ctx: {
      editor: { isEditable: boolean };
      state: EditorState;
      tr: Transaction;
      dispatch?: (tr: Transaction) => void;
    }) => boolean
  >;
  const rawCommands = addCommands.call({ editor: null, options: {}, storage });

  const doc = schema.nodeFromJSON(docJson);
  const harness: TestHarness = {
    state: EditorState.create({
      doc,
      schema,
      plugins: [history(), ...findPlugins],
    }),
    editable,
    storage,
    dispatch(tr: Transaction) {
      harness.state = harness.state.apply(tr);
    },
    setQuery(query: string, options?: Partial<FindOptions>) {
      return rawCommands.setQuery(query, options)({
        editor: { isEditable: harness.editable },
        state: harness.state,
        tr: harness.state.tr,
        dispatch: harness.dispatch,
      });
    },
    next() {
      return rawCommands.next()({
        editor: { isEditable: harness.editable },
        state: harness.state,
        tr: harness.state.tr,
        dispatch: harness.dispatch,
      });
    },
    previous() {
      return rawCommands.previous()({
        editor: { isEditable: harness.editable },
        state: harness.state,
        tr: harness.state.tr,
        dispatch: harness.dispatch,
      });
    },
    replaceCurrent(replacement: string) {
      return rawCommands.replaceCurrent(replacement)({
        editor: { isEditable: harness.editable },
        state: harness.state,
        tr: harness.state.tr,
        dispatch: harness.dispatch,
      });
    },
    replaceAll(replacement: string) {
      return rawCommands.replaceAll(replacement)({
        editor: { isEditable: harness.editable },
        state: harness.state,
        tr: harness.state.tr,
        dispatch: harness.dispatch,
      });
    },
    clear() {
      return rawCommands.clear()({
        editor: { isEditable: harness.editable },
        state: harness.state,
        tr: harness.state.tr,
        dispatch: harness.dispatch,
      });
    },
    undo() {
      return undo(harness.state, harness.dispatch);
    },
    decorations() {
      const decoSet = FIND_REPLACE_PLUGIN_KEY.getState(harness.state)?.decorations ?? DecorationSet.empty;
      return decoSet.find();
    },
  };

  return harness;
}

describe("findReplace engine", () => {
  const schema = getSchema(createNoteExtensions());

  it("finds matches spanning split marks (bold, italic, link) with decorations and without changing text selection", () => {
    const h = makeFindHarness({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "he" },
            { type: "text", text: "ll", marks: [{ type: "bold" }] },
            {
              type: "text",
              text: "o world",
              marks: [{ type: "link", attrs: { href: "https://example.com" } }],
            },
          ],
        },
      ],
    });
    h.dispatch(h.state.tr.setSelection(TextSelection.create(h.state.doc, 1)));
    h.setQuery("hello");

    const snap = getFindReplaceState(h.state);
    assert.equal(snap.matches.length, 1);
    assert.equal(snap.activeIndex, 0);
    assert.equal(h.state.doc.textBetween(snap.matches[0].from, snap.matches[0].to), "hello");
    assert.equal(h.state.selection.from, 1);
    assert.equal(h.state.selection.to, 1);
    const decos = h.decorations();
    assert.equal(decos.length, 1);
    assert.match(
      String((decos[0] as unknown as { type?: { attrs?: { class?: string } } }).type?.attrs?.class),
      /sl-find-match-active/,
    );
  });

  it("handles Bengali conjuncts and NFC/NFD equivalence with accurate position mapping", () => {
    const nfdRha = "\u09A1\u09BC"; // ড + ়
    const nfcRha = "\u09DC"; // ড়
    const conjunct = "\u0995\u09CD\u09B7"; // ক্ষ
    const h = makeFindHarness({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: `পা${nfdRha} এবং ${conjunct}মতা` }],
        },
      ],
    });

    // Search NFC ড় against NFD ড+় in doc.
    h.setQuery(nfcRha);
    let snap = getFindReplaceState(h.state);
    assert.equal(snap.matches.length, 1);
    assert.equal(h.state.doc.textBetween(snap.matches[0].from, snap.matches[0].to), nfdRha);

    // Whole word treats combining marks (virama \u09CD, vowel signs) as word characters.
    h.setQuery("\u0995", { wholeWord: true });
    snap = getFindReplaceState(h.state);
    assert.equal(snap.matches.length, 0);

    h.setQuery(`${conjunct}মতা`, { wholeWord: true });
    snap = getFindReplaceState(h.state);
    assert.equal(snap.matches.length, 1);

    h.setQuery(conjunct, { wholeWord: false });
    snap = getFindReplaceState(h.state);
    assert.equal(snap.matches.length, 1);
  });

  it("supports matchCase and wholeWord options", () => {
    const h = makeFindHarness({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Cat catalog CAT cat-nap 2cat" }],
        },
      ],
    });

    h.setQuery("cat", { matchCase: false, wholeWord: false });
    assert.equal(getFindReplaceState(h.state).matches.length, 5);

    h.setQuery("cat", { matchCase: true, wholeWord: false });
    assert.equal(getFindReplaceState(h.state).matches.length, 3);

    h.setQuery("cat", { matchCase: false, wholeWord: true });
    assert.equal(getFindReplaceState(h.state).matches.length, 3);

    h.setQuery("cat", { matchCase: true, wholeWord: true });
    assert.equal(getFindReplaceState(h.state).matches.length, 1);
  });

  it("searches headings, lists, tables, toggles, callouts, and code blocks", () => {
    const h = makeFindHarness({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Target heading" }] },
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "target list" }] }] }],
        },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Target cell" }] }] },
              ],
            },
          ],
        },
        {
          type: "details",
          attrs: { open: false },
          content: [
            { type: "detailsSummary", content: [{ type: "text", text: "Target toggle" }] },
            { type: "detailsContent", content: [{ type: "paragraph", content: [{ type: "text", text: "Target inside toggle" }] }] },
          ],
        },
        {
          type: "callout",
          attrs: { tone: "info", emoji: "💡" },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Target callout" }] }],
        },
        {
          type: "codeBlock",
          content: [{ type: "text", text: "const target = 1;" }],
        },
      ],
    });

    h.setQuery("target");
    const snap = getFindReplaceState(h.state);
    assert.equal(snap.matches.length, 7);

    assert.equal(snap.activeIndex, 0);
    h.next();
    assert.equal(getFindReplaceState(h.state).activeIndex, 1);
    h.previous();
    assert.equal(getFindReplaceState(h.state).activeIndex, 0);
    h.previous();
    assert.equal(getFindReplaceState(h.state).activeIndex, 6);
  });

  it("handles adjacent matches, empty replacement, replacement containing query, and preserves start marks", () => {
    const h = makeFindHarness({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "aaaa " },
            { type: "text", text: "fo", marks: [{ type: "bold" }] },
            { type: "text", text: "o bar foo" },
          ],
        },
      ],
    });

    h.setQuery("aa");
    assert.equal(getFindReplaceState(h.state).matches.length, 2);

    h.setQuery("foo");
    assert.equal(getFindReplaceState(h.state).matches.length, 2);
    h.replaceCurrent("foobar");
    assert.equal(h.state.doc.textContent, "aaaa foobar bar foo");
    assert.equal(getFindReplaceState(h.state).activeIndex, 1);

    const para = h.state.doc.toJSON().content?.[0] as {
      content?: Array<{ text?: string; marks?: Array<{ type: string }> }>;
    };
    const foobarNode = para.content?.find((node) => node.text === "foobar");
    assert.ok(foobarNode?.marks?.some((m) => m.type === "bold"));

    h.setQuery("bar ");
    h.replaceAll("");
    assert.equal(h.state.doc.textContent, "aaaa foofoo");
  });

  it("runs replaceAll from the end in one transaction so one Undo reverts everything", () => {
    const h = makeFindHarness({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "one alpha two alpha" }] },
        {
          type: "codeBlock",
          content: [{ type: "text", text: "let alpha = alpha + 1;" }],
        },
      ],
    });

    h.setQuery("alpha");
    assert.equal(getFindReplaceState(h.state).matches.length, 4);
    const ok = h.replaceAll("beta");
    assert.equal(ok, true);
    assert.equal(getFindReplaceState(h.state).lastReplacedCount, 4);
    assert.equal(h.storage.lastReplacedCount, 4);
    assert.match(h.state.doc.textContent, /one beta two beta/);
    assert.match(h.state.doc.textContent, /let beta = beta \+ 1;/);

    assert.equal(h.undo(), true);
    assert.match(h.state.doc.textContent, /one alpha two alpha/);
    assert.match(h.state.doc.textContent, /let alpha = alpha \+ 1;/);
  });

  it("refuses replacing when the editor is not editable, and supports clear", () => {
    const h = makeFindHarness(
      {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "hello hello" }] }],
      },
      false,
    );

    h.setQuery("hello");
    assert.equal(getFindReplaceState(h.state).matches.length, 2);
    assert.equal(h.replaceCurrent("hi"), false);
    assert.equal(h.replaceAll("hi"), false);
    assert.equal(h.state.doc.textContent, "hello hello");

    h.clear();
    const cleared = getFindReplaceState(h.state);
    assert.equal(cleared.query, "");
    assert.equal(cleared.matches.length, 0);
    assert.equal(cleared.activeIndex, -1);
    assert.equal(h.decorations().length, 0);
  });

  it("caps highlights at 2,000 and marks capped=true when more matches exist", () => {
    const text = "x ".repeat(2050);
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    });
    const result = findMatchesInDoc(doc, "x");
    assert.equal(result.matches.length, MAX_FIND_HIGHLIGHTS);
    assert.equal(result.capped, true);
  });

  it("recomputes matches after edits debounced 150 ms via the plugin view hook", async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = globalThis;
    try {
      const h = makeFindHarness({
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "cat" }] }],
      });
      const findPlugin = h.state.plugins.find((p) => p.spec.key === FIND_REPLACE_PLUGIN_KEY)!;
      const fakeView = {
        get state() {
          return h.state;
        },
        isDestroyed: false,
        dispatch(tr: Transaction) {
          h.dispatch(tr);
        },
      };
      const viewLifecycle = findPlugin.spec.view!(fakeView as never);

      h.setQuery("cat");
      assert.equal(getFindReplaceState(h.state).matches.length, 1);

      const prevState = h.state;
      const endPos = h.state.doc.content.size - 1;
      h.dispatch(h.state.tr.insertText(" cat", endPos));
      viewLifecycle.update!(fakeView as never, prevState);

      await new Promise((resolve) => setTimeout(resolve, FIND_DEBOUNCE_MS + 60));
      assert.equal(getFindReplaceState(h.state).matches.length, 2);
      viewLifecycle.destroy?.();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
