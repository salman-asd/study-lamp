# Study Lamp — Roadmap v11.4 (Note: colours, custom colours, tables, reset, format painter, header label)

Companion to v11.3 (Note editor polish). v11.1, v11.2 and v11.3 stay valid. v11.4 only covers what you reported after testing v11.3 on 13 Dec 2026:

1. Text colour and highlight panels show boxes but **no colours**. You want **4 more boxes** and a **custom colour** for both text and highlight (names show on hover).
2. In a table you saw a **"+"** icon and it does nothing.
3. Tables: drag to adjust **row height and column width**, and options for **table and cell border colour and width**.
4. A **reset** button for text style and other things (my recommendation is applied below).
5. A **format painter** to copy a style from one place and apply it somewhere else.
6. Header label **"Stored in: Firebase (encrypted)"** should read like **"Stored encrypted"**.

No app code was changed to produce this file. Everything below was read from the uploaded zip (`src_1.zip`) and from `node_modules/@tiptap`. Nothing was run in a browser, so every **(verify)** item must be checked by eye. I tried to reproduce the table "+" problem with a headless editor in my sandbox; it failed because of a sandbox package-loading issue, so that one has a diagnostic step (P0) instead of a confirmed cause.

---

## 1. What I found (root causes)

| # | Finding | Evidence | What you see |
|---|---|---|---|
| **C1 (root cause)** | The colour tokens (`--note-c-red`, `--note-h-yellow`, …) are defined only on `.note-surface` in `note-editor.css`. The colour panels are Radix **Popovers**, and Radix renders popovers in a **portal on `<body>`**, outside `.note-surface`. There the variables do not exist, so `style={{ backgroundColor: "var(--note-c-red)" }}` is invalid and the box is transparent. | `note-editor.css` lines 28-51 (tokens inside `.note-surface`); `ui/popover.tsx` line 15 (`PopoverPrimitive.Portal`); `EditorToolbar.tsx` `ColorPopover` line ~401 | Empty boxes with working hover names. The same bug hits the **table cell colour** panel in `BlockToolbar.tsx`. Colours inside the page itself still work, because the page is inside `.note-surface`. |
| **C2** | Only 6 text colours and 6 highlight colours exist (+ a "None" button), in a 3-column grid. No custom colour, no hex, no recent colours. | `noteColors.ts`; `ColorPopover` | Not enough choice. |
| **C3** | The only "+" in the Note editor is `InsertPlusButton`. It appears on **any empty paragraph, including an empty table cell**, and works by typing `/` so the slash menu opens. The table strip itself has text buttons ("Row ↑", "Col →"), no "+". | `InsertPlusButton.tsx`; `BlockToolbar.tsx` | The "+" next to an empty cell is probably what you clicked. It depends on the slash-menu plugin picking up a programmatic `/`; the code reads fine on paper but I could not confirm why it fails in a cell. P5.1 replaces it with a menu that does not depend on that plugin, and adds the real table "+" handles (add row/column) you probably expected. |
| **C4** | Column width drag is already enabled (`Table.configure({ resizable: true })`, stored as `colwidth` on cells) but is blocked or invisible: CSS gives every cell `min-width: 6rem` while Tiptap's `cellMinWidth` is 25px, so a column cannot be dragged narrower than 6rem; the resize handle is only 4px wide. **Row height has no support at all** (no attribute, no drag). | `note-editor.css` table block; Tiptap `extension-table` (`cellMinWidth: 25`, `lastColumnResizable: true`) | "Cannot adjust width/height properly." |
| **C5** | No border options. Borders are fixed in CSS (`1px solid hsl(var(--border))`, plus a border on the wrapper). Table and cell nodes have no border attributes. | `note-editor.css` lines 283-310; `tableCells.ts` has only `backgroundColor` | Cannot change border colour or width. |
| **C6** | The table strip (`BlockToolbar`) is positioned once per render with `position: fixed` and is **not** updated on scroll. | `BlockToolbar.tsx` (no scroll listener) | When you scroll the editor, the strip stays behind or floats away from the table. |
| **C7** | No "clear formatting" in the Note editor (the older `RichTextEditor` has one: `unsetAllMarks().clearNodes()`, which is **not safe in tables**: `clearNodes` lifts content out of cells). No "reset" in the Appearance menu or table tools. | grep of `components/notes` | Nothing to undo a messy style quickly. |
| **C8** | No format painter. | grep | New. |
| **C9** | Header label is hard-coded: `Stored in: {Google Drive (encrypted) \| Firebase (encrypted)}`. | `PageEditor.tsx` line 852 | Names the vendor; you want a simple "Stored encrypted". |
| **C10 (security)** | Colour attributes are taken from pasted HTML as-is (`Color` and `Highlight` parse any inline colour string; `tableCells.ts` writes the stored `backgroundColor` into `style="background-color: …"`). A pasted value containing `;` could add extra CSS properties. | `editorExtensions.ts`; `tableCells.ts` line 16 | Not exploitable as script, but it should be an allow-list before custom colours are added. |

---

## 2. Decisions (FINAL for v11.4)

