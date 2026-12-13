# Study Lamp — Roadmap v11.3 (Note: editor fixes, themes, reading mode, modern UI, drag & drop)

Companion to v11.1 (Note Light) and v11.2 (Fix-up). Those stay valid. v11.3 only covers what you reported on 13 Dec 2026:

1. Table, highlight, heading, alignment and other editor features "not working properly".
2. A background colour for the editor that follows the theme, user can choose one, one is the default.
3. A reading mode.
4. A more functional and modern editor.
5. Old-looking templates.
6. Old-looking to-do checkboxes.
7. Drag and drop to order pages and to make sub-pages does not work.

No app code was changed to produce this file. Everything below was read from the uploaded zip and from `node_modules/@tiptap`. Nothing was run in a browser, so every **(verify)** item must be checked by eye on a real page. Earlier in this session: `tsc` 0 errors, 1383 tests passing.

---

## 1. What I found (root causes)

### The big one: most "bugs" are one missing stylesheet

| # | Finding | Evidence | Effect you see |
|---|---|---|---|
| **E1** | The Note editor surface uses the classes `prose prose-sm max-w-none`. This project does **not** have `@tailwindcss/typography`, so those classes compile to nothing. `globals.css` says this itself (line ~245). The project's own stylesheet for editor content is `.rich-text-content`, and the Note editor does **not** use it. | `PageEditor.tsx` line 180; `globals.css` lines 236-300; `package.json` has no typography plugin | Tailwind's reset removes all default styling. **Headings look like body text** (same size and weight). **Bullet and numbered lists have no markers.** Quotes and code blocks are bare. This is the "heading not working" bug. |
| **E2** | Even `.rich-text-content` has **no CSS at all** for: tables, task lists, toggles (`details`), highlight (`mark`), table cell selection, column resize handles. | `grep` of `globals.css` finds none of `table`, `mark`, `taskItem`, `details`, `selectedCell`, `column-resize-handle` | **Table:** no borders, cells collapse into plain text, header row not visible, resize handle and multi-cell selection invisible. **To-dos:** raw browser checkbox. **Toggle:** a button with no icon (Tiptap renders only an `aria-label`), so it looks like nothing is clickable. **Highlight:** browser default yellow mark with black text. |
| **E3** | The editor area is hard-coded `bg-white dark:bg-gray-900`. Toolbar is `bg-muted/30`. The selection toolbar colour list is hard-coded hex (`#111827` etc.). | `PageEditor.tsx` line ~609; `SelectionToolbar.tsx` line 22 | Ignores the app theme (warm paper / deep pine). In dark mode the "black" text colour (`#111827`) is invisible on the dark page. |

### Toolbar and commands

| # | Finding | Effect |
|---|---|---|
| **E4** | Highlight button calls `toggleHighlight()` with no colour. `Highlight` is loaded with `multicolor: true` and `Color` is loaded, but only the selection toolbar has colours, and those are fixed hex values. | One yellow only. No colour that adapts to light and dark. |
| **E5** | Code block button calls `setCodeBlock()` (cannot switch off) and uses the same `Code` icon as inline code. No language picker, no copy button. | Looks broken: "code block does nothing the second time". |
| **E6** | Table: only "insert 3x3". No add or delete row or column, no merge, no header toggle, no delete table, no cell colour. | "Table not working": once inserted you cannot change it. |
| **E7** | Alignment: `TextAlign` is registered for `heading` and `paragraph` only; "Align left" never shows as active (it is the default); images and tables are not aligned. | Looks like alignment sometimes does nothing. |
| **E8** | Toolbar is one long row of about 30 icon buttons that wraps onto several lines on a phone; not sticky; no grouping or dropdowns. Underline exists in the selection toolbar but not in the main one. Undo and Redo never look disabled. A big "Save now" button sits next to autosave. | Old-fashioned, crowded. |
| **E9** | The text column has no maximum width and no side padding. Title is a plain 20px input. | Hard to read on wide screens. |
| **E10** | Notes use Tiptap's plain `Image`, although the project already has `ResizableImage` (`src/components/ui/ResizableImage.ts`) with size presets, resize handle and delete. | Images cannot be resized in Note. |
| **E11** | The callout renders as a plain box with Tailwind classes. Only `info`, `warning`, `success` tones exist and the emoji attribute is stored but never shown. | Callout looks flat; the 💡 never appears. |

### Templates, reading, drag and drop

| # | Finding | Effect |
|---|---|---|
| **E12** | Built-in templates are only headings, paragraphs, small tables and task lists (`templates.ts`). The picker is two columns of plain bordered buttons. No preview, no categories, no search. Because of E1 and E2 their headings and tables also render unstyled. | "Templates look old." |
| **E13** | No reading mode exists (grep finds no read-only or reading state in `PageEditor.tsx`). | Request is new. |
| **E14** | v11.2 **removed** the old HTML5 drag and drop on purpose (finding H1) and replaced it with the row menu, `Alt+Arrow` keys and "Move to…". The menu path works; nothing was built for pointer drag. | You cannot drag to reorder or to make a sub-page. |
| **E15** | `@dnd-kit/core`, `sortable` and `utilities` are **already installed** and used in `src/components/dnd/SortableList.tsx` (flat lists only). They can be reused. | No new dependency needed for D&D. |

Good news: `canMove`, `orderBetween`, `outdentTarget`, `movePage` (optimistic, rolls back on error) already exist and are tested. Drag and drop only needs a new input method on top of them.

---

## 2. Decisions (FINAL for v11.3)

- **D57** One stylesheet for Note content: `src/app/note-editor.css`, scoped to `.note-content`. Remove every `prose` class from Note. Do not add `@tailwindcss/typography`.
- **D58** Editor background is a **theme choice** (7 palettes, each with a light and a dark value). Default is **Paper**. The choice is stored in general preferences (cross-device), not in the note.
- **D59** Colours stored in notes are **tokens** (`var(--note-c-red)`), never fixed hex, so a note looks right in light and dark. Existing hex colours keep working.
- **D60** Reading mode is a view state, not data. It never writes to Firestore.
- **D61** Drag and drop uses the existing `@dnd-kit/core`. One drop = one Firestore write (plus a rebalance of siblings only when order numbers run out). No new reads.
- **D62** Keep the menu, `Alt+Arrow` and "Move to…" paths. Drag is an addition, and the keyboard path stays the accessible one.
- **D63** Only MIT-licensed `@tiptap/*` packages at the same version as the others (3.35.2). Checked on the registry: `extension-drag-handle`, `drag-handle-react`, `character-count`, `typography`, `table-of-contents`, `subscript`, `superscript` all exist at 3.35.2 under MIT.
- **D64** Images stay https-only (v11.1 rule). No uploads, no data: URLs.

