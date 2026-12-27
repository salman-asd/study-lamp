# Study Lamp: Saved page improvement plan

Based on the `dev` branch at commit `9ed8559` and your two screenshots. No code in the repo was changed.

**Labels:** *Confirmed* = seen in the code or reproduced with a small script. *Verify* = needs a real browser or your check.

---

## 1. Your questions, answered first

| Question | Answer |
|---|---|
| Why is the search box so big? | It is `flex-1`, so it takes all the width the two dropdowns leave. Cap its width. |
| Why folder, not category? | Saved links were built around browser bookmark folders: `folder` is free text. The app already has managed **categories**, and `LinkBookmark` already has a `categoryId` field that this page never shows. Switch to category (section 4). |
| Two dropdowns side by side on phone? | Yes. Sort and Group stack because they only go horizontal from `md`. Use a 2-column grid. |
| Why some left, some right? | The second toolbar row pushes the buttons right with `ml-auto`. Move the page actions to the header. |
| Why does the checkbox look different? | It is a native `<input type="checkbox">`. The themed `components/ui/checkbox.tsx` already exists. |
| No list or grid option? | Correct, only list rows exist. Study Materials already has this toggle to copy. |
| Can we import bookmarks automatically? | **Not from a website alone.** It is possible with a browser extension, for the browser it is installed in. |
| Can we show the user's installed browsers? | **No.** A web page cannot see which browsers are installed or read their files (section 5). |

---

## 2. Target layout

### Desktop (1024px and up)

```
Saved (i)                                   [Import] [+ Add link]
[Search.......] [Category v] [Tag v] [Sort v] [Group v]   [≡|▦]
1 of 500 links
+--------------+  +--------------+  +--------------+
| [ ] F     ⋯  |  |              |  |              |
| FabriLife    |  |    card      |  |    card      |
| fabrilife.com|  |              |  |              |
| eCommerce    |  |              |  |              |
| #clothing    |  |              |  |              |
+--------------+  +--------------+  +--------------+
```

### Phone

```
≡ Saved (i)                    [Import icon] [+ Add]
[ Search...................................... ]
[ All categories v ]  [ All tags v ]
[ Newest v         ]  [ No grouping v ]
1 of 500 links                              [≡|▦]
```

### Rules

| Item | Change |
|---|---|
| Page width | Keep `width="content"` so titles line up with other pages (`docs/ui-guidelines.md`) |
| Header | Pass Import and Add link to `PageHeader actions` |
| Toolbar | Remove the big bordered box. One wrapping row on desktop |
| Search | Full width on phone, `sm:max-w-xs lg:max-w-sm` above |
| Filters | `grid grid-cols-2 gap-2 sm:flex sm:flex-wrap` |
| Clear filters | Small chip that appears only when a filter or search is active |
| Counter | Small muted text; turn it into a warning at 450 links or more |
| Control height | Use `--control-h` only; no fixed `h-*` classes |

---

## 3. Grid and list views

**Grid:** `grid gap-3 sm:grid-cols-2 lg:grid-cols-3`. **List:** compact rows.

**Grid card**
- Top: themed checkbox, letter avatar, `⋯` menu.
- Title (2 lines), domain, category chip.
- Note (2 lines), up to 3 tags then `+N`.
- The title link stretches over the card, so clicking the card opens the page. Checkbox, tags and menu stay above that link layer.
- Cards in a row share the same height.

**List row**
- One line for title, one for domain, category and tags.
- Note hidden on phone.
- "Open" becomes an icon button on phone.

**Remembering the choice**
- Add `savedViewMode: "grid" | "list"` to `src/lib/generalPrefs.ts` (type, default, allowed values).
- Follow Study Materials: desktop choice syncs; phone choice stays in `localStorage`.
- Defaults: grid on desktop, list on phone.

**Checkbox behaviour**
- Use `Checkbox` from `components/ui`.
- Desktop: show on hover, on keyboard focus, or once anything is selected.
- Touch: always show, because there is no hover.

---

## 4. Folder to category

### Why it needs care
Categories are shared with playlists, study materials, roadmaps and interests. Turning every browser folder into a category automatically would fill that list with names like "Bookmarks bar".