- **D65** Colour tokens live on `:root` and `.dark`, so every popover, menu and portal shows the same colours as the page.
- **D66** Each palette has **10** colours (6 existing + 4 new), a **Custom colour** field (colour wheel + hex) and **Recent colours** (last 8, per device). Names show on hover **and** in a label under the grid. Custom colours are fixed hex (same in light and dark) and show a contrast warning when they would be hard to read.
- **D67** Every colour stored in a note passes one allow-list (`sanitizeNoteColor`): `var(--note-c-*)`, `var(--note-h-*)`, `#rrggbb`, `rgb(r g b / a)`. Anything else is dropped on paste and on load.
- **D68** "Clear formatting" never uses `clearNodes()`. It removes marks (keeping links by default), alignment and heading level, and never breaks tables, lists, callouts or toggles. Every reset is **one undo step**, with a toast "Cleared · Undo".
- **D69** The format painter copies **text style** (marks), optionally **paragraph style** (heading level, alignment) and **cell style** (colour, borders). It never copies links, text or structure.
- **D70** Column width = `colwidth` (px) on cells (built in). Row height = a new `rowHeight` (px, minimum height) on the table row. Both can be dragged **and** typed (needed for phones).
- **D71** Borders: table preset (all, outer, rows, columns, none) + width 0-4 px + colour, with optional per-cell override. CSS switches to `border-collapse: collapse` so shared edges do not double.
- **D72** Header chip text: **"Stored encrypted"** with a lock icon. Where the page lives is available as a tooltip and, for Google Drive pages, a short "· Drive" suffix.

---

## 3. Steps at a glance

| Step | Title | Type | Risk | Depends on |
|---|---|---|---|---|
| P0 | Reproduce and confirm (manual, 15 min) | manual | none | none |
| **P1** | **Colour tokens to `:root` + real swatches (root-cause fix)** | code | low | P0 |
| P2 | 10 colours, custom colour, recent colours, safe colour parsing | code | low | P1 |
| P3 | Header label "Stored encrypted" | code | none | none |
| P4 | Reset: Clear formatting, Reset appearance, Reset table style | code | low | P2 |
| P5 | Tables: working "+", edge add-handles, widths, row height, borders, strip fixes | code | medium | P1, P2 |
| P6 | Format painter | code | medium | P2 |
| P7 | Tests, docs, manual checklist | code | low | all |

**Order:** P0 → P1 → P3 → P2 → P4 → P5 → P6 → P7. P1 alone fixes the blank boxes.

---

## 4. Global Rules block (paste once per session)

```
You are working in the existing Next.js 14 project Study Lamp (Firebase Auth + Firestore on the FREE Spark plan,
Tailwind CSS v4, Radix UI, sonner, Tiptap 3.35.2). Note code lives in src/components/notes, src/lib/notes and
src/app/note-editor.css. Server code uses the Firebase ADMIN SDK only.

Rules:
1. READ FIRST. Open every file under "Read first". Never invent paths or APIs. Search the repo and say so when
   something is missing.
2. Smallest change that satisfies the task. No unrelated refactors or reformatting. Keep each file's line endings.
3. Do NOT use Tailwind "prose" classes. Style editor content only through src/app/note-editor.css and CSS variables
   (hsl(var(--...))). No hard-coded white/gray surfaces.
4. Colours stored in notes pass sanitizeNoteColor (step P2). Never write a raw user string into a style attribute.
5. Note text stays encrypted; do not log note text, titles or keys.
6. Free-tier safe: no new reads on the hot path, at most one write per user action. Colour/painter/table changes
   are part of the normal debounced note save, not separate writes.
7. Every reset or bulk style action is ONE ProseMirror transaction (one undo step).
8. No `as any` on boundaries. Add unit tests for pure logic. Run `npx tsc --noEmit`, `npm run lint`, `npm test`.
   Report the real output. If something cannot be run, say so.
9. Anything marked (verify) depends on real browser behaviour. Say plainly that it was not verified if you could
   not open a browser.
10. End with: files changed / manual test steps / read-write cost / anything unsure / real command output.
```

---

## STEP P0 — Reproduce and confirm (manual, 15 minutes)

1. **Blank swatches:** open the text colour panel, right-click a blank box → Inspect. In DevTools "Computed", the `background-color` should be empty or `rgba(0,0,0,0)`. In the Styles pane the inline style shows `var(--note-c-red)` with a strike-through or "invalid at computed-value time". The popover element is a child of `<body>` (not of `.note-surface`). That confirms C1.
2. **The table "+" (C3):** test all three and write down what happens.
   - a. Empty line **outside** a table: click "+". Does the slash menu open?
   - b. Empty **table cell**: click "+". Does the menu open? Does `/` appear in the cell?
   - c. In the browser console look for errors when clicking.
   If (a) works and (b) does not, the cause is inside tables. If neither works, the cause is the programmatic `/`. Either way P5.1 replaces the mechanism.
3. **Table width:** in a table, try dragging the border between two columns. Note whether you can make a column narrower than about 96 px (6rem). Expected today: you cannot (C4).
4. Record the real Tiptap versions (`npm ls @tiptap/extension-table @tiptap/pm`): all should be 3.35.2.

---

## STEP P1 — Colour tokens to `:root` and real swatches (root-cause fix)

**Fixes:** C1. **Cost:** 0.

```
TASK P1 — make the colour swatches show their colours everywhere.
Read first: src/app/note-editor.css (token blocks around lines 20-60), src/components/notes/EditorToolbar.tsx
(ColorPopover), src/components/notes/BlockToolbar.tsx (CellColor), src/components/notes/SelectionToolbar.tsx,
src/lib/notes/noteColors.ts, src/components/ui/popover.tsx.

1. In note-editor.css MOVE the colour token declarations (--note-c-* and --note-h-*) out of `.note-surface` and
   `.dark .note-surface` into `:root { … }` and `.dark { … }`. Keep only the background variables (--note-bg) on
   .note-surface. Nothing else changes: content inside the page resolves exactly as before.
2. ColorPopover: add a `kind: "text" | "highlight"` prop.
   - text swatch: a rounded chip with the page-neutral background `hsl(var(--background))`, border, and a bold
     "A" drawn with `style={{ color: value }}`. This shows what the TEXT will look like.
   - highlight swatch: filled box. Put the colour on an inner element over a checkerboard-free neutral base
     (`bg-background`) because highlight tokens are semi-transparent, so the user sees the real tint.
   - both: 5-column grid, `aria-label={label}`, `title={label}`, active ring.
3. Add a one-line caption under the grid that shows the NAME of the hovered or focused colour (state updated on
   onMouseEnter/onFocus, cleared on leave). Default caption: "Hover a colour to see its name". This is in addition
   to the native `title` tooltip, which is slow and not shown on touch.
4. BlockToolbar CellColor: use the same swatch component (kind="highlight") so cell colours also show.
5. SelectionToolbar already renders inside .note-surface; make it use the same component for consistency.
6. Visual check in light AND dark and for all 7 background palettes: every swatch is visible and distinct.
```