---

## 3. Steps at a glance

| Step | Title | Type | Risk | Depends on |
|---|---|---|---|---|
| N0 | Baseline and screenshots | manual | none | none |
| **N1** | **Content stylesheet (fixes headings, lists, tables, highlight, to-dos, toggles)** | code | low | N0 |
| N2 | Editor background themes and page layout preferences | code | low | N1 |
| N3 | New toolbar (grouped, responsive) and table tools | code | medium | N1 |
| N4 | Block polish: to-dos, toggles, callouts, code blocks, images | code | low | N1 |
| N5 | Reading mode | code | low | N1, N2 |
| N6 | Drag and drop for pages (reorder and sub-pages) | code | medium | none |
| N7 | Templates redesign | code | low | N1, N4 |
| N8 | More editor functions (block handle, word count, outline, typography) | code | medium | N3 |
| N9 | Tests, docs, manual checklist | code | low | all |

**Order:** N0 → N1 → N2 → N4 → N3 → N5 → N6 → N7 → N8 → N9.
**N1 first:** it alone should fix most of what you reported. **N6 is independent** and can be built any time.

---

## 4. Global Rules block (paste once per session)

```
You are working in the existing Next.js 14 project Study Lamp (Firebase Auth + Firestore on the FREE Spark plan,
Tailwind CSS v4, Radix UI, sonner, Tiptap 3.35.2). Source is under src/. Note code lives in src/components/notes,
src/lib/notes and src/app/notes. Server code uses the Firebase ADMIN SDK only.

Rules:
1. READ FIRST. Open every file under "Read first". Never invent paths or APIs. Search the repo and say so when
   something is missing.
2. Smallest change that satisfies the task. No unrelated refactors or reformatting. Keep each file's line endings.
3. Do NOT use Tailwind "prose" classes (the typography plugin is not installed). Style editor content only through
   src/app/note-editor.css and CSS variables from globals.css (hsl(var(--...))). No hard-coded white/gray/hex for
   surfaces or text.
4. Never store fixed hex colours in new note content; use the palette tokens from step N3.
5. Note text stays encrypted; do not log note text, titles, keys or Google bodies.
6. Free-tier safe: no new reads on the hot path, at most one write per user action, every list has limit().
7. No `as any` on boundaries. Add unit tests for pure logic. Run `npx tsc --noEmit`, `npm run lint`, `npm test`.
   Report the real output. If something cannot be run, say so.
8. Anything marked (verify) depends on real browser behaviour. Say plainly that it was not verified if you could
   not open a browser.
9. End with: files changed / manual test steps / read-write cost / anything unsure / real command output.
```

---

## STEP N0 — Baseline (manual, 15 minutes)

1. Open one Note page that has a heading, a bullet list, a numbered list, a table, a to-do list, a toggle, a callout and highlighted text. Take a screenshot (light and dark).
2. In the browser DevTools, select the editor and confirm the root cause: the element with class `ProseMirror` has the classes `prose prose-sm ...` and **no** rule from `.rich-text-content` applies. `h1` should show `font-size: inherit` (Tailwind reset).
3. Write down the real Tiptap version of each extension (`npm ls @tiptap/core`). All should be 3.35.2.

---

## STEP N1 — One content stylesheet (the root-cause fix)

**Fixes:** E1, E2 (and most of E3, E11). **Cost:** 0.

**What the DOM looks like (read from `node_modules/@tiptap`, so the selectors below match):**

| Block | HTML |
|---|---|
| Task list | `ul[data-type="taskList"] > li[data-type="taskItem"][data-checked="true\|false"] > label > input[type=checkbox] + span(visually hidden)` and then `> div` (the text) |
| Toggle | `div[data-type="details"].is-open > button + div > summary + div[data-type="detailsContent"][hidden]` |
| Table | `div.tableWrapper > table > tbody > tr > th, td` ; classes `selectedCell`, `column-resize-handle`, `resize-cursor` |
| Highlight | `mark[data-color]` with inline `background-color: <colour>; color: inherit` |
| Callout | `div[data-callout][data-tone]` with attribute `emoji` (not shown yet) |
| Alignment | inline `style="text-align: …"` (works without CSS) |

```
TASK N1 — style Note content with one stylesheet and stop using the dead "prose" classes.
Read first: src/components/notes/PageEditor.tsx (editorProps.attributes around line 180), src/app/globals.css
(lines 236-497, especially the .rich-text-content rules and the comment explaining why prose is not used),
src/lib/notes/callout.ts, src/lib/notes/editorExtensions.ts, src/components/notes/SelectionToolbar.tsx.

1. Create src/app/note-editor.css and add `@import "./note-editor.css";` to globals.css directly after
   `@import "tailwindcss";`. Everything is scoped under `.note-content` (the ProseMirror element) so nothing else
   in the app changes.
2. In PageEditor editorProps.attributes set class to
   "note-content focus:outline-none min-h-[400px]" (remove `prose prose-sm max-w-none p-4`). Padding and max width
   come from the wrapper in step N2.
3. Write the rules below. Use only existing tokens (hsl(var(--border)), --muted, --primary, --accent ...).
4. Do NOT edit .rich-text-content (other screens use it). If a rule is shared, copy it.
5. Add a short comment block at the top of note-editor.css listing the DOM shapes above, so the next person does not
   have to rediscover them.
```

**Starter CSS** (adjust after you look at it; **verify** visually in light and dark):

