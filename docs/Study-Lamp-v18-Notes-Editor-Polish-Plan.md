# Study Lamp v18: Note page polish (cursor, formatter, phone navigation, motion, Read and Focus)

Based on `salman-asd/study-lamp`, branch `dev`, commit `a82c9be` (2026-12-30).

**Checked:** the code was read, and the formatter and language detection were run on sample text in a scratch copy. **Not checked:** the app was not run in a browser or on a phone. Items marked **(verify)** need that.

## Order of work

| Step | Your item | What | Size |
|---|---|---|---|
| S1 | 1 | Arrow cursor on the code block scrollbar | XS |
| S2 | 7 | Hand cursor on the plus button | XS |
| S3 | 2 | Fix the code formatter | M |
| S4 | 8 | Read and Focus: clear roles, visible exit | S |
| S5 | 5 | Phone navigation bar for Note | L |
| S6 | 6 | Hide bars on scroll down, show on scroll up | M |
| S7 | 3 | Transitions between views | M |
| S8 | 4 | End-of-note effect | S |

S5 comes before S6 because S6 animates the bars that S5 creates. One step per commit.

## Paste this before every prompt

```
Project: Study Lamp (Next.js 16 App Router, React 19, Tailwind 4, Tiptap 3). Branch: dev.
Rules:
- Read AGENTS.md, then the files listed in the task, before editing. Never invent APIs.
- Smallest change that does the task. No new npm dependency. No unrelated refactors.
- Motion: transform and opacity only, 150 to 250 ms, respect prefers-reduced-motion.
- Do not bring back the collapsing note header. It caused a scroll flicker loop.
- Add node:test tests for pure logic. Run npx tsc --noEmit, npm run lint, npm test.
  Report the real output. Say what you could not check.
- UI: check 360, 768, 1024, 1280 px, light and dark.
```

---

## S1. Code block scrollbar shows the text cursor

**Cause (likely):** the `pre` sits inside the editable area, so its scrollbar inherits the I-beam.
**Recommendation:** arrow cursor on the `pre`, I-beam only on the code.

```
TASK S1. Read: src/app/note-editor.css (.sl-codeblock pre rules), src/components/notes/CodeBlockView.tsx.
In the editor, hovering a code block scrollbar (horizontal or vertical) shows the I-beam. It must show
the default arrow. Set cursor: default on .note-content .sl-codeblock pre and cursor: text on its code
element. Move the pre padding onto code, with width: max-content and min-width: 100%, so clicking
anywhere in the code area still places the caret. Keep wrap mode (data-wrap="true") at width: auto.
Check: both scrollbars, long lines, wrap on and off, fixed block height, click at the end of a line.
```

## S2. Plus button shows the text cursor

**Finding:** the insert button (`InsertPlusButton.tsx`) and the table add buttons already set `cursor-pointer`, so I could not find the cause by reading. Something may be lying over the button.

```
TASK S2. Read: src/components/notes/InsertPlusButton.tsx, TableAddHandles.tsx, src/app/globals.css
(cursor rules), src/app/note-editor.css.
Hovering the plus icon in the note editor shows the I-beam. First reproduce it in a browser. At the
pointer position, log document.elementFromPoint(x, y) and its computed cursor, for the centre and the
edges of the button. Fix the element that is really on top (z-index, pointer-events, or its cursor
rule). Do not only add !important. If it does not reproduce, say so and ask which plus button and which
browser. Check: left-gutter button on desktop, compact button under 768 px, table row and column plus.
```

## S3. Code formatter

I read "formatter" as the **code block formatter**. If you meant the paintbrush (format painter), that is a different fix.

**Found by running it:**

| Input | Result today | Cause |
|---|---|---|
| SQL Server procedure with `@id` | Parse error | `sql-formatter` is called with the generic `sql` dialect |
| `SELECT` with `[Emp Name]` | Parse error | Same |
| XML (`.csproj` style) | Broken tag layout | The HTML parser is used for XML |
| C# | "Not available", detected as TypeScript | `csharp` is missing from detection |
| Small TypeScript interface | Detected as CSS | Detection scoring |

With the `transactsql` dialect, both SQL samples formatted.

```
TASK S3. Read: src/lib/notes/codeFormatter.ts, codeDetection.ts and their tests, codeLanguages.ts,
CodeBlockView.tsx (switchToFormatted).
1. SQL: try sql-formatter dialects in order: transactsql, sql, postgresql, mysql. Use the first that
   does not throw. If all fail, show the line and column from the first error.
2. XML: stop using Prettier's html parser for xml. Write a small pure indenter that only changes
   whitespace between tags and keeps the declaration, comments, CDATA and text content. If the input is
   not well formed, keep the original and show a message. HTML keeps Prettier.
3. Detection: add csharp to DETECTABLE_LANGUAGES, and add clear hints that win over highlightAuto
   (C#: "namespace", "using System", "public class"; TypeScript: "interface X {", typed "const x: T";
   SQL: "SELECT ... FROM", "CREATE PROCEDURE"). Never override a language the user picked.
4. C# formatting stays unsupported (no new dependency). Keep the clear message.
5. Tests: the five cases above, plus Original and Formatted switching back and forth with no text loss.
```

## S4. Read mode and Focus mode

**They are not the same.** Read locks editing and adds text size, progress and an outline. Focus keeps editing and only hides the side panels.

**Why the exit is hard to find:** the Focus exit button is in the note header, which scrolls away, and phones have no Esc key. Read mode's exit is a button labelled **Edit**, which does not read as an exit.

**Recommendation:** keep both on desktop. On phones keep only Read, because S5 and S6 already give the space that Focus would give.