**Test:** open the text colour and highlight panels: every box shows its colour (an "A" in colour for text, a tint for highlight); hover shows the name in the caption; the table cell colour panel also shows colours.

---

## STEP P2 — 10 colours, custom colour, recent colours, safe parsing

**Fixes:** C2, C10. **Cost:** 0 extra reads.

**New palette (10 each).** Add these 4 to each kind (values are a starting point; tune until the contrast test passes, **verify** visually):

| Kind | New | Light value | Dark value |
|---|---|---|---|
| Text | **Teal** | `hsl(180 60% 28%)` | `hsl(176 55% 60%)` |
| Text | **Pink** | `hsl(330 70% 45%)` | `hsl(330 85% 72%)` |
| Text | **Brown** | `hsl(25 45% 33%)` | `hsl(28 50% 62%)` |
| Text | **Gold** | `hsl(42 85% 36%)` | `hsl(45 90% 62%)` |
| Highlight | **Purple** | `hsl(268 80% 70% / 0.35)` | same |
| Highlight | **Teal** | `hsl(175 70% 45% / 0.35)` | same |
| Highlight | **Red** | `hsl(0 85% 62% / 0.33)` | same |
| Highlight | **Brown** | `hsl(28 45% 50% / 0.35)` | same |

Final order. Text: Gray, Red, Orange, Gold, Green, Teal, Blue, Purple, Pink, Brown. Highlight: Yellow, Orange, Red, Pink, Purple, Blue, Teal, Green, Brown, Gray. Grid is 5 columns x 2 rows.

**Custom colour.** Under the grid:

```
[ colour wheel ]  #  [ hex input ]   [ Apply ]
Recent:  ■ ■ ■ ■ ■ ■ ■ ■
```

- Native `<input type="color">` (works on desktop and mobile) plus a hex text field (`#rgb` or `#rrggbb`, normalised to `#rrggbb`).
- **Text:** stored as the hex (`#1d4ed8`). **Highlight:** stored as `rgb(r g b / 0.4)` so the text on top stays readable.
- **Recent colours:** `localStorage` key `sl:note-recent-colors:text` / `:highlight`, max 8, newest first, de-duplicated; every access in try/catch; never sent to Firebase.
- **Contrast hint:** show "Hard to read on this background" when the contrast against the current page background is below 3:1 in light or dark mode. Informational, not blocking.
- Custom colours do **not** adapt to dark mode. Say so in one small line: "Custom colours stay the same in light and dark."

**Safe parsing (D67).**

```ts
// src/lib/notes/noteColors.ts (pure)
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const TOKEN = /^var\(--note-(c|h)-[a-z]+\)$/;
const RGB = /^rgba?\(\s*\d{1,3}[\s,]+\d{1,3}[\s,]+\d{1,3}(?:\s*[,/]\s*(?:0|1|0?\.\d+))?\s*\)$/i;

export function sanitizeNoteColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (v.length === 0 || v.length > 60) return null;
  if (TOKEN.test(v) || HEX.test(v) || RGB.test(v)) return v;
  return null;
}
```

```
TASK P2 — bigger palette, custom colour, recent colours, safe colour parsing.
Read first: src/lib/notes/noteColors.ts (+ test), src/lib/notes/editorExtensions.ts, src/lib/notes/tableCells.ts,
src/components/notes/EditorToolbar.tsx (ColorPopover), BlockToolbar.tsx, SelectionToolbar.tsx, src/lib/notes/noteThemes.ts
(contrastRatio), src/app/note-editor.css.

1. noteColors.ts: add the 4 + 4 colours, export TEXT_COLORS and HIGHLIGHT_COLORS (10 each), add
   sanitizeNoteColor, hexToRgbSlash(hex, alpha), normalizeHex, and customHighlightValue(hex). Add the new tokens to
   note-editor.css under :root and .dark (values from the table).
2. Safe parsing. Replace the plain Color and Highlight with versions that sanitise on parse and on render:
   - Color: `Color.extend({ addGlobalAttributes() { return [{ types: this.options.types, attributes: { color: {
       default: null,
       parseHTML: (el) => sanitizeNoteColor(el.style.color),
       renderHTML: (a) => (a.color && sanitizeNoteColor(a.color) ? { style: `color: ${a.color}` } : {}),
     } } }]; } })`
   - Highlight: `Highlight.extend({ addAttributes() { return { color: {
       default: null,
       parseHTML: (el) => sanitizeNoteColor(el.getAttribute("data-color") || el.style.backgroundColor),
       renderHTML: (a) => a.color && sanitizeNoteColor(a.color)
         ? { "data-color": a.color, style: `background-color: ${a.color}; color: inherit` } : {},
     } }; } })`, still `multicolor: true`.
   - tableCells.ts: wrap backgroundColor (and the border colours added in P5) the same way.
   Old notes with hex colours keep working (hex is allowed).
3. New component src/components/notes/ColorPicker.tsx used by text colour, highlight, cell colour and the selection
   toolbar: props { kind, colors, value, onPick, onClear }. It contains the grid (P1), the caption, the custom row and
   the recent row. Keep the old "None" button but rename it "Default colour" (text) or "No highlight" (highlight)
   with a small reset icon.
4. Recent colours: src/lib/notes/recentColors.ts (pure functions pushRecent(list, value, max=8) and parse/serialise;
   the storage access is in the component, always try/catch).
5. Contrast hint: reuse contrastRatio from noteThemes.ts against the page background in both modes.
6. Tests: sanitizeNoteColor (accepts tokens, #abc, #aabbcc, rgb(1 2 3 / .4); rejects "red; position:fixed",
   "url(x)", "expression(1)", empty, 61+ chars); palette has 10 unique ids per kind; every text token has
   contrast >= 4.5 on all 7 palettes in light AND dark (tune the values until it passes; write the HSL values in a
   TS constant for the test); pushRecent keeps max 8 and de-duplicates; customHighlightValue("#ff0000") gives
   an rgb(.. / 0.4) string that passes sanitizeNoteColor.
```