```css
/* src/app/note-editor.css — Note editor content (Tiptap 3). Scoped to .note-content. */

.note-content { font-size: 1rem; line-height: 1.75; color: hsl(var(--foreground)); caret-color: hsl(var(--primary)); }
.note-content > * + * { margin-top: 0.6rem; }
.note-content p { margin: 0; }

/* Headings (Tailwind's reset made them look like body text) */
.note-content h1, .note-content h2, .note-content h3, .note-content h4 {
  font-family: var(--font-study-display); font-weight: 600; line-height: 1.25; letter-spacing: -0.01em; margin: 0;
}
.note-content h1 { font-size: 2rem;    margin-top: 1.6rem; }
.note-content h2 { font-size: 1.5rem;  margin-top: 1.4rem; }
.note-content h3 { font-size: 1.2rem;  margin-top: 1.2rem; }
.note-content h4 { font-size: 1.05rem; margin-top: 1rem; }
.note-content > :first-child { margin-top: 0; }

/* Lists (preflight removed the markers) */
.note-content ul, .note-content ol { padding-left: 1.6rem; margin: 0; }
.note-content ul { list-style: disc; }
.note-content ul ul { list-style: circle; }
.note-content ul ul ul { list-style: square; }
.note-content ol { list-style: decimal; }
.note-content ol ol { list-style: lower-alpha; }
.note-content li { margin: 0.2rem 0; }
.note-content li::marker { color: hsl(var(--muted-foreground)); }
.note-content li > p { margin: 0; }

/* Quote, divider, links, inline code, code block */
.note-content blockquote { border-left: 3px solid hsl(var(--accent)); padding: 0.1rem 0 0.1rem 1rem; color: hsl(var(--muted-foreground)); }
.note-content hr { border: 0; border-top: 1px solid hsl(var(--border)); margin: 1.5rem 0; }
.note-content a { color: hsl(var(--primary)); text-decoration: underline; text-underline-offset: 3px; }
.note-content code { font-family: var(--font-study-mono); font-size: 0.88em; padding: 0.15em 0.4em; border-radius: 0.35rem; background: hsl(var(--muted)); }
.note-content pre { font-family: var(--font-study-mono); font-size: 0.88rem; line-height: 1.6; padding: 0.9rem 1rem; border-radius: 0.75rem; background: hsl(var(--muted)); border: 1px solid hsl(var(--border)); overflow-x: auto; }
.note-content pre code { padding: 0; background: none; font-size: inherit; }

/* Highlight: soft background, text keeps its colour (works in light and dark) */
.note-content mark { border-radius: 0.25rem; padding: 0.05em 0.15em; background: hsl(48 95% 60% / 0.45); color: inherit; }
.note-content mark[data-color] { /* Tiptap also writes an inline background-color; it wins */ }

/* To-do list: modern checkbox */
.note-content ul[data-type="taskList"] { list-style: none; padding-left: 0; }
.note-content ul[data-type="taskList"] > li { display: flex; align-items: flex-start; gap: 0.65rem; margin: 0.15rem 0; }
.note-content ul[data-type="taskList"] > li > label { flex: none; display: flex; align-items: center; height: 1.75em; user-select: none; }
.note-content ul[data-type="taskList"] > li > div { flex: 1; min-width: 0; }
.note-content ul[data-type="taskList"] input[type="checkbox"] {
  appearance: none; -webkit-appearance: none; margin: 0; width: 1.2rem; height: 1.2rem; flex: none;
  border: 1.75px solid hsl(var(--muted-foreground) / 0.7); border-radius: 0.4rem; background: transparent;
  display: grid; place-content: center; cursor: pointer; transition: background .15s, border-color .15s, transform .1s;
}
.note-content ul[data-type="taskList"] input[type="checkbox"]:hover { border-color: hsl(var(--primary)); }
.note-content ul[data-type="taskList"] input[type="checkbox"]:active { transform: scale(0.92); }
.note-content ul[data-type="taskList"] input[type="checkbox"]:checked { background: hsl(var(--primary)); border-color: hsl(var(--primary)); }
.note-content ul[data-type="taskList"] input[type="checkbox"]:checked::after {
  content: ""; width: 0.3rem; height: 0.6rem; margin-top: -2px;
  border: solid hsl(var(--primary-foreground)); border-width: 0 2px 2px 0; transform: rotate(45deg);
}
.note-content ul[data-type="taskList"] input[type="checkbox"]:focus-visible { outline: 2px solid hsl(var(--ring)); outline-offset: 2px; }
.note-content ul[data-type="taskList"] > li[data-checked="true"] > div { color: hsl(var(--muted-foreground)); text-decoration: line-through; text-decoration-color: hsl(var(--muted-foreground) / 0.5); }
.note-content ul[data-type="taskList"] ul[data-type="taskList"] { margin-top: 0.1rem; }

/* Toggle (details): Tiptap draws no arrow, so CSS must */
.note-content div[data-type="details"] {
  display: flex; gap: 0.4rem; padding: 0.35rem 0.75rem 0.35rem 0.4rem; border: 1px solid hsl(var(--border));
  border-radius: 0.75rem; background: hsl(var(--muted) / 0.4);
}
.note-content div[data-type="details"] > button {
  flex: none; width: 1.6rem; height: 1.75em; border: 0; background: transparent; border-radius: 0.4rem;
  cursor: pointer; display: grid; place-content: center; color: hsl(var(--muted-foreground));
}
.note-content div[data-type="details"] > button:hover { background: hsl(var(--secondary)); }
.note-content div[data-type="details"] > button::before {
  content: ""; width: 0.4rem; height: 0.4rem; border: solid currentColor; border-width: 0 2px 2px 0;
  transform: rotate(-45deg); transition: transform .15s;
}
.note-content div[data-type="details"].is-open > button::before { transform: rotate(45deg); }
.note-content div[data-type="details"] > div { flex: 1; min-width: 0; }
.note-content div[data-type="details"] summary { font-weight: 600; list-style: none; outline: none; }
.note-content div[data-type="details"] summary::-webkit-details-marker { display: none; }
.note-content div[data-type="details"] [data-type="detailsContent"] > * + * { margin-top: 0.4rem; }
.note-content div[data-type="details"] [data-type="detailsContent"] { padding-top: 0.25rem; }

/* Table */
.note-content .tableWrapper { overflow-x: auto; margin: 0.9rem 0; border: 1px solid hsl(var(--border)); border-radius: 0.75rem; }
.note-content table { border-collapse: separate; border-spacing: 0; width: 100%; min-width: 28rem; table-layout: fixed; }
.note-content th, .note-content td {
  position: relative; min-width: 6rem; padding: 0.5rem 0.75rem; vertical-align: top;
  border-right: 1px solid hsl(var(--border)); border-bottom: 1px solid hsl(var(--border));
}
.note-content tr > :last-child { border-right: 0; }
.note-content tr:last-child > * { border-bottom: 0; }
.note-content th { font-weight: 600; text-align: left; background: hsl(var(--muted) / 0.7); }
.note-content td > *, .note-content th > * { margin: 0; }
.note-content .selectedCell::after { content: ""; position: absolute; inset: 0; background: hsl(var(--primary) / 0.14); pointer-events: none; }
.note-content .column-resize-handle { position: absolute; right: -2px; top: 0; bottom: 0; width: 4px; background: hsl(var(--primary)); pointer-events: none; }
.note-content.resize-cursor, .note-content .resize-cursor { cursor: col-resize; }

/* Callout (emoji comes from the stored `emoji` attribute) */
.note-content .callout { position: relative; padding: 0.8rem 1rem 0.8rem 2.6rem; border-radius: 0.75rem; border: 1px solid hsl(var(--border)); background: hsl(var(--muted) / 0.5); }
.note-content .callout::before { content: attr(emoji); position: absolute; left: 0.85rem; top: 0.75rem; font-size: 1.1rem; line-height: 1.5; }
.note-content .callout[data-tone="warning"] { border-color: hsl(38 92% 50% / .5); background: hsl(38 92% 50% / .12); }
.note-content .callout[data-tone="success"] { border-color: hsl(142 71% 45% / .5); background: hsl(142 71% 45% / .12); }
.note-content .callout[data-tone="danger"]  { border-color: hsl(0 72% 55% / .5);  background: hsl(0 72% 55% / .12); }

/* Images and selection */
.note-content img { max-width: 100%; height: auto; border-radius: 0.75rem; }
.note-content img.ProseMirror-selectednode { outline: 2px solid hsl(var(--primary)); }
.note-content ::selection { background: hsl(var(--primary) / 0.22); }

/* Placeholder (Tiptap Placeholder adds .is-empty / .is-editor-empty) */
.note-content p.is-editor-empty:first-child::before,
.note-content p.is-empty::before { content: attr(data-placeholder); color: hsl(var(--muted-foreground) / 0.7); float: left; height: 0; pointer-events: none; }
```