### Changes
1. Replace the Folder input with a category picker (reuse the pattern in `TagCategoryPicker`), with "Create new".
2. Replace the folder filter, "Group: folder", "Move to folder" and the bulk folder input with category equivalents.
3. Save `categoryId`. Extend `ImportWriteInput` and `addLinksInBatches`, which do not pass it today.
4. Show a missing or deleted category as "Uncategorized".
5. Search should match the category name too.
6. No Firestore rule change is needed: `categoryId` is already allowed on create and update.

### Existing data
- Keep the `folder` field; do not delete it.
- One-time "Convert folders to categories" screen: each folder maps to **an existing category**, **a new category** or **none**.
- Preselect an existing category when the name matches (ignore case).
- Until converted, show the old folder as a grey chip.

**Tags:** links store tags as plain text, while other content uses shared tag records. Leave this as is for now.

---

## 5. Browser import

### 5.1 What is possible

| Wanted | Website | Extension | Native desktop app |
|---|---|---|---|
| Read bookmarks of the current browser | No | Yes, with `bookmarks` permission | Possible |
| Read another browser's bookmarks | No | No | Possible |
| List installed browsers | No | No | Possible |
| Phone | File or paste only | Very limited. Firefox for Android has no bookmarks API | Separate app, not worth it |

A native helper app means installers, updates and reading private browser files for each operating system. **I do not recommend it.**

### 5.2 Phase A: make file import easy (web only, do this first)

Rename the button to **Import bookmarks**. The dialog becomes three steps.

**Step 1: "Which browser has your bookmarks?"** Tiles for Chrome, Edge, Firefox, Safari, Brave, Other. Preselect the current browser. This is a list of choices, not of installed browsers.

**Step 2: short instructions for that browser only**