**Test:** panels show 10 colours + custom + recent; picking a custom colour works and is remembered; a note saved with a custom colour shows the same colour after reload; pasting text with a weird colour from a web page keeps the text but drops the colour if it is not allowed.

---

## STEP P3 — Header label "Stored encrypted"

**Fixes:** C9. **Cost:** 0.

```
TASK P3 — simplify the storage label.
Read first: src/components/notes/PageEditor.tsx (around line 850), src/components/notes/NoteStatusBar.tsx.

1. Replace the chip text with a lock icon (lucide `Lock`, h-3.5 w-3.5) and "Stored encrypted".
   - Firebase pages: "Stored encrypted".
   - Google Drive pages: "Stored encrypted · Drive" (so you still see the page is in Drive).
   - `title` (tooltip) and `aria-label`: "Encrypted before it is saved. Stored in Study Lamp storage." for the normal
     case, "Encrypted before it is saved. Stored in your Google Drive." for Drive.
   - Do NOT claim "only you can read it": the data key is wrapped by a server key, so say "encrypted", nothing more.
2. Leave the page-actions menu item "Move back to Firebase" and the large-page dialog wording unchanged: those
   explain a choice. If you want, rename the menu item to "Move back to Study Lamp storage" (optional).
3. Remove the now-unused Flame icon import if nothing else uses it.
```

**Test:** a normal page shows "🔒 Stored encrypted"; a Drive-stored page shows "🔒 Stored encrypted · Drive"; hovering shows the tooltip.

---

## STEP P4 — Reset (my recommendation, applied)

**Fixes:** C7. **Cost:** 0.

**What I recommend (one rule: every reset is one undo step with a toast "Cleared · Undo"):**

| Where | Button | What it does |
|---|---|---|
| Toolbar, next to Undo/Redo | **Clear formatting** (Eraser icon), with a small menu | 1. **Clear text formatting** (default click): removes bold, italic, underline, strike, code, text colour, highlight, size from the selection (cursor with no selection = the current block); **keeps links**. 2. **Clear block formatting**: heading/quote/code block → normal paragraph, removes alignment; never leaves a list, table, callout or toggle. 3. **Clear everything**: both, and also removes links. |
| Colour panels | "Default colour" / "No highlight" | Removes only that colour (already exists as "None"). |
| Appearance menu | **Reset appearance** | Background → Paper, font → Sans, width → Normal, in **one** preferences write. |
| Table strip | **Reset table style** | Removes borders, cell colours, custom row heights and column widths of this table (with a confirm). |
| Painter | `Esc` | Cancels an armed format painter (P6). |

Shortcut: **`Ctrl/Cmd+Shift+0`** for "Clear text formatting" (**verify** it does not clash with a browser shortcut on your machine; `Ctrl+\` is taken by the sidebar).

```ts
// src/lib/notes/clearFormatting.ts — pure, works on an EditorState and returns a transaction (or null)
import type { EditorState, Transaction } from "@tiptap/pm/state";

export function clearTextFormatting(state: EditorState, opts: { keepLinks: boolean }): Transaction | null {
  const { selection, schema, doc } = state;
  let { from, to } = selection;
  if (selection.empty) {                         // cursor: whole current textblock
    const $from = selection.$from;
    if (!$from.parent.isTextblock) return null;
    from = $from.start(); to = $from.end();
  }
  if (from === to) return null;
  let tr = state.tr;
  for (const markType of Object.values(schema.marks)) {
    if (opts.keepLinks && markType.name === "link") continue;
    tr = tr.removeMark(from, to, markType);
  }
  tr = tr.setStoredMarks([]);
  return tr.docChanged ? tr : null;
}

export function clearBlockFormatting(state: EditorState): Transaction | null {
  const { selection, schema, doc } = state;
  const para = schema.nodes.paragraph;
  let tr = state.tr; let changed = false;
  doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (!node.isTextblock) return true;
    const wantsPara = node.type.name === "heading" || node.type.name === "codeBlock";
    const attrs = { ...node.attrs, ...(("textAlign" in node.attrs) ? { textAlign: null } : {}) };
    if (wantsPara) { tr.setNodeMarkup(pos, para, { textAlign: null }); changed = true; }
    else if (node.attrs.textAlign) { tr.setNodeMarkup(pos, undefined, attrs); changed = true; }
    return false;
  });
  return changed ? tr : null;
}
```

(Quote is a wrapper node, not a textblock: unwrap it with `lift` only when the quote is the direct parent and not inside a table or list. Keep the first version simple: headings, code blocks and alignment.)

```
TASK P4 — reset actions.
Read first: src/components/notes/EditorToolbar.tsx, NoteAppearanceMenu.tsx, BlockToolbar.tsx, src/lib/generalPrefs.ts,
src/components/settings/GeneralPrefsProvider.tsx, src/components/ui/RichTextEditor.tsx (line ~318, the OLD clear
formatting: do NOT copy `clearNodes()`).