**Test:** open the page from N0 again. Headings are clearly larger than body text, lists have markers, the table has borders with a shaded header row, to-dos have rounded checkboxes and a checked item is struck through, toggles show an arrow, highlight keeps readable text in dark mode. **(verify)** `.callout::before { content: attr(emoji) }` shows 💡 (it relies on Tiptap writing the `emoji` attribute into the HTML; if not, add `data-emoji` in `callout.ts`).

---

## STEP N2 — Editor background themes and reading layout

**Fixes:** E3, E9. **Cost:** 0 extra reads (uses the general preferences already loaded).

**Palettes** (each has a light value and a dark value; text colours come from the app tokens so contrast stays safe):

| Key | Name | Light background | Dark background |
|---|---|---|---|
| `paper` (**default**) | Paper | `40 33% 98%` | `160 16% 12%` |
| `sage` | Sage | `140 25% 95%` | `150 16% 12%` |
| `sky` | Sky | `205 60% 96%` | `210 22% 13%` |
| `blush` | Blush | `350 60% 97%` | `345 14% 13%` |
| `sand` | Sand | `38 45% 93%` | `35 14% 13%` |
| `slate` | Slate | `215 18% 95%` | `220 14% 12%` |
| `plain` | Plain | `0 0% 100%` | `0 0% 9%` |

```
TASK N2 — editor background themes + layout preferences.
Read first: src/lib/generalPrefs.ts (+ its test), src/components/settings/GeneralPrefsProvider.tsx,
src/app/api/preferences/general/route.ts, src/app/settings/general/page.tsx, src/components/notes/PageEditor.tsx
(the wrapper div with `bg-white dark:bg-gray-900` and the `flex-1 overflow-auto` area).

1. generalPrefs.ts: add three keys with defaults and ALLOWED lists
     noteBg:    "paper" | "sage" | "sky" | "blush" | "sand" | "slate" | "plain"   default "paper"
     noteFont:  "serif" | "sans"                                                  default "sans"
     noteWidth: "narrow" | "normal" | "wide"                                       default "normal"
   Keep the total under MAX_GENERAL_PREFS_BYTES (1024): check with the existing size test and add a test that the
   defaults plus the longest values fit. Invalid or missing values fall back to the defaults (existing sanitizer).
2. note-editor.css: define the surface with variables, then one rule per palette for light and for dark:
     .note-surface { --note-bg: 40 33% 98%; background: hsl(var(--note-bg)); }
     .dark .note-surface { --note-bg: 160 16% 12%; }
     .note-surface[data-note-bg="sage"] { --note-bg: 140 25% 95%; }
     .dark .note-surface[data-note-bg="sage"] { --note-bg: 150 16% 12%; }
     ... same for the other palettes (values from the table).
   Width: .note-column { max-width: 46rem (narrow) | 54rem (normal) | 68rem (wide); margin-inline: auto;
   padding: 1.5rem 1.25rem 6rem; } via data-note-width. Font: data-note-font="serif" sets
   .note-content { font-family: var(--font-study-display) } for body text only (headings stay serif already).
3. PageEditor: replace `bg-white dark:bg-gray-900` with `note-surface` and set data-note-bg/-width/-font from prefs.
   Wrap <EditorContent> in <div class="note-column">. Title and tags move inside the same column (see N3 header).
4. Picker UI: a small "Appearance" popover in the Note toolbar (palette dots with a check on the active one, width
   buttons, font toggle). Changing a value calls the existing prefs setter (one write to users/{uid}.generalPrefs).
   Mirror the same three controls on Settings -> General under "Notes".
5. Apply the same `note-surface` and `note-column` to the Notes workspace empty state and to reading mode (N5).
6. Contrast: for every palette, text on background must be AA (>= 4.5:1). Add a unit test that parses the palette
   table from a TS constant (src/lib/notes/noteThemes.ts) and checks the contrast of hsl(var(--foreground)) values
   copied into the test for light (160 30% 10%) and dark (40 20% 94%).
```

**Test:** switch each palette in light and dark; text stays readable; reload and the choice is kept; on a second device the same palette appears.

---

## STEP N3 — A modern toolbar and table tools

**Fixes:** E4, E5, E6, E7, E8. **Cost:** 0.

**Layout (replaces the 30-icon row):**

```
[ Text ▾ ] | B  I  U  S  <>  | A▾  🖍▾ | ≡▾ | • ☑ 1. | 🔗 🖼 ＋Insert▾ | ↶ ↷ |   ........   Appearance ▾  📖 Read  ⋯
```

