# Study Lamp: colour dots, to-do counter, menu position

Detailed plan and prompts · 31 December 2026

## Findings and order

| Order | Task | Cause | Size |
| --- | --- | --- | --- |
| 1 | Colour dots look white | The dots always use the light-theme colour, and those are all 93–100% lightness | Small |
| 2 | To-do counter in the wrong place | The counter counts each list separately, and one visible list can be several lists | Medium |
| 3 | Menu on different sides | The main bar puts Menu last, the Notes bar puts it first | Small |

The first and third causes are visible in the code. The second is inferred from your screenshot: “1/4” matches exactly the four items starting where the badge sits, one of them ticked. Prompt 2 confirms it before fixing.

**Recommendation for Menu:** put it at the far right in both bars. The same action then stays in the same place, and it is easy to reach with a right thumb. The Notes bar becomes: Notes, Replace, **New**, Read, Menu. This replaces the layout in Step 1 of the earlier Notes bar plan.

## Shared rules (paste with every prompt)

```
Project: Study Lamp. Next.js 16, React 19, Tailwind 4, Tiptap 3.35.2.
Read every file before changing it. Smallest change that does the task. No new library.
Keep autosave, offline drafts, encryption, undo and read-only behaviour working.
Support light and dark themes, keyboard and screen readers.
Add node:test tests for pure logic. Run npm run typecheck, npm run lint, npm test, npm run build.
Report real output, files changed, and what you could not check.
```

## Prompt 1: colour dots show their real colour

Plan: give each palette its own dot colour, separate from the page background. Real dark backgrounds are too close to black to tell apart as small dots.

```
Read: lib/notes/noteThemes.ts and its tests, components/notes/NoteAppearanceMenu.tsx
(NotePaletteDots), ReadingBar.tsx, app/note-editor.css.

Problem: NotePaletteDots uses hsl(palette.light) in both themes, so the dots look white.

1. Add swatchLight and swatchDark to NotePalette. They are for the dot only.
   Start with these and adjust by eye:
   paper  40 55% 85%   / 40 25% 34%
   sage   140 35% 78%  / 145 35% 30%
   sky    205 70% 80%  / 208 55% 34%
   blush  350 70% 85%  / 345 40% 36%
   sand   35 65% 74%   / 30 50% 32%
   slate  215 22% 74%  / 218 18% 38%
   plain  0 0% 100%    / 0 0% 6%
2. Set both as CSS variables on the button and choose with the Tailwind dark: variant.
   Do not read the theme in JavaScript, to avoid a flash on first paint.
3. Do not change the page background colours.
4. Selected dot: ring plus a check that is readable on every dot colour.
5. Every dot keeps a visible border, so Plain does not vanish in dark mode.
6. The reading bar hides the dots below 640 px. Add a "Background" row to its "…" menu
   for phones, and show that menu even when copying is not available.
Tests: every palette has both swatch values and no two are identical within a theme.
Done when: all seven dots are distinct in light and dark, in the toolbar, reading bar
and appearance dialog.
```

## Prompt 2: correct to-do counter

Plan: confirm the cause, count neighbouring lists as one, then stop them from staying split.

```
Read: lib/notes/taskProgress.ts, lib/notes/editorExtensions.ts, editorSchema.test.ts,
PageEditor.tsx (how content is loaded and saved), app/note-editor.css (.note-task-progress).

Problem: after adding or removing items in the middle, the done/total badge moves away from
the first item or counts only part of the list.

Step A, reproduce. Write a failing test with two taskList nodes next to each other.
Also log editor.getJSON() for an affected page and confirm it has adjacent taskList nodes.
If it does not, stop and report what you found.

Step B, count correctly. Put the logic in a pure function that walks the children of each
parent and treats consecutive taskList siblings as one group. Show one badge per group, at
the end of the first item's first paragraph. Count done and total across the group.
Anything between two lists, even an empty paragraph, ends the group.

Step C, join split lists. In appendTransaction, join adjacent taskList siblings only after a
user edit that changed the document. Never on initial load, a remote or draft restore, or in
read-only mode. The join must undo together with the edit that caused it. The cursor must not
jump.

Keep: badge only for 3 or more items; nested lists count on their own; the count is never saved.
Give the widget a key made from its position, done and total.

Tests: add in the middle, delete in the middle, delete the line between two lists, tick and
untick, delete the first item, fewer than 3 items, nested lists, undo, load without edits.
Done when: the badge is always on the first item of the visible list, and opening a note
without editing does not mark it as changed.
```

## Prompt 3: Menu in the same place

Plan: move Menu to the right end of the Notes bar. Leave the drawer itself on the left.

```
Read: components/notes/NotesWorkspace.tsx (PhoneNoteBottomBar) or NoteBottomBar.tsx if it
exists, components/layout/BottomNav.tsx, the tour definitions in lib/tour/tours.ts.

1. Notes bar order: Notes, Replace (only if find and replace exists), New, Read, Menu.
2. Use the same grid column count as the number of items shown.
3. Menu uses the same icon and notification dot position as the main bar.
4. Right-most Menu must have the same horizontal inset in both bars. Compare at 360 and 430 px.
5. A New popup menu stays anchored above New, not above the screen edge.
6. Update any tour step or test that depends on the old order.
Done when: switching between the main bar and the Notes bar leaves Menu at the same spot.
```

## Check after all three

- Widths 320, 360, 430 and 1024 px, in light and dark.
- Reading mode on a phone: you can still change the background.
- Open an affected note: tick an item, add one in the middle, undo, reload.
