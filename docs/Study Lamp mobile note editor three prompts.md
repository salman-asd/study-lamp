# Study Lamp mobile note editor: three prompts

31 December 2026 · based on the uploaded src.zip and screenshot. Code was read, not run.

## What is causing each problem

| Problem | Cause in the code | Recommendation |
| --- | --- | --- |
| Empty space on the right | Deliberate. `.note-column` has 8px right padding and `.note-content` adds 40px, so every line loses 48px on the right against 20px on the left. It is reserved for the + button, which only appears on an empty line. | Use 16px on both sides. Reserve room only on the empty line that shows the +. |
| Scrollbar runs beside title and toolbar | Title, toolbar and note share one scroll container, so its native scrollbar covers its full height. | Keep that structure (it drives hide and show). Replace only the scrollbar with a thumb whose track starts at the toolbar’s bottom edge. |
| Code block bar wraps into three rows | `.sl-codeblock-bar` uses `flex-wrap`, with two text buttons, reason text, Wrap, Copy and a menu. | One row, icons only, one format toggle, text size controls. |

## Design decisions

**Format.** One icon toggle (wand) instead of Original and Formatted. Off shows your code as written. On shows it formatted. Tapping again restores the original, with the current confirmation if you edited it.

**Zoom.** Your idea is good, with one limit. On a phone a code block fits about 35 characters at the default 14px, and about 60 at 8px. Below 8px it is unreadable, so long lines cannot all fit. So offer smaller, larger and **Fit width** (stops at 8px), and keep Wrap for reading long lines. Pinch zoom is left out because it fights page zoom and scrolling.

**Zoom is a view setting.** It is not saved into the note, so it causes no cloud writes and does not change how the note looks on a desktop.

Layout of the new bar:

```
Phone (one row, 44px)
[⠿] TypeScript ▾            [wand] [wrap] [copy] [⋯]

Wider block (480px and up)
[⠿] TypeScript ▾   [−] 100% [+] [fit]   [wand] [wrap] [copy] [⋯]

⋯ menu on a phone
Text size   [−]  100%  [+]
Fit to width
──────────
Move up / Move down
Turn into text
Delete code block
```

## Run order

Run them in this order, one at a time, and test each on a real phone before the next: **1. width**, **2. scrollbar**, **3. code block**. The first is small and changes the widths the other two are tested against. Paste the common rules above each prompt.

## Common rules

```
Project: Study Lamp (Next.js 16, React 19, Tiptap 3, Tailwind). Branch: dev.
- Read every file under "Read first" before editing. Do not invent files or APIs.
- Smallest change that does the job. No unrelated refactors or reformatting. No new npm packages.
- Keep existing behaviour unless the task changes it.
- Put pure logic in src/lib/notes/ with tests in the same style as the existing *.test.ts files.
- Run npm run typecheck, npm run lint, npm test. Paste the real output. Say what you could not run.
- Finish with: files changed, manual test steps, anything unsure.
- Deliver changed files as a zip with the same folder structure.
```

## Prompt 1: Use the right-side space

```
TASK: On phones and touch screens the note text has a wide empty strip on the right (48px against 20px on
the left). Give the text equal, small side padding, without breaking the "+" insert button.

Read first: src/app/note-editor.css (.note-column, .note-column-header, the two media queries that set
padding-right), src/components/notes/InsertPlusButton.tsx (measureBlockBounds),
src/lib/notes/plusButtonPosition.ts and its test, the Placeholder setup in src/lib/notes/editorExtensions.ts.

Plan:
1. Only inside @media (max-width: 767.98px), (pointer: coarse):
   - .note-column and .note-column-header: padding-inline 1rem, so the title lines up with the text.
   - Remove padding-right: 2.5rem from .note-content.
   - Add, for editing mode only:
     .note-surface:not([data-reading="true"]) .note-content p.is-empty { margin-right: 2.75rem; }
     Use margin, not padding: the + position is taken from the paragraph's border box.
2. measureBlockBounds currently widens `right` to the edge of a callout, blockquote, details block or table
   wrapper. With less column padding the + would fall off screen there and be hidden. In compact mode use the
   paragraph's own right edge. Desktop behaviour stays the same (pass the mode in).
3. Confirm that only the current empty paragraph gets .is-empty (Placeholder showOnlyCurrent). Report it.
4. Do not change desktop (min-width 768px with a fine pointer), reading mode or print.
5. Update the test comments and numbers that describe the old 20 / 8 / 40px padding, and add a case for an
   empty line inside a callout at 320px.

Check at 320, 360, 390 and 768px touch: left and right gaps match; the + shows and never covers text on an
empty line in a plain paragraph, list item, task item, callout, quote, details block and table cell; typing
the first character does not make the page jump sideways; no horizontal page scroll. In a narrow table cell,
tell me if the 2.75rem margin looks cramped.
```

## Prompt 2: Scrollbar starts below the toolbar