- **Text ▾:** Normal text, Heading 1 to 4, Quote, Code block. Shows the current block name.
- **A▾ and 🖍▾:** colour grids that use palette tokens (D59). One "None" cell.
- **≡▾:** align left, centre, right, justify (shows the current one, including the default left).
- **＋Insert ▾:** Table, To-do list, Toggle, Callout (4 tones), Divider, Code block, Quote, Image.
- Row is **sticky**, one line, horizontally scrollable on phones (no wrapping, `overflow-x-auto`, hidden scrollbar).
- "Save now" becomes a small status chip ("Saved", "Saving…"). The manual save stays in the `⋯` menu and on `Ctrl+S`.
- Undo and Redo are disabled when nothing to undo (`editor.can().undo()`).

**Palette tokens** (add to `note-editor.css`; values chosen to read well on every theme, **verify**):

```css
.note-surface {
  --note-c-gray:   hsl(220 8% 42%);  --note-c-red:    hsl(2 66% 46%);   --note-c-orange: hsl(24 82% 44%);
  --note-c-green:  hsl(150 45% 30%); --note-c-blue:   hsl(214 70% 44%); --note-c-purple: hsl(268 50% 48%);
  --note-h-yellow: hsl(48 95% 60% / .45); --note-h-green: hsl(142 60% 50% / .35); --note-h-blue: hsl(210 90% 60% / .35);
  --note-h-pink:   hsl(335 85% 65% / .35); --note-h-orange: hsl(28 95% 58% / .38); --note-h-gray: hsl(220 10% 60% / .35);
}
.dark .note-surface {
  --note-c-gray:   hsl(220 10% 68%); --note-c-red:    hsl(2 80% 68%);   --note-c-orange: hsl(26 88% 64%);
  --note-c-green:  hsl(145 45% 62%); --note-c-blue:   hsl(212 85% 70%); --note-c-purple: hsl(268 70% 76%);
}
```

Store `color: "var(--note-c-red)"` in the Color mark and `color: "var(--note-h-yellow)"` in Highlight. The palette list lives in `src/lib/notes/noteColors.ts` (pure, tested).

```
TASK N3 — rebuild the Note toolbar and add table tools.
Read first: src/components/notes/PageEditor.tsx (toolbar block from line ~800, ToolButton), SelectionToolbar.tsx,
src/lib/notes/editorExtensions.ts, src/components/ui/dropdown-menu.tsx, src/components/ui/popover.tsx (create via
the project's existing Radix wrapper pattern if missing).

1. Extract the toolbar into src/components/notes/EditorToolbar.tsx (props: editor, status, onSaveNow, readingMode
   handlers later). PageEditor shrinks; do not change save logic.
2. Build the groups above with Radix DropdownMenu / Popover (already in the project). Every button has aria-label,
   aria-pressed where it toggles, and a title that includes the shortcut. Icons from lucide-react.
3. src/lib/notes/noteColors.ts: TEXT_COLORS and HIGHLIGHT_COLORS = [{ id, label, value: "var(--note-c-red)" }, ...],
   plus colorLabelFor(value) which also recognises old hex values (shows "Custom"). Test: ids unique, values are var()
   tokens, unknown value -> "Custom".
4. Commands to use (all exist in Tiptap 3): toggleHeading({level}), setParagraph, toggleCodeBlock (NOT setCodeBlock),
   setColor/unsetColor, toggleHighlight({color})/unsetHighlight, setTextAlign, toggleUnderline, toggleBulletList,
   toggleOrderedList, toggleTaskList, setHorizontalRule, insertTable({rows:3,cols:3,withHeaderRow:true}).
   Alignment: show the active alignment by `editor.getAttributes(<current block>).textAlign ?? "left"`.
5. Selection toolbar (bubble): replace the hard-coded hex COLORS with the shared palette, add Underline and the same
   highlight colours; keep it for selections only.
6. Table tools: a floating strip that shows only when editor.isActive("table"), positioned above the table with the
   same code the selection toolbar uses. Buttons: add row above/below (addRowBefore/addRowAfter), add column
   left/right (addColumnBefore/addColumnAfter), delete row, delete column, header row (toggleHeaderRow), merge/split
   cells (mergeCells/splitCell, shown when canMerge/canSplit), cell colour (see 7), delete table (deleteTable, with a
   confirm). On phones the strip scrolls sideways.
7. Cell colour: extend TableCell and TableHeader with a `backgroundColor` attribute (parse from data-bg, render as
   style="background-color: <token>"), using the HIGHLIGHT_COLORS tokens. Add the attribute to the schema test.
8. Code block (fixes E5): toggleCodeBlock; give the Insert menu a Code block item with the `SquareCode` icon and keep
   `Code` for inline code. Language picker and copy button come in N4.
9. Keyboard: Ctrl/Cmd+Alt+1..4 headings, Ctrl/Cmd+Shift+8/7 lists, Ctrl/Cmd+Shift+9 to-do (Tiptap defaults),
   Ctrl/Cmd+U underline. Add them to docs/keyboard-shortcuts.md.
10. Tests: noteColors; a pure helper activeBlockLabel(editorState-like) returning "Normal text" | "Heading 2" | ...
    Component tests only if the project already has them.
```

**Test:** every old toolbar action still works; the table strip appears inside a table and nowhere else; highlight picks a colour and it stays readable in dark mode; alignment shows "left" as active on a new paragraph; on a 360px screen the toolbar scrolls and nothing wraps.

---

## STEP N4 — Block polish

**Fixes:** E5, E10, E11, to-dos and toggles beyond the CSS in N1.