1. Add src/lib/notes/clearFormatting.ts (+ test). Tests build the real schema with getSchema(createNoteExtensions())
   and EditorState.create: bold+link text → link kept with keepLinks, removed otherwise; heading → paragraph;
   textAlign removed; text inside a table cell keeps the cell and table; list items stay list items; empty
   selection clears the current block; nothing to clear returns null.
2. Toolbar: Eraser button with a small dropdown (3 actions above). Dispatch the transaction with `editor.view.dispatch`
   inside `editor.chain().focus()` so it is one undo step. After success show
   `toast("Formatting cleared", { action: { label: "Undo", onClick: () => editor.commands.undo() } })`.
   If the function returns null show nothing (no toast).
3. Reset appearance: add `setPrefs(partial)` to GeneralPrefsProvider (merge, one request, uses the existing
   sanitiser). Button in NoteAppearanceMenu and in Settings -> General (Notes section).
4. Reset table style: see P5.7 (it needs the new attributes).
5. Keyboard: Mod-Shift-0 = clear text formatting (Tiptap addKeyboardShortcuts in a small extension), documented in
   docs/keyboard-shortcuts.md.
```

**Test:** select a messy phrase (bold + red + highlight + link) → "Clear text formatting" keeps the link and removes the rest; Undo brings it back in one step; inside a table cell nothing breaks; "Reset appearance" returns to Paper/Sans/Normal with one write.

---

## STEP P5 — Tables: working "+", edge handles, size, borders

**Fixes:** C3, C4, C5, C6. **Cost:** 0 extra reads; table style is saved with the note body.

### P5.1 The "+" (two parts)

**Part A — the insert "+" on an empty line must not depend on the typed slash.** Replace `insertContent("/")` with a small popover that lists the same commands:

- Reuse `SLASH_COMMANDS`, `SLASH_GROUPS` and `filterCommands` from `lib/notes/slashCommands.ts`. Clicking an item calls `command.run(editor)` directly. Add a search field. Close on pick or `Esc`.
- Add an optional `canRun?: (editor) => boolean` to the command definition. "Table" returns `!editor.isActive("table")` (tables cannot nest) and the item is disabled with a hint "Not available inside a table".
- Hide the "+" inside **code blocks** and **toggle summaries**; keep it in table cells (so a cell can get a list, a checkbox, an image…).
- The typed `/` keeps working as today.

**Part B — real table "+" handles (what a "+" in a table should do).**

- On hover near the **right edge of the last column** show a vertical "+" strip: click adds a column after the last one. Near the **bottom edge of the last row** show a horizontal "+": click adds a row after the last one.
- Also show a small "+" at the left of a row's top border / above a column's left border while hovering **between** rows or columns (inserts before). (Optional; start with the two edge handles.)
- Implementation: a `TableAddHandles.tsx` component that listens to `mousemove` on the editor element, finds `target.closest("td, th")`, computes the distance to the cell's right and bottom edges (within 12 px), and only for the last column or last row shows the handle in a `position: fixed` element placed with `getBoundingClientRect`. On click: place the selection in that cell (`editor.commands.setTextSelection(view.posAtDOM(cell, 0) + 1)`), then run `addColumnAfter()` or `addRowAfter()`. Update on scroll and resize (see P5.6). Hidden in reading mode and when `(pointer: coarse)` (the strip buttons are used on touch).
- Keep the text buttons in the strip as a fallback.

### P5.2 Column width

- Keep Tiptap's drag (`resizable: true`). Fix what blocks it: set `Table.configure({ resizable: true, cellMinWidth: 56, lastColumnResizable: true })` and in CSS change `th, td { min-width: 6rem }` to `min-width: 0` (the `cellMinWidth` already sets the minimum through `<col>`).
- Make the handle easy to grab: `.column-resize-handle { width: 6px; right: -3px; background: hsl(var(--primary) / 0.6) }` and `.resize-cursor { cursor: col-resize }` (the 4px handle is hard to hit). The visible handle only appears when hovering a column border (prosemirror-tables behaviour, **verify**).
- Typed width: in the table strip "Size" popover, field **Column width (px)** (range 56-800) for the column under the cursor, plus **Equal columns** (clears `colwidth` for all cells). Command in `src/lib/notes/tableSize.ts`:

```ts
import { TableMap, findTable } from "@tiptap/pm/tables";   // verify the import path in 3.35.2 (re-exported by @tiptap/pm)
export function setColumnWidth(editor, colIndex: number, px: number | null) {
  const tableInfo = findTable(editor.state.selection.$from); if (!tableInfo) return false;
  const map = TableMap.get(tableInfo.node);
  const tr = editor.state.tr;
  for (let row = 0; row < map.height; row++) {
    const cellPos = map.map[row * map.width + colIndex];
    const cell = tableInfo.node.nodeAt(cellPos); if (!cell) continue;
    const attrs = { ...cell.attrs };
    const index = attrs.colspan > 1 ? colIndex - map.colCount(cellPos) : 0;
    const widths = attrs.colwidth ? [...attrs.colwidth] : new Array(attrs.colspan).fill(0);
    widths[index] = px ?? 0;
    attrs.colwidth = widths.some((w) => w > 0) ? widths : null;
    tr.setNodeMarkup(tableInfo.start + cellPos, undefined, attrs);
  }
  editor.view.dispatch(tr); return true;
}
```

### P5.3 Row height (new)

- New attribute on the row: `TableRow.extend({ addAttributes() { return { rowHeight: {
  default: null,
  parseHTML: (el) => clampRowHeight(Number(el.getAttribute("data-row-height"))),
  renderHTML: (a) => a.rowHeight ? { "data-row-height": String(a.rowHeight), style: `height: ${a.rowHeight}px` } : {},
} }; } })`. Value is a **minimum height** in px (browsers treat `tr` height as a minimum), clamped 28-800, null = automatic.
- Drag: a small ProseMirror plugin `RowResize` (Tiptap extension with `addProseMirrorPlugins`):
  1. `handleDOMEvents.pointermove`: if the pointer is within 4 px of the **bottom edge** of a `td/th` and **not** within 6 px of the right edge (column resize has priority), add class `row-resize-cursor` to the wrapper (`cursor: row-resize`).
  2. `pointerdown` in that zone: `preventDefault`, remember `startY`, the row element and its current height, set `setPointerCapture`.
  3. While dragging: set `tr.style.height` live (DOM only), clamp 28-800, show a thin guide line.
  4. `pointerup`: find the row position (`view.posAtDOM(rowElement, 0)`, then `$pos.before()` of the row node), dispatch **one** `setNodeMarkup(rowPos, undefined, { ...attrs, rowHeight })`. Cancel on `Esc`.
  5. Disabled when `!editor.isEditable` (reading mode).
- Touch: no drag. Use the typed field **Row height (px)** and **Auto height** in the strip "Size" popover.
- Pure helpers (tested): `clampRowHeight`, `clampColWidth`.

### P5.4 Borders (D71)

**Schema:**

```ts
// Table: borderStyle "grid" | "outer" | "rows" | "columns" | "none" (default "grid"),
//        borderWidth 0..4 (default 1), borderColor string | null (default null = theme border)
// TableCell / TableHeader: cellBorderWidth 0..4 | null, cellBorderColor string | null (override for that cell)
```

- Render the table attributes as `data-borders="grid"`, `data-bw="1"` and an inline custom property string `--tbl-bc: <sanitised colour>; --tbl-bw: 1px;` through `renderHTML` (`style`). Tiptap's table view re-creates the DOM when the table's attributes change (`update()` returns false when the markup differs), so changes show immediately (**verify**).
- Render cell overrides as `style="border: Npx solid <colour>"` only when set, colour via `sanitizeNoteColor`.
- **CSS (replace the table block in `note-editor.css`):**

```css
.note-content .tableWrapper { overflow: auto; margin: 0.9rem 0; border-radius: 0.75rem; }
.note-content table { border-collapse: collapse; width: 100%; table-layout: fixed;
  --tbl-bw: 1px; --tbl-bc: hsl(var(--border)); }