| Browser | Steps | Status |
|---|---|---|
| Chrome | More (⋮) → Bookmarks and lists → Bookmark Manager → More → Export bookmarks | [Google Help](https://support.google.com/chrome/answer/96816) |
| Edge | Open `edge://favorites` → ⋯ → Export favorites | Verify |
| Firefox | Ctrl+Shift+O → Import and Backup → Export Bookmarks to HTML | Verify |
| Safari (Mac) | File → Export → Bookmarks (wording differs by version) | Verify |
| Brave | Open `brave://bookmarks` → ⋮ → Export bookmarks | Verify |

- A website cannot open `chrome://` or `edge://` pages, so give a **Copy address** button.
- Say where the file goes: usually the Downloads folder.
- Add one screenshot per browser.

**Step 3: drop or choose the file**
- Drag-and-drop area plus the existing file button.
- Clear errors: "This is not a bookmarks file" with a link back to step 2.

**Phone:** explain "Export on a computer and import here; your links appear on your phone after sync." Also offer:
- **Paste links:** a text box, one URL per line. Works everywhere.
- **Share to Study Lamp:** already in the manifest (`share_target` → `/capture`) for supporting browsers with the app installed.

**Preview screen**
- Show the full folder tree, searchable, with tick boxes.
- Each folder maps to a category or none (section 4).
- Replace "New / Duplicates / Invalid" with plain text: "42 new, 3 already saved, 1 cannot be imported".

**Parser fix (confirmed bug).** Only the first folder level is kept. In a Chrome-style file, `Bookmarks bar → Dev` and `Bookmarks bar → Shopping` both become `Bookmarks bar`. Return the full folder path and ignore browser root folders.

### 5.3 Phase B: one-click import with an extension

Your repo has a v13.4 extension plan, but I found no extension code or `/api/ext` routes. For import alone you need much less than that plan:

```
[Import from this browser] on /saved
  → content script (runs only on the Study Lamp site)
  → extension asks for the "bookmarks" permission
  → chrome.bookmarks.getTree()
  → sends the list back to the page
  → same preview screen → same Firestore write
```

- No API token and no server route: the signed-in page does the writing.
- Ask for `bookmarks` as an optional permission, only on click (verify per browser).
- Check the message origin, use a one-time request id, and send nothing without a user click.
- Start with Chrome, Edge and Brave. Test Firefox separately.
- Hide the button when no extension answers, and show "Get the extension".

**The important catch:** your v13.4 plan installs with "Load unpacked". For a basic user that is **harder** than exporting a file. One-click import is only worth it if you publish to the browser stores. Chrome Web Store has a one-time registration fee (US$5 as far as I know; [check here](https://developer.chrome.com/docs/webstore/register)).

The [bookmarks API](https://developer.chrome.com/docs/extensions/reference/api/bookmarks) is extension-only. [Firefox for Android does not support it](https://extensionworkshop.com/documentation/develop/differences-between-desktop-and-android-extensions/).

---

## 6. Other problems found

### Bugs (fix these first)

| # | Problem | Fix | Status |
|---|---|---|---|
| B1 | A newly added link sorts to the **bottom** under "Newest", because its local `createdAt` is `null` | Set a local timestamp in the returned link | Confirmed (script) |
| B2 | Chrome-style folders collapse into one | Section 5.2 | Confirmed (script) |
| B3 | Selected links stay selected after filtering, so bulk delete can remove links you cannot see | Clear or clearly count hidden selections | Confirmed |
| B4 | Bulk delete has no confirm; a failure halfway restores all rows, including deleted ones | Confirm dialog, batched delete, restore only failures | Confirmed |
| B5 | Undo loses `categoryId`, original date and source | Restore the same id with all original fields | Confirmed |
| B6 | Bulk tag on a link with 5 tags drops the new tag but reports success | Report how many were skipped | Confirmed |
| B7 | "Group: day" uses the UTC date, so early-morning links in Dhaka land on the previous day | Use `groupLinks` from `lib/links.ts`, which uses local dates | Confirmed |
| B8 | Import reads the bookmark's original date, then discards it | Decide: keep original date or import date | Confirmed |

### Improvements

- **Roadmap step menu:** it can hold up to 72 items and silently cuts off the rest (6 roadmaps × 12 steps). Replace with a searchable dialog.
- **Long lists:** use the existing `useIncrementalList` hook instead of drawing up to 500 cards.
- **Filters in the URL:** keep search, category, tag, sort and group after refresh or Back.
- **Component size:** split `LinksTab.tsx` into `SavedToolbar`, `LinkCard`, `LinkRow`, `BulkBar`, `useLinkActions`.
- **Bulk bar on phone:** stick it to the bottom, with Category, Tag and Delete buttons that open sheets.
- **Share capture:** add category and tags to `/capture`.
- **Accessibility:** label every icon button, keep visible focus, announce result counts.
- **Favicons:** keep letter avatars. Your v13.2 plan avoids fetching them.

---

## 7. Build order

| Phase | Work | Main files |
|---|---|---|
| 1. Bug fixes | B1, B3 to B7 | `LinksTab.tsx`, `firestore/links.ts` |
| 2. Layout | Header actions, toolbar, themed checkbox, phone grid | `saved/page.tsx`, `LinksTab.tsx` |
| 3. Views | Card, row, toggle, preference, incremental list | new components, `generalPrefs.ts` |
| 4. Categories | Picker, filter, group, bulk, folder conversion | `links.ts`, dialogs, `StepResources.tsx` |
| 5. Easy import | Wizard, folder paths, mapping, paste links, B8 | `ImportBookmarksDialog.tsx`, `bookmarksHtml.ts`, `bookmarkImport.ts` |
| 6. Extension import | Only after you decide on store publishing | `extension/` |

Each phase can ship on its own.

---

## 8. Testing

**Automated** (`npm test`, `npm run typecheck`, `npm run lint`)
- Nested Chrome-style export keeps folder paths.
- New link sorts first.
- Category filter and search, including a deleted category.
- Undo keeps every field.
- `savedViewMode` rejects unknown values.

**Manual**
- Widths 360, 440, 768, 1024, 1366, 1665 and 1920px: no sideways scroll, nothing stretched.
- Light and dark themes, mouse, touch and keyboard only.
- 0, 1, 50 and 500 links; very long titles and URLs.
- A real export from each browser you list in the wizard.
- Offline: add, edit, delete, then reconnect.

---

## 9. Decisions for you

| # | Question | My suggestion |
|---|---|---|
| D1 | Replace folder with category? | Yes, with the conversion screen |
| D2 | Default view? | Grid on desktop, list on phone |
| D3 | Publish an extension to the stores? | Ship phase 5 first, then decide |
| D4 | Imported links dated by original or import date? | Original date |

You also said import "does not work properly". If it failed **after** you chose an HTML file, send me the error text or a sample file (remove private links). That would be a separate bug from the missing instructions.