```
TASK N4 — polish the individual blocks.
Read first: src/lib/notes/callout.ts, src/lib/notes/editorExtensions.ts, src/components/ui/ResizableImage.ts,
src/lib/richTextUrls.ts, src/components/notes/SlashMenu.tsx.

1. Callout: tones info | note | warning | success | danger; extend the type of setCallout and the CSS in N1. Add a
   small tone/emoji switcher that appears when the cursor is inside a callout (reuse the floating strip from N3).
   Emoji comes from a fixed list of 12 (no free text) and is stored in the existing `emoji` attribute.
   Old callouts (no danger/note) keep working.
2. To-do list: keep native input (accessible). Add: drag-free reorder is NOT needed. Add a progress chip "3/5" at the
   end of the list's first line only when the list has 3 or more items (computed in the node view, not stored).
   Behaviour: Enter on an empty item exits the list (Tiptap default), Tab/Shift+Tab nest (nested: true is on).
3. Toggle: default-open when created from the slash menu; Enter in the summary moves into the content; the summary
   shows a placeholder "Toggle title". Confirm persist: true saves the open state (v11.2 set it).
4. Code block: replace the plain node with a ReactNodeViewRenderer view (CodeBlockView.tsx) that shows a language
   <select> (common languages from `lowlight`'s `common`, plus "Plain text") and a Copy button (navigator.clipboard,
   toast on success). Language is stored in the existing `language` attribute. Syntax colours: add a few token rules
   under .note-content .hljs-* using the same palette tokens so it works in light and dark.
5. Images: use ResizableImage (already in the repo) instead of the plain Image in createNoteExtensions. Keep the
   https-only rule (urlPrompt) and block data: images on paste (already done). Add alignment (left/centre/right) via
   a `data-align` attribute and CSS (margin auto for centre).
6. Slash menu: add the "+" insert button on an empty line (finding left over from v11.2: it does not exist). It
   opens the same slash menu. Add the new items: Callout (4 tones), Toggle, Divider, Table, Code block, To-do.
7. Schema test: build the schema with the changed extensions, load every template and a document that contains each
   new attribute (tone danger, cell backgroundColor, image align).
```

**Test:** callout shows its emoji, switching tone changes the colours; code block has a language list and a Copy button; an image can be resized and centred; nothing from older pages disappears.

---

## STEP N5 — Reading mode

**Fixes:** E13. **Cost:** 0 (never writes).

**Behaviour:**

- Button "Read" in the toolbar and key **`Alt+R`** (local handler; the global shortcut system ignores Alt combos, so no clash). **`Esc`** leaves reading mode.
- The editor becomes non-editable (`editor.setEditable(false)`), toolbar, tags editor, status chips and "stored in" row are hidden; a slim top bar remains: page title (small), reading progress bar, text size `A-` `A+`, palette picker, "Edit".
- Comfortable typography: 18px, line height 1.85, column 44 to 50 characters wider than the editing column, generous top and bottom space; to-do checkboxes stay read-only (v1); toggles still open and close.
- Optional right rail on wide screens: **Outline** of headings (click to scroll). Built from the document headings, no extra data.
- Hides the app sidebar and header too, so the page fills the screen: AppShell already has `focusMode`; expose it through a small context (`useAppChrome().setFocusMode(true)`) so Note can request it. The collapsible sidebar state is untouched.
- State is in memory per page visit. Remember the last choice for this device in `localStorage` key `sl:note-reading` (try/catch), never in Firestore.
- If the page is loading, has a load error or a conflict, the button is disabled.

```
TASK N5 — reading mode.
Read first: src/components/notes/PageEditor.tsx, src/components/layout/AppShell.tsx (focusMode prop),
src/lib/notes/noteThemes.ts (from N2), src/app/note-editor.css.

1. Add src/components/layout/AppChromeContext.tsx with { focusMode, setFocusMode }. AppShell reads it (keep the
   existing `focusMode` prop working: either one hides the chrome). Export a hook and a provider used inside AppShell.
2. PageEditor: `const [reading, setReading] = useState(false)`. Entering: flush any pending save first
   (controller.flush()), setEditable(false), setFocusMode(true). Leaving: setEditable(true), setFocusMode(false).
   Always restore on unmount (effect cleanup) so the app chrome cannot get stuck hidden.
3. Add ReadingBar.tsx (title, progress, font size 90..130% in 10% steps stored in component state, palette picker,
   Edit button). Progress = scrollTop / (scrollHeight - clientHeight) of the scroll container, throttled with rAF.
4. Add OutlineRail.tsx: headings from editor.getJSON() (level 1..3, text only) re-computed on `update`, debounced
   200 ms. Hidden below 1280px.
5. CSS: [data-reading="true"] .note-content { font-size: 1.125rem; line-height: 1.85; } and a wider reading column.
6. Keyboard: Alt+R toggles, Esc leaves. Add both to docs/keyboard-shortcuts.md.
7. Guard: reading mode must not call controller.change(). Add a unit test on the pure outline builder
   (headings with empty text are skipped, nested levels keep order).
```

**Test:** open a long page, press `Alt+R`: sidebar and toolbar disappear, text is larger, progress bar moves, outline appears on a wide screen; `Esc` returns with the cursor position preserved; reload keeps no unsaved changes lost.

---

## STEP N6 — Drag and drop for pages (reorder and make sub-pages)

**Fixes:** E14, E15. **Cost:** one Firestore write per drop; 0 reads.

**Behaviour:**

- Drag a row by its **grip** (shown on hover, always shown on touch) or the whole row on desktop.
- The pointer position inside the row you hover decides the intent:
  - **top 28%** → place **before** that page (same parent),
  - **bottom 28%** → place **after** it (same parent),
  - **middle 44%** → make it a **sub-page** (last child). Hovering 600 ms over a collapsed page expands it.
- A blue line shows before/after (indented to the depth where it will land); a highlighted outline shows "inside".
- Dragging a page with sub-pages moves the whole branch (children hidden while dragging).
- Dropping into your own branch, or deeper than 8 levels, shows a "not allowed" cursor (uses the existing `canMove`).
- Dropping on the empty area under the list, or on the "Pages" heading, moves the page to the **top level**.
- Touch: long-press 250 ms on the grip, auto-scroll near edges (dnd-kit default).
- Keyboard and menu paths stay (`Alt+↑/↓`, Tab/Shift+Tab indent/outdent, "Move to…").
- One `movePage` call per drop (optimistic, rolled back with a toast on failure). Sibling order numbers are rebalanced only when `orderBetween` has no room.

