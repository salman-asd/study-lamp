# Study Lamp: Notes bar, find and replace, templates, sidebar motion

Step-by-step prompts for your coding agent · 31 December 2026

## How to use this

Run one step at a time, in order. Paste the shared rules first, then the step. Test and commit before the next one. Steps 4 and 5 are the largest. Step 7 is independent and can run at any time.

## What the code does today

- The phone Notes bar (`PhoneNoteBottomBar` in `NotesWorkspace.tsx`) has Menu, Notes, New, Find, Read. Find only leaves the page and focuses the page-list search.
- New always creates a top-level page. `createNewPage` already accepts a parent id.
- There is no find and replace in the editor.
- Templates always create a new page.
- Focus mode is desktop only. On phones, only reading mode uses it.
- The desktop sidebar animates its width, but its contents swap instantly between wide and icon layouts. In focus mode it is removed at once.

## Read and Focus

|  | Read | Focus |
| --- | --- | --- |
| Purpose | Consume a note | Write without distraction |
| Editing | Off | On |
| App chrome | Hidden | Hidden |
| Extras | Text size, progress, colours, copy note | Exit button, Esc |
| Devices | Phone and desktop | Desktop only |

Both are worth keeping: Read protects against accidental edits, especially by touch. Focus gives writing space. Keep the two, and make their labels say the difference.

## Shared rules (paste with every step)

```
Project: Study Lamp. Next.js 16 App Router, React 19, Tailwind 4, Tiptap 3.35.2, Firebase free plan.
Read every file you will change before editing. Never invent APIs or paths.
Smallest change that does the task. No new animation or editor library.
Animate transform, opacity and translate where possible. Honour prefers-reduced-motion.
Touch targets at least 44 px. Full keyboard and screen reader support.
Keep autosave, offline drafts, encryption, the tab lock and read-only behaviour unchanged.
Add node:test tests for pure logic. Run npm run typecheck, npm run lint, npm test, npm run build.
Report real output, files changed, and what you could not check.
```

## Step 1: reorganize the Notes bar

```
Read: components/notes/NotesWorkspace.tsx, InsertPlusButton.tsx, SelectionToolbar.tsx,
components/layout/useAutoHideChrome.ts, app/globals.css.

1. Move PhoneNoteBottomBar into components/notes/NoteBottomBar.tsx.
2. Remove the Find (page search) action and pendingSearchFocusRef. Keep the search box in the
   page list: users reach it with the Notes button.
3. Layout: Menu, Notes, New (centre, raised primary button), [slot for Replace, step 5], Read.
   Until step 5, show four evenly spaced items. Keep the text labels.
4. Press feedback: icon scales to 0.9, and a soft pill fades in behind it (160 ms).
   These are actions, not tabs, so do not add a sliding active indicator.
5. Keep the bar mounted. When the keyboard, reading or focus mode hides it, move it out with
   the CSS `translate` property over 220 ms and set `inert`. Do not use `transform`:
   data-chrome-bar already uses it for scroll hiding.
6. InsertPlusButton and SelectionToolbar measure [data-chrome-bar="note-nav"]. Make both ignore
   a hidden or inert bar, so no empty gap or overlap appears.
```

## Step 2: the + New menu with open and close animation

```
Read: NoteBottomBar, NotesWorkspace.tsx, notesStore.tsx (createNewPage, MAX_PAGES),
PageTree.tsx, components/layout/CreateSheet.tsx, the sl-fab-* CSS in globals.css.

1. New opens a menu above the bar: New page, New subpage, From template.
2. New page creates a top-level page. New subpage creates a child of the open page
   (createNewPage(uid, selectedPageId)). Disable it, with a short reason, at depth 8
   or at the page limit.
3. From template opens the templates dialog.
4. Open: + rotates 45 degrees into x, backdrop fades in, options rise with a 40 ms stagger.
5. Close: play the reverse, then unmount. Use data-state open / closing, as CreateSheet does.
6. Close on backdrop tap, Escape, selection, route change, and when the bar hides.
   Rapid taps must never leave a stuck backdrop.
7. role="menu", arrow keys, focus returns to New, aria-expanded on the button.
8. Use the same three choices in the desktop page list and the empty state.
```

## Step 3: templates in an existing page