.note-content th, .note-content td { position: relative; padding: .5rem .75rem; vertical-align: top;
  border: var(--tbl-bw) solid var(--tbl-bc); }
.note-content table[data-borders="outer"] { border: var(--tbl-bw) solid var(--tbl-bc); }
.note-content table[data-borders="outer"] th, .note-content table[data-borders="outer"] td { border: 0; }
.note-content table[data-borders="rows"] th, .note-content table[data-borders="rows"] td { border: 0; border-bottom: var(--tbl-bw) solid var(--tbl-bc); }
.note-content table[data-borders="columns"] th, .note-content table[data-borders="columns"] td { border: 0; border-right: var(--tbl-bw) solid var(--tbl-bc); }
.note-content table[data-borders="none"] th, .note-content table[data-borders="none"] td { border: 0; }
/* while editing, faint guides for borderless tables (hidden in reading mode) */
.note-surface:not([data-reading="true"]) .note-content table[data-borders="none"] td,
.note-surface:not([data-reading="true"]) .note-content table[data-borders="none"] th { outline: 1px dashed hsl(var(--border) / .6); outline-offset: -1px; }
```

`border-collapse: collapse` makes a thicker neighbouring border win instead of doubling, so a cell override looks right. Remove the old wrapper border and the `tr > :last-child` and `tr:last-child` rules (the outer edge is now drawn by the cells or the table). Re-check the rounded corners and `.selectedCell` overlay (**verify**).

### P5.5 The strip: a "Table" popover instead of many text buttons

Rework `BlockToolbar` table tools into: `[+Row ▾] [+Col ▾] [Delete ▾] [Header] [Merge/Split] [Size ▾] [Borders ▾] [Cell colour ▾] [Reset] [🗑]`.

- **Size ▾:** Column width (px), Row height (px), Equal columns, Auto row height.
- **Borders ▾:** presets (All, Outer, Rows, Columns, None) as small icon buttons; **Width** buttons 0, 1, 2, 3, 4 px; **Colour** = the shared `ColorPicker` (kind "text" palette is fine; value stored as `borderColor`); **Apply to:** "Whole table" | "Selected cells". "Selected cells" writes `cellBorderWidth/cellBorderColor` with `setCellAttribute` on the cell selection.
- Icons with labels (`aria-label`), still one horizontally scrollable row on phones.

### P5.6 The strip must follow the table

Replace the one-time `coordsAtPos` computation with Floating UI (`@floating-ui/react-dom` is already pulled in by Radix, **verify** with `npm ls @floating-ui/react-dom`; if it is not a direct dependency, add it explicitly): `useFloating({ placement: "top-start", middleware: [offset(8), flip(), shift({ padding: 8 })], whileElementsMounted: autoUpdate })` with the **table wrapper element** (`view.nodeDOM(tablePos)`) as the reference. This updates on scroll and resize and flips when there is no room above. Apply the same to the callout strip.

### P5.7 Reset table style

Single transaction over the table: remove `rowHeight` from rows; `colwidth`, `backgroundColor`, `cellBorderWidth`, `cellBorderColor` from cells; table borders back to `grid`, 1, null. Confirm dialog, toast with Undo. Pure function `resetTableStyle(tableNode)` returns new attrs per node (tested).

```
TASK P5 — table improvements (P5.1 to P5.7 above).
Read first: src/components/notes/InsertPlusButton.tsx, BlockToolbar.tsx, SlashMenu.tsx, src/lib/notes/slashCommands.ts,
src/lib/notes/tableCells.ts, src/lib/notes/editorExtensions.ts, src/app/note-editor.css (table block),
node_modules/@tiptap/extension-table/dist/index.js (TableView, TableRow, cell attrs; note cells already have `align`),
node_modules/@tiptap/pm/tables.