```
TASK: In the note editor the scrollbar runs beside the title and toolbar. Its track must start at the bottom
edge of the toolbar. Title and toolbar must keep hiding and showing exactly as they do now.

Read first: src/components/notes/PageEditor.tsx (scrollRef container and its handlers),
src/components/notes/EditorToolbar.tsx, src/components/layout/useAutoHideChrome.ts,
src/components/layout/ScrollbarHover.tsx, the scrollbar rules in src/app/globals.css,
the .note-toolbar rules in src/app/note-editor.css.

Do NOT move the header or toolbar out of the scroll container: the code comment explains that this avoids a
collapse/expand scroll loop. Do not rely on ::-webkit-scrollbar-track margins: not all browsers honour them.

Plan:
1. Hide the native scrollbar on this one container only (a class such as note-scroll with
   scrollbar-width: none and ::-webkit-scrollbar { display: none }). Scrolling stays native.
2. New pure function computeScrollThumb({ scrollTop, scrollHeight, clientHeight, topInset, minThumb })
   returning { top, height } or null when nothing scrolls:
     track = clientHeight - topInset
     height = clamp(track * clientHeight / scrollHeight, minThumb (32), track)
     top = topInset + (track - height) * scrollTop / (scrollHeight - clientHeight)
   Clamp scrollTop for iOS overscroll. Test it, including track smaller than minThumb.
3. New component NoteScrollThumb, absolutely positioned in the relative wrapper around the scroll container.
   topInset = max(0, toolbar.getBoundingClientRect().bottom - container.getBoundingClientRect().top).
   This follows the toolbar as it sticks and as it slides away. With no toolbar (read-only, reading mode) use 0.
4. Update in one requestAnimationFrame per frame, writing styles through a ref (no React state per scroll).
   Triggers: scroll, ResizeObserver on the container and the editor content, visualViewport resize, and a
   MutationObserver on the container's style attribute (the auto-hide snap changes --chrome-progress there
   without firing a scroll event).
5. Look: 4px pill using the existing muted-foreground colour; fades in while scrolling or hovering and out after
   900ms, like ScrollbarHover. No visible track. Respect prefers-reduced-motion.
6. The thumb is draggable with pointer events (24px wide hit area, only while visible, touch-action: none).
   It is aria-hidden, because keyboard and screen-reader scrolling stay native.
7. Hide it in print.

Check: at the top of a long note the thumb starts under the toolbar; scrolling down, the track grows upward to
follow the toolbar; when phone chrome hides, the track uses the freed height; short notes show no thumb;
dragging reaches both ends; the end-of-note pull, the + button and code block drag auto-scroll still work.
Test Android Chrome, desktop Firefox and, if you can, iOS Safari.
```

## Prompt 3: Modern code block bar, icon format toggle, text size

```
TASK: Redesign the code block top bar so it is one clean row on every width, replace the Original/Formatted
words with one icon toggle, and add text size controls.

Read first: src/components/notes/CodeBlockView.tsx, every .sl-codeblock rule and .note-content pre in
src/app/note-editor.css, src/lib/notes/codeFormatter.ts, src/lib/notes/codeBlockLayout.ts,
src/components/ui/dropdown-menu.tsx, src/components/ui/tooltip.tsx.

Do not change: saved node attributes, formatting logic, restore confirmation, drag to move, resize, copy text,
move / turn into text / delete.

Part A: the bar
1. One row, 44px high, flex-wrap: nowrap. Left: drag handle, language select (appearance: none with a chevron,
   may shrink and truncate). Right: format, wrap, copy, menu.
2. Icons only (lucide): WandSparkles, WrapText, Copy/Check, MoreHorizontal. Every button has an aria-label and a
   tooltip. Touch targets at least 36x40px with 44px row height.
3. Flat look: transparent buttons, secondary background on hover, primary tint when pressed, one hairline under
   the bar, existing theme tokens only, visible focus ring. Check light, dark and every note background.
4. Use container queries on the code block (container: codeblock / inline-size), not the viewport, because a
   desktop block can be resized narrow. Under 340px move Wrap into the menu. Check that the block does not
   collapse inside a table cell, list item or callout.

Part B: the format toggle
5. A single button with a fixed aria-label "Format code" and aria-pressed={isFormattedView}. Off calls
   switchToFormatted, on calls switchToOriginal. Tooltip: "Format code" or "Show original".
   Spinner in place of the icon while formatting.
6. Unsupported language: the button stays visible and dimmed; the reason moves from the inline text to the
   tooltip and, for touch users, a disabled line in the menu. Read-only views: hide the button.
   Keep the error strip and the "Use TypeScript" action.

Part C: text size
7. New pure module codeBlockZoom.ts: steps [8, 9, 10, 11, 12, 14, 16, 18] px, default 14;
   nextSize, previousSize and fitSize({ longestLineChars, charWidthPerPx, availableWidth }) returning the
   largest size that fits, clamped to 8..14. Count a tab as the rendered tab width. Add tests.
8. Apply with a CSS variable on the block: .sl-codeblock pre { font-size: var(--sl-code-size, 0.88rem) }.
   Measure the character width from the rendered monospace font; do not hard-code it.
9. Controls: at 480px container width and up show [−] percent [+] and Fit in the bar; below that put them in the
   menu. The menu must stay open while pressing − or +. Tapping the percent resets to default.
10. Fit turns Wrap off visually for this view only. If even 8px does not fit, use 8px and show a toast:
    "Some lines are still wider than the screen. Turn on wrap to read them."
11. Size is component state only. No node attribute, no document transaction, no save. It must work in read-only
    and reading views. Printing and export are unaffected.

Check at 288, 320, 360, 480 and 900px block widths: bar never wraps or overflows; all actions reachable by
touch and keyboard; format, edit, restore still works; zooming does not mark the note as unsaved; cursor and
selection stay correct while editing at 8px; the keyboard does not open when a bar button is tapped.
```

## Phone test list after all three

- Long note with a long TypeScript block, light and dark.
- Scroll down and up: title and toolbar hide and show as before, and the thumb follows.
- Empty line inside a callout: the + is visible.
- Zoom out, copy the code, reload: the copy is complete and the size is back to default.