```
Read: TemplatesDialog.tsx, lib/notes/templates.ts and its test, PageEditor.tsx,
notesStore.tsx (createPageWithContent), lib/notes/data.ts (loadTemplateBody).

1. Give TemplatesDialog a mode: "new-page" or "apply-to-page".
2. Add "Insert template" to the editor's slash menu and page actions. Render this mode from
   PageEditor so it has the editor instance.
3. Empty page: fill it directly. Set the title only if it is still "Untitled".
4. Page with content: ask "At cursor", "At end" or "Replace page". Default is At cursor.
5. Replace page needs a confirm step. Every choice is one transaction, so one Undo reverts it.
6. Never split a table cell or code block: insert after the enclosing block.
7. Hide the action when the page is read-only, in reading mode, or locked by another tab.
8. Check the large-page limit before inserting. Both built-in and saved templates must work.
```

## Step 4: find and replace engine

```
Read: lib/notes/editorExtensions.ts, editorSchema.test.ts, CodeBlockView.tsx, PageEditor.tsx.

Build a small Tiptap extension in lib/notes/findReplace.ts, with no UI.
1. Search each text block as one string, so a match spanning bold or links is found.
   Include headings, lists, tables, toggles, callouts and code blocks.
2. Options: match case, whole word. No regex in this version.
3. Unicode: compare Bengali text correctly (NFC on both sides, with positions mapped back to
   the original). Whole word treats letters, combining marks and digits as word characters.
4. Highlight matches with decorations, not by changing the text selection. One active match.
5. Commands: setQuery, next, previous, replaceCurrent, replaceAll, clear.
6. Replace keeps the formatting at the start of the match. Replace all runs from the end of
   the document, in one transaction, so one Undo reverts it.
7. Recompute after edits, debounced 150 ms. Cap highlights at 2,000 and say when capped.
8. No replacing when the editor is not editable.
Tests: split marks, Bengali conjuncts, case, whole word, empty replacement,
replacement containing the query, adjacent matches, tables, code blocks, one-step undo.
```

## Step 5: find and replace panel

```
Read: the step 4 extension, PageEditor.tsx, EditorToolbar.tsx, ReadingBar.tsx, NoteBottomBar.

1. A slim panel stuck under the toolbar at the top, so the phone keyboard never covers it.
2. Find field, "3 of 12" counter, previous, next, close. A chevron opens the Replace row
   with Replace and Replace all. Toggles for case and whole word.
3. Open with Ctrl/Cmd+F (find), Ctrl+H or Cmd+Alt+F (replace), a desktop toolbar button,
   and a "Replace" item in the phone bar's fourth slot with a replace icon, not a magnifier.
4. Prefill from selected text. Enter = next, Shift+Enter = previous, Escape = close and
   return the cursor to the editor. Escape must not also leave focus or reading mode.
5. Scroll the active match into view below the panel. Open a collapsed toggle that holds it.
6. Show a toast after Replace all: "Replaced 12 matches", with Undo.
7. Reading mode and read-only pages: find only.
8. Slide and fade over 180 ms, both opening and closing. Clear highlights on close and on
   page change.
```

## Step 6: make Read and Focus clear

```
Read: PageEditor.tsx (applyReading, focus button, Escape handling), ReadingBar.tsx.

1. Keep both modes. Tooltips: "Read: no editing (Alt+R)" and "Focus: write without distractions".
2. Keep Focus desktop only.
3. Fade and slide the header, toolbar and reading bar when switching (200 ms),
   without moving the reader's scroll position.
4. Leaving Read restores the earlier Focus state (keep the current behaviour and test it).
```

## Step 7: fluid main sidebar

```
Read: components/layout/Sidebar.tsx, SidebarFooter.tsx, AppShell.tsx.

1. Desktop collapse: stop swapping two layouts. Keep one set of rows, keep icons at a fixed x,
   and fade labels out (120 ms) while the width animates (280 ms,
   cubic-bezier(0.22,1,0.36,1)). Fade labels in after the width is mostly open.
2. Hidden labels stay available to screen readers. Rail tooltips still work.
3. Settings and admin sections open and close by animating grid-template-rows.
4. Focus mode: keep the sidebar mounted, animate its width to 0, and set inert.
5. Phone drawer: keep the slide, add swipe-left to close that follows the finger.
6. Each page renders its own AppShell, so nothing may animate on a plain route change.
7. Width changes reflow the page. Test a long note for jank and report it.
```

## Step 8: check everything

```
Check 320, 360, 390, 430, 767, 1024 and 1440 px, light and dark, reduced motion,
Android and iOS keyboard if available, offline, a very long note, Bengali text.
Try: rapid New taps, subpage at depth 8, insert template then Undo, Replace all then Undo
then reload, find in reading mode, a page open in two tabs, scroll-hide, the page tour.
```