Do it in this order, one commit each, and run tsc/lint/tests between them:
 a) CSS: min-width, handle size, border-collapse model, border presets (P5.4 CSS). Visual check.
 b) tableSize.ts (+ test) and the Size popover (column width typed, row height typed). 
 c) Row height attribute + RowResize plugin.
 d) Border attributes (table + cell), strip Borders popover.
 e) Floating UI strip.
 f) InsertPlusButton popover (Part A) and TableAddHandles (Part B).
 g) Reset table style.
Tests (pure, using getSchema(createNoteExtensions()) and EditorState): clampColWidth/clampRowHeight bounds;
setColumnWidth updates every cell of one column (including a merged cell); resetTableStyle clears every new
attribute; the schema accepts rowHeight/borderStyle/borderWidth/borderColor/cellBorder* and rejects invalid colours
via sanitizeNoteColor (value becomes null); old documents without these attributes still load; the table template
documents still build.
```

**Test:** drag a column border narrower than before (down to about 56px) and wider; drag a row's bottom edge to make it taller, release, reload: height is kept; type a width and a height; change preset to "Rows", width 2, a custom colour; select two cells and give only them a thick red border; scroll the editor: the strip stays attached to the table; hover the last column edge: "+" adds a column; "Reset table style" clears all of it and Undo restores it.

---

## STEP P6 — Format painter

**Fixes:** C8.

**Behaviour (like Google Docs):**

- Toolbar button **Format painter** (Paintbrush icon).
  - **Click** = copy the style at the cursor or selection and arm it for **one** use.
  - **Double-click** = sticky: stays armed until you press `Esc` or click the button again.
  - While armed: the editor shows a paintbrush cursor (`.note-painting .ProseMirror { cursor: copy }` plus a small chip "Painting style · select text to apply · Esc to cancel").
  - **Apply** = select text (mouse or touch). When the selection finishes (`pointerup` / `touchend`) with a non-empty selection, the style is applied and the painter disarms (unless sticky).
- Keyboard: **`Ctrl/Cmd+Alt+C`** copies the style, **`Ctrl/Cmd+Alt+V`** applies it to the current selection (no arming needed). `Esc` cancels. Add to the docs.
- Table cells: if the copied position is in a table cell, the **cell style** (background colour, borders) is copied too, and applied when the target is a cell selection or a cursor in a cell.
- Menu on the button (small chevron): "Also copy paragraph style (heading level and alignment)" toggle, default **off**.

**What is copied (D69):** marks except `link` (bold, italic, underline, strike, code, textStyle colour, highlight with colour); optional block style (`heading` level or `paragraph`, `textAlign`); cell style (`backgroundColor`, `cellBorderWidth`, `cellBorderColor`). **Not** copied: text, links, structure, images.

```ts
// src/lib/notes/formatPainter.ts — pure
export interface StyleSnapshot {
  marks: Array<{ type: string; attrs: Record<string, unknown> }>;
  block: { type: "paragraph" | "heading"; level?: number; textAlign: string | null } | null;
  cell: { backgroundColor: string | null; cellBorderWidth: number | null; cellBorderColor: string | null } | null;
}
export function captureStyle(state: EditorState): StyleSnapshot { /* marks of the first text in the selection,
   or $from.marks() for a cursor, minus link; block from $from.parent; cell from the nearest tableCell/tableHeader */ }
export function applyStyle(state: EditorState, snap: StyleSnapshot, opts: { includeBlock: boolean }): Transaction | null {
  /* for the selection ranges (also CellSelection ranges): removeMark every mark type except link, then addMark each
     snapshot mark that exists in schema.marks with sanitised colour attrs; if opts.includeBlock and snap.block, set the
     block type/level/align on touched textblocks (never inside a code block); if snap.cell and the target is in a
     cell, setNodeMarkup on those cells. Returns null when nothing changes. One transaction. */
}
export function describeStyle(snap: StyleSnapshot): string { /* "Bold, red, highlight" for the chip */ }
```

```
TASK P6 — format painter.
Read first: src/components/notes/EditorToolbar.tsx, src/lib/notes/editorExtensions.ts, src/lib/notes/noteColors.ts,
src/lib/notes/tableCells.ts, src/app/note-editor.css.