```
TASK N6 — pointer drag and drop for the Note page tree.
Read first: src/components/notes/PageTree.tsx, src/components/notes/notesStore.tsx (movePage),
src/lib/notes/tree.ts (canMove, orderBetween, outdentTarget, effectiveParents, MAX_DEPTH) and its test,
src/components/dnd/SortableList.tsx (sensor setup to copy), src/components/notes/NotesWorkspace.tsx.

1. Pure logic first, in src/lib/notes/treeDrop.ts (+ treeDrop.test.ts):
     type DropIntent = "before" | "after" | "inside";
     dropIntentFor(rect: {top:number; height:number}, pointerY: number): DropIntent   // 28% / 44% / 28%
     resolveDrop(pages, activeId, overId | "root", intent): { ok: true; parentId: string | null; order: number;
         rebalance?: Array<{ id: string; order: number }> } | { ok: false; reason: "self" | "descendant" | "depth" | "same" }
   Rules: never into itself or its own subtree; respect MAX_DEPTH using canMove; "inside" appends after the last
   child; "before"/"after" use orderBetween on the target's siblings (visible, active siblings only); "same" when the
   result equals the current parent and position (no write). Tests: every intent, root drop, descendant refused,
   depth limit, no-op drop, rebalance when two orders are equal, archived/trashed siblings ignored.
2. PageTree: wrap in <DndContext sensors={[PointerSensor distance 6, TouchSensor delay 250 tolerance 8,
   KeyboardSensor]} collisionDetection={pointerWithin} onDragStart/Over/End/Cancel>. Each row uses useDraggable and
   useDroppable with the same id (the page id). Put the drag listeners on the grip (GripVertical icon) so scrolling
   on touch still works; on desktop also allow the whole row with the distance constraint.
3. Track `overId` and the intent in state while dragging (update on onDragMove using the over row's
   getBoundingClientRect and the pointer Y). Render the indicator: a 2px line (before/after) with left padding =
   depth * indent, or a rounded outline (inside). Hide the dragged branch with `hidden` and show a DragOverlay with
   the title and an icon (limit text to one line).
4. Auto-expand: if intent is "inside" and the over row is collapsed with children, expand it after 600 ms (clear the
   timer on leave/drop).
5. Root drop: a droppable "Drop here to move to the top level" strip under the list (only visible while dragging)
   and the "Pages" header as a droppable with id "root".
6. onDragEnd: call resolveDrop. If ok and not "same": `await movePage(uid, activeId, parentId, order)`; when
   `rebalance` is present, apply it in ONE batched write (extend the store with movePageWithRebalance, max 25
   documents). If not ok, show a short toast ("Can't move a page into itself" / "Too many levels"). Never show success
   if the write failed (the store already rolls back).
7. Accessibility: dnd-kit announcements in plain words ("Picked up <title>. Over <title>, will become a sub-page.");
   keep role="tree", aria-grabbed is not used (deprecated). The grip button has aria-label "Drag to move <title>".
8. Tab / Shift+Tab on a focused row = indent / outdent (reuse indentTarget/outdentTarget); add to the docs.
9. Archive view and Favorites/Recent lists are not draggable.
10. Do not add a new dependency; reuse @dnd-kit/core, utilities.
```

**Test:** drag a page onto the middle of another → it becomes a sub-page and the parent expands; drag between two pages → blue line and the new order survives reload; drag a branch under its own child → "not allowed"; drag to the empty area → top level; on a phone, long-press the grip and drag; a failed write (turn off the network) rolls the row back and shows an error.

---

## STEP N7 — Templates redesign

**Fixes:** E12. **Cost:** 0 extra reads (templates are code; "My templates" is the existing list).

**New picker:**

- Gallery with category chips: **All, Study, Work, Personal, Planning** and a search box.
- Each card: a coloured top band (colour from the template), large emoji, name, one-line description, and a tiny skeleton preview (lines and a table or checklist shape drawn with CSS, not images).
- First card is **Blank page**. A **Preview** side panel (desktop) renders the template with the real editor styles (a read-only Tiptap with the same extensions, lazy-loaded) before you create it.
- Keyboard: arrow keys move between cards, Enter creates.
- "My templates": same cards, with rename and delete in a `⋯` menu.

**Better content** (use the new blocks from N1/N4; all under 20 KB, no empty text nodes, dates in local time as in v11.2):

| Template | Contents |
|---|---|
| General study notes | Title, callout "Goal of this session", Key ideas (bullets), Questions (to-dos), Summary toggle |
| Lecture notes | Header table (Course, Date, Lecturer), Cornell-style two-column table (cues / notes), Summary callout |
| Cornell notes **(new)** | Cue column, Notes column, Summary row |
| Exam revision plan **(new)** | Table of days x topics, to-do list, callout "Past paper rule" |
| Book summary **(new)** | Callout "One sentence", chapters in toggles, quotes, action to-dos |
| Flashcard table **(new)** | Question and answer table, toggle answers |
| Meeting notes | Attendees, agenda to-dos, decisions callout, action items table |
| Daily journal | Mood and gratitude callouts, top-3 to-dos, evening reflection |
| Weekly planner | 7-column table with header row, goals to-dos, weekly review toggle |
| Weekly review **(new)** | Wins, blockers, next-week focus |
| Project planner | Goal callout, milestones table, risks toggle, to-dos |
| To-do list | Priorities with nested to-dos |

```
TASK N7 — templates redesign.
Read first: src/lib/notes/templates.ts (+ test), src/components/notes/TemplatesDialog.tsx,
src/components/notes/notesStore.tsx (applyTemplate), src/lib/notes/editorSchema.test.ts.

1. NoteTemplateDefinition: add category ("study" | "work" | "personal" | "planning"), accent (a palette key such as
   "blue"), and keep id/name/icon/description/doc builder. Keep every existing template id so saved references work.
2. Rewrite the builders with the helpers (add helpers callout(tone, emoji, ...), toggle(summary, ...),
   table(header[], rows[][]), todo(text, checked?)). Never create empty text nodes (the helper text("") returns null,
   as fixed in v11.2).
3. Add the 5 new templates above. Add a "blank" built-in entry that creates an empty page (no document).
4. TemplatesDialog: new layout (category chips, search, cards with colour band and skeleton), preview panel with a
   lazily imported read-only editor (dynamic import, never mounted until a card is focused/hovered for 250 ms).
   max-w-4xl on desktop, full-screen sheet on phones.
5. Tests: unique ids; every template builds valid JSON for the real schema (reuse editorSchema.test helper); each
   encoded body < 20 KB; no empty text nodes; categories are valid; search by name and description finds items.
```

**Test:** the picker looks like a gallery, the preview matches the created page, each template renders correctly in light and dark, and a page made from a template opens with working to-dos, table and toggles.

---

## STEP N8 — More editor functions (modern feel)

**Fixes:** "more functional and modern". Pick what you want; each item is independent.

