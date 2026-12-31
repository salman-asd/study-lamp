# Keyboard shortcuts

All shortcuts are defined in **one place**: `SHORTCUTS` in `src/lib/shortcuts.ts`. The key handler
(`components/shortcuts/ShortcutsProvider.tsx`) and the help dialog (press `?`) both read that list, so
changing a key there changes it everywhere. Add a test line in `src/lib/shortcuts.test.ts` if you add one.

## Keys

| Group | Key | Action |
|---|---|---|
| Video player | `Space` / `K` | Play / pause |
| | `J` / `L` | Back / forward 10 s |
| | `←` / `→` | Back / forward 5 s |
| | `Shift+↑` / `Shift+↓` | Volume up / down |
| | `M` | Mute |
| | `F` | Full screen |
| | `<` or `[` / `>` or `]` | Slower / faster |
| | `0` to `9` | Jump to 0% to 90% |
| | `B` | Bookmark this moment (opens its label editor) |
| Playlist | `Shift+N` / `Shift+P` | Next / previous video |
| Quick actions | `A` | Save a video |
| | `C` | Create a playlist |
| | `/` | Search |
| | `?` | Show the shortcut list |
| Go to | `G` then `D` `P` `L` `M` `C` `W` `F` `O` `R` `B` `S` | Home, Playlists, Library, Study Materials, My Learning (Continue / Watch Later / Favorites tabs), Goals, Roadmap, Saved, Settings |
| Layout | `Ctrl+\` / `⌘+\` | Collapse / expand the sidebar (remembered on this device) |
| | `Ctrl+Shift+\` / `⌘+Shift+\` | Collapse / expand the Note page list on desktop (works while typing in the editor; remembered on this device) |

## Note (page tree and editor)

These keys work only while the Note page tree or editor has focus. They are local to Note; the global
`SHORTCUTS` list above does not fire while the editor is focused.

| Area | Key | Action |
|---|---|---|
| Page tree | `Enter` | Open the focused page |
| | `↑` / `↓` | Move focus to the previous / next visible row |
| | `Alt+↑` / `Alt+↓` | Move the focused page up / down among its siblings |
| | `→` | Expand the page, or focus its first child when already expanded |
| | `←` | Collapse the page, or focus its parent when already collapsed |
| | `F2` | Rename the focused page |
| | `Tab` / `Shift+Tab` | Indent the focused page under the previous sibling / outdent it one level |
| | Drag the `⠿` handle | Drop on the top third of a row to place before it, the bottom third to place after it, or the middle to make it a subpage |
| Editor | `/` (after a space or at the start of a block) | Open the insert-block menu (headings, lists, quote, toggle, callout, and more) |
| | `↑` / `↓` | Move through the `/` menu |
| | `Enter` | Insert the selected `/` menu item |
| | `Esc` | Close the `/` menu, the selection toolbar, cancel the format painter, leave reading mode or focus mode, or leave a text field |
| | `Ctrl/Cmd+B`, `Ctrl/Cmd+I`, `Ctrl/Cmd+U` | Bold, italic, underline |
| | `Ctrl/Cmd+Shift+0` | Clear text formatting (keeps links) |
| | `Ctrl/Cmd+Alt+C`, `Ctrl/Cmd+Alt+V` | Copy style / apply style (format painter) |
| | `Ctrl/Cmd+Alt+1` to `4` | Heading 1 to Heading 4 |
| | `Ctrl/Cmd+Shift+8`, `Ctrl/Cmd+Shift+7`, `Ctrl/Cmd+Shift+9` | Bullet list, numbered list, to-do list |
| | `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z` | Undo, redo |
| | `Ctrl/Cmd+S` | Save now (the normal autosave keeps running) |
| | `Alt+R` | Toggle reading mode |
| | Select text | Show the selection toolbar (headings, bold/italic/underline/strike, code, highlight, colour, alignment, link) |

The page menu (the row's `⋯` button) has the mouse equivalents: New subpage, Rename, Favorite, Move to…,
Move up/down, Indent/Outdent, Duplicate, Duplicate with subpages, Archive and Move to Trash. Selecting a
page always closes the mobile page-list drawer. Dragging uses the `⠿` handle on the left of each row and
writes at most one batch per drop (an order rebalance only happens when two midpoints collide).

## Rules

- The global `SHORTCUTS` list does not fire while you type (input, textarea, select, editor). `Esc` leaves a text box.
  The Note editor's own keys (save, reading mode, formatting) still work while it has focus.
- The global list does not fire while a dialog, menu, select list or guided tour is open.
- The global list never uses Ctrl, Cmd or Alt, so browser shortcuts keep working. Note's local keys above are the exception.
- Plain `↑` / `↓` are not used (they scroll the page). Volume is `Shift+↑` / `Shift+↓`.
- Player keys only act when a controllable player is on the page (YouTube or Google Drive video).
  Facebook / Vimeo embeds cannot be controlled from outside the iframe.
- When the user clicks **inside** the YouTube frame, the browser sends keys to YouTube, whose own
  shortcuts (K, J, L, M, F, arrows, 0-9) are the same. Click outside the frame to use the app's keys again.
- Users can switch shortcuts off in Settings > General (stored in this browser only, no Firestore write).
- Every shortcut that creates something only opens the existing dialog. Nothing is saved by a key press.