```
TASK S4. Read: PageEditor.tsx (applyReading, focus button, Escape handler), ReadingBar.tsx,
AppChromeContext.tsx, AppShell.tsx.
1. Below 768 px hide the Focus button. Reading mode stays.
2. Focus mode (768 px and up): show a fixed "Exit focus (Esc)" pill in the top right that does not
   scroll away. Remove it when focus ends.
3. ReadingBar: rename "Edit" to "Done reading" with an X icon. It must stay visible while scrolling at
   360 px.
4. Entering Read while in Focus, then leaving Read, returns to Focus. Today it always turns focus off.
5. Leaving the note or reloading must never leave the app with hidden navigation and no exit.
Check: Alt+R, Esc with a menu or dialog open (the dialog closes first), reload while reading.
```

## S5. Phone navigation bar for Note

**Today:** two stacked top bars ("☰ Note" and "Pages") take about 80 px, and the bottom bar is hidden while a note is open.

**Design (under 768 px):**

```
Note list                         Note open
+-------------------------+       +-------------------------+
| ☰  Search notes...      |       | Title          tag  ... |
| page tree               |       | formatting toolbar      |
|                         |       | note text               |
| [app bottom bar]     +  |       | Menu Notes (+) Find Read|
+-------------------------+       +-------------------------+
```

- The list becomes a full screen, not a drawer.
- The note bar is flat and labelled. The text gets matching bottom padding, so nothing is covered.
- When the keyboard is open the bar hides, and the formatting tools take that space.

```
TASK S5. Read: AppShell.tsx (flush branch), BottomNav.tsx, NotesWorkspace.tsx, AppChromeContext.tsx,
SelectionToolbar.tsx, src/lib/notes/toolbarPosition.ts.
Under 768 px only; leave desktop and tablet layout unchanged.
1. Remove the "Note" top bar (AppShell flush) and the "Pages" bar (NotesWorkspace).
2. With no page selected, show the page list full screen, with the app menu button (keep its attention
   dot) beside the search field. Keep the global bottom bar there.
3. With a page open, add NoteBottomBar: Menu (app drawer), Notes (back to the list), New (centre),
   Find (list with search focused), Read. 44 px targets, icon plus short label, aria-labels.
4. Phone back button from a note returns to the list, not out of the app. Deep link /notes/{id} works.
5. Add bottom padding to the editor equal to the bar height plus the safe area.
6. A bottom-docked selection toolbar sits above the bar, or on the keyboard when the bar is hidden.
7. Hide the bar while the keyboard is open (useKeyboardOpen) and in Read mode.
Check: 320, 360, 767, 768 px; keyboard open and closed; trash, archive, search and template views.
```

## S6. Hide on scroll down, show on scroll up

**Cause:** the app already has this (`useAutoHideChrome`), but it listens to the page's `<main>`. On the Note page `<main>` never scrolls; the editor has its own scroll area.

**Recommendation:** reuse the same hook and point it at the editor. Move bars with `transform`, so the text never reflows and the old flicker cannot return. Phones only.

```
TASK S6. Read: useAutoHideChrome.ts, src/lib/navigation/chromeVisibility.ts, globals.css
([data-chrome-bar] rules), PageEditor.tsx (scrollRef), EditorToolbar.tsx, AppShell.tsx.
1. Let a page register its own scroll element through AppChromeContext; AppShell passes that to
   useAutoHideChrome instead of <main>. Handle the editor mounting late (dynamic import) and page
   switches. Keep one hook instance only.
2. On phones, the NoteBottomBar and the sticky formatting toolbar follow --chrome-progress with
   transform and opacity. No height, margin or padding changes while scrolling.
3. Scroll down hides, scroll up shows at once. Always show near the top and on short notes.
4. Never hide the formatting toolbar while the keyboard is open or one of its menus is open.
5. The note list gets the same behaviour for the global bottom bar.
Check: typing at the end of a long note (no jump), slow and fast flicks, reduced motion.
```

## S7. Transitions between views

"One action to another" is read as moving between views.

| Change | Motion |
|---|---|
| List to note | slide in from the right, fade |
| Note to list | slide in from the left |
| Edit and Read | cross-fade |
| Pages, Archive, Trash tabs | short fade and 8 px rise |
| Note to note | fade |

```
TASK S7. Read: NotesWorkspace.tsx, PageEditor.tsx, globals.css (.page-enter, keyframes).
Add CSS enter animations for the table above, 180 to 220 ms, transform and opacity only. No animation
library. Animate enter only; never delay navigation or input. Do not leave a transform on any ancestor
of the editor after the animation ends (no fill-mode forwards): it would break the fixed floating
controls. No animation while typing or on autosave. Reduced motion: fade only or none.
Check: plus button and selection toolbar positions right after each transition.
```

## S8. End-of-note effect

**Recommendation:** a small, soft signal. Do not bounce the whole editor, because that would move the caret and the floating buttons.

```
TASK S8. Read: PageEditor.tsx (scroll container), note-editor.css (.note-column bottom padding).
When the user is at the bottom of a note and keeps pulling or wheeling down, show an "End of note"
mark in the bottom padding that stretches up to 40 px with resistance and springs back on release.
- Put the maths in a pure, tested function (overscroll distance to stretch).
- Animate only the mark, never the editor content. No scroll position or layout changes.
- Do not trigger on short notes that do not scroll, or while selecting text.
- One trigger per gesture; touch and trackpad. Reduced motion: show the mark without stretching.
Check: Android Chrome and iPhone Safari, where the system bounce must not fight it (verify).
```

---

## Choices you can change

1. Focus mode on phones: removed (default), or kept.
2. Note bar items: Menu, Notes, New, Find, Read (default).
3. Hide on scroll: phones only (default), or tablets too.
4. "Formatter": code blocks (assumed), or the format painter.