1. src/lib/notes/formatPainter.ts (pure, as above) + formatPainter.test.ts. Tests with the real schema:
   bold+red text → snapshot has bold and textStyle(color); applying it to plain text adds both and keeps the
   text and any link; link is never copied or removed from the target (applyStyle removes other marks but keeps the
   target's links); heading level only copied/applied when includeBlock; code block target is skipped;
   cell snapshot applies to a CellSelection; sanitiseNoteColor is applied to copied colour attrs; empty selection
   target returns null.
2. Extension FormatPainter (Tiptap, in the extensions list): storage { snapshot, armed, sticky, includeBlock };
   commands copyStyle(), armPainter({ sticky }), pastePainter(), cancelPainter(); keyboard Mod-Alt-c / Mod-Alt-v and
   Escape (only when armed); a ProseMirror plugin with handleDOMEvents pointerup/touchend that applies the style when
   armed and the selection is non-empty. After any state change dispatch an empty transaction with
   setMeta("painter", true) so React re-renders (the toolbar already listens to `transaction`).
3. Toolbar: button (Paintbrush) with aria-pressed when armed, double-click for sticky, chevron menu with the
   "Also copy paragraph style" toggle. The "Painting style" chip uses describeStyle(). Add the cursor CSS class on the
   surface (`data-painting="true"`).
4. Disable in reading mode and when the editor is not editable.
5. Apply uses one transaction, so one Undo reverts it. Show no toast on success; show "Nothing to copy here" if the
   snapshot is empty and "Select text to apply the style" when armed and the user releases on an empty selection
   (optional).
6. Docs: Ctrl/Cmd+Alt+C, Ctrl/Cmd+Alt+V, Esc.
```

**Test:** make a word bold + red + highlighted; click the painter; select another word: it gets the same style and the painter turns off; double-click the painter and paint three places, `Esc` to stop; `Ctrl+Alt+C` then `Ctrl+Alt+V` on a selection; copy a table cell style (colour + border) and apply it to a cell range; `Undo` reverts one application.

---

## STEP P7 — Tests, docs, manual checklist

```
TASK P7 — close the loop.
1. Run `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`. Report the real output.
2. docs/keyboard-shortcuts.md: Ctrl/Cmd+Shift+0 (clear text formatting), Ctrl/Cmd+Alt+C / V (format painter), Esc.
3. docs/security.md: all colours pass sanitizeNoteColor (allow-list); no user string goes into a style attribute
   unvalidated; recent colours are stored only in this browser.
4. docs/firestore-budget.md: P2-P6 add no reads and no extra writes (style is part of the normal note save).
5. Add the new files to the Note README section: ColorPicker.tsx, recentColors.ts, clearFormatting.ts,
   formatPainter.ts, tableSize.ts, TableAddHandles.tsx, RowResize extension.
```

**Manual checklist (light and dark, desktop and 360px phone):**

1. Text colour and highlight panels: every box shows its colour; names appear under the grid on hover/focus; 10 colours each.
2. Custom colour: colour wheel and typed hex; recent colours appear and survive a reload; a low-contrast colour shows the hint.
3. Table cell colour panel shows colours too.
4. Table: "+" at the last column and last row adds a column and a row; the insert "+" on an empty cell opens the block menu and inserting a to-do list or image works; "Table" is disabled inside a table.
5. Column width by drag (down to about 56 px) and by typing; "Equal columns".
6. Row height by drag and by typing; "Auto height"; reload keeps both.
7. Borders: preset, width 0-4, colour, per-cell override; borderless table shows faint guides only while editing.
8. The strip follows the table when scrolling; it flips below when there is no room above.
9. Clear formatting (3 modes), Undo; works inside tables, lists and callouts without breaking them; Reset appearance; Reset table style.
10. Format painter: single, sticky, keyboard, cell style, `Esc`.
11. Header shows "Stored encrypted" (and "· Drive" for Drive pages).
12. Old notes (hex colours from before) still show their colours; pasted web text does not bring in odd styles.

---

## 5. Risks and things to check

- **Visual CSS is unverified.** Especially the `border-collapse: collapse` switch, rounded corners with `overflow: auto`, and the column handle. Budget time for small tweaks.
- **Custom colours do not adapt to dark mode.** That is intended (D66); the contrast hint is advisory.
- **Row height drag uses pointer events** and a small plugin; test on Safari and Firefox. If the plugin proves fragile, ship the typed field first (P5.3 touch path) and add the drag later.
- **Format painter on touch:** applying on `touchend` can race with the browser's selection handles; if it misbehaves, apply on a short debounce after `selectionchange` instead.
- **`@floating-ui/react-dom`** arrives through Radix. If you want to rely on it directly, add it to `package.json` at the same major version.
- **The table "+" cause is unconfirmed.** P0 tells you which case fails; P5.1 replaces the mechanism either way.
- **Pasting from Word or Google Docs** brings `rgb(...)` colours: they pass the allow-list. Named colours (`red`) and `hsl(...)` do not and are dropped (acceptable; mention in docs).

## 6. Definition of done (every step)

1. `npx tsc --noEmit` has zero errors, `npm test` is green, `npm run lint` is clean for the touched files.
2. The manual test of the step passes in light and dark, desktop and 360px.
3. No new Firestore reads; no extra writes beyond the normal debounced note save (and one preferences write for "Reset appearance").
4. No raw user string reaches a `style` attribute.
5. The report lists files changed, real command output, read/write cost, and anything uncertain.

## 7. Quick summary

- **Blank colour boxes:** the colour variables only exist inside the page, but the panels render outside it. **P1** moves them to `:root` and draws real swatches (an "A" for text, a tint for highlight).
- **More colours:** 10 per panel, a custom colour (wheel + hex), recent colours, a name caption on hover (**P2**), and a safe-colour allow-list.
- **Header label:** "Stored encrypted" (**P3**).
- **Reset:** one Clear formatting button (3 modes), Reset appearance, Reset table style; all undoable (**P4**).
- **Tables:** a "+" that works (menu for empty lines, add row/column handles at the table edges), drag or type column width and row height, table and per-cell borders (colour, width, style), and a strip that follows the table (**P5**).
- **Format painter:** click or double-click the brush, then select text; `Ctrl+Alt+C` / `Ctrl+Alt+V` also work (**P6**).
- **Build order:** P0, P1, P3, P2, P4, P5, P6, P7.