| Item | What | How |
|---|---|---|
| **Block handle and "+"** | A grip at the left of every block: drag to reorder blocks, menu with Turn into, Duplicate, Delete, Colour | `@tiptap/extension-drag-handle-react` (MIT, 3.35.2). Hidden on phones (menu on long-press instead). |
| **Word count and reading time** | Footer: "812 words · 4 min read", selection count while selecting | `@tiptap/extension-character-count` |
| **Outline panel** | Collapsible "On this page" list on wide screens in edit mode too | `@tiptap/extension-table-of-contents` or the pure outline builder from N5 |
| **Smart typing** | Curly quotes, arrows (`->` → `→`), `(c)` | `@tiptap/extension-typography` |
| **Sub/superscript** | x², H₂O for science notes | `@tiptap/extension-subscript`, `-superscript` + toolbar items |
| **Link bubble** | Click a link shows a small card: open, edit, remove | custom small component using existing `askForUrl` (https/mailto only) |
| **Page icon and header** | Emoji next to the title (stored in the encrypted page text, not in Firestore metadata) | small emoji picker with a fixed list; title becomes a 32px display heading |
| **Find in page** | `Ctrl+F` style search inside the note with highlight and next/previous | small ProseMirror decoration plugin (no dependency); optional |
| **Status bar** | Saved state, word count, "Stored in Firebase/Drive" chip move here from the header | reuse the existing status chips |
| **Better empty state** | Hints ("Press / for blocks"), recent template shortcuts | CSS + small component |
| **Lazy loading** | Load the editor and lowlight only on Note routes | `next/dynamic` for `PageEditor`, load `common` languages lazily |

```
TASK N8 — add the chosen editor functions.
Read first: src/lib/notes/editorExtensions.ts, src/components/notes/PageEditor.tsx, package.json,
src/lib/notes/editorSchema.test.ts.

For each chosen item: 1) install the exact same version as the other Tiptap packages (3.35.2; check `npm ls`
afterwards that there is still ONE copy of @tiptap/core and @tiptap/pm), 2) register it in createNoteExtensions(),
3) extend the schema test so a broken import cannot ship, 4) add the toolbar or footer UI, 5) run
`npm run build` to confirm the bundle compiles (report the size of the /notes route).
Never store anything new in Firestore metadata: titles, icons and text stay inside the encrypted body.
```

---

## STEP N9 — Tests, docs, manual checklist

```
TASK N9 — close the loop.
1. Unit tests added in N2 (prefs + palettes), N3 (colours), N5 (outline), N6 (treeDrop), N7 (templates), N4/N8
   (schema). Run `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`. Report the real output.
2. docs/keyboard-shortcuts.md: Alt+R, Esc, Tab/Shift+Tab in the tree, Ctrl+Alt+1..4, the new toolbar shortcuts.
3. docs/security.md: palette tokens only (no user CSS), no HTML injection (still only Tiptap nodes), reading mode
   never writes.
4. docs/firestore-budget.md: add the new rows (theme change = 1 write, drag drop = 1 write, 0 reads) and paste
   measured numbers from window.__fsUsage() if available.
5. README of the Note section: list the files (note-editor.css, noteThemes.ts, noteColors.ts, treeDrop.ts,
   EditorToolbar.tsx, ReadingBar.tsx, OutlineRail.tsx).
```

**Manual checklist (do on your real account, light and dark, desktop and 360px phone):**

1. Heading 1 to 4 look different from body text; bullet and numbered lists show markers.
2. Table: insert, add row and column, delete row and column, toggle header, merge cells, resize a column, delete table.
3. Highlight in three colours and text colour in three colours; check dark mode.
4. Alignment: left, centre, right, justify on a paragraph, a heading, a list item and inside a table cell.
5. To-do: tick, untick, nested items, Enter on an empty item leaves the list.
6. Toggle opens and closes and remembers its state after reload; callout tones and emoji.
7. Code block: language, copy, toggle off with the toolbar button.
8. Each background palette in light and dark; reload; second device shows the same.
9. Reading mode: `Alt+R`, outline, text size, progress, `Esc`; nothing is saved while reading.
10. Templates: browse, preview, create from each; page looks right.
11. Drag and drop: reorder, make sub-page, move to top level, refuse into own branch, on a phone with long-press, failure rollback.
12. Old pages still open and look right; a page that was saved with old hex colours still shows its colours.

---

## 5. Risks and things to check

- **Visual CSS is unverified.** The starter CSS was written against the real Tiptap DOM, but nothing was opened in a browser. Expect small spacing tweaks (marked **verify**).
- **Colour tokens in saved notes.** `var(--note-c-red)` only resolves inside `.note-surface`. Copy and paste into other apps will lose colour, and the read-only renderers outside Note (for example summaries) do not define the tokens. Either keep colours Note-only (recommended) or define the same variables on `:root`.
- **`attr(emoji)` in CSS** needs the attribute in the HTML. If it is missing, render `data-emoji` in `callout.ts`.
- **Drag handle package** adds a dependency; check the bundle size of `/notes` before and after.
- **Stored `depth`** on descendants is not rewritten when a branch moves (v11.2 decision D52 computes depth from the tree). Keep it that way; do not start writing the whole subtree on every drop.
- **Preferences size:** the general preferences map is capped at 1 KB; N2 adds three short keys. If more preferences are planned, raise the cap in the same step and in the API route.

## 6. Definition of done (every step)

1. `npx tsc --noEmit` has zero errors, `npm test` is green, `npm run lint` runs clean for the touched files.
2. The manual test of the step passes in light and dark on desktop and on a 360px screen.
3. No new Firestore reads on the hot path; at most one write per user action.
4. No hard-coded white, gray or hex surfaces in Note code.
5. The report lists files changed, real command output, the read and write cost, and anything uncertain.

## 7. Quick summary

- **Why things look broken:** the Note editor uses `prose` classes that do not exist in your project, and no stylesheet covers tables, to-dos, toggles or highlight. **N1 fixes most of it.**
- **Background colour:** 7 theme palettes, default **Paper**, saved in your general preferences (**N2**).
- **Toolbar, table tools, colours, alignment:** rebuilt in **N3**; blocks polished in **N4**.
- **Reading mode:** **N5** (`Alt+R`, outline, bigger text, nothing saved).
- **Drag and drop:** **N6**, built on the `@dnd-kit` you already have, with drop-before, drop-after and drop-inside (sub-page).
- **Templates:** gallery, preview, and 5 new templates (**N7**).
- **Build order:** N1, N2, N4, N3, N5, N6, N7, N8, N9.
