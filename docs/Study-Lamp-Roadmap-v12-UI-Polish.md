# Study Lamp v12: UI polish plan (cards, confirm dialogs, Note space, one "My Learning" page)

Based on `salmanshafiq00/Study-Lamp` at commit `ee664d3` (2026-12-15). Read from a fresh clone. **Nothing was run**: no `npm install`, no `tsc`, no tests, no browser, no phone. Every cause below comes from reading the code; where I could not confirm it, it says **(verify)**. Lucide icon names were checked against the real `lucide-react@0.400.0` package (all exist: `Share2`, `FilterX`, `Flag`, `Users`, `Youtube`, `Facebook`, `ExternalLink`, `HardDrive`, `Video`, `Globe`, `GraduationCap`, `Library`, `Maximize2`, `Minimize2`, `Tag`).

---

## 1. Your nine points: decision, cause, step

| # | Your point | Decision | Cause found in code | Step | Size |
|---|---|---|---|---|---|
| 1 | Playlist card image not clickable | Add a link layer over the picture | The picture is `z-[1]`; the card's "stretched link" has no z-index, so the picture sits on top of it | A4 | S |
| 2 | Facebook controls huge and faded on mobile | Never scale the Facebook player up; ask Facebook for the right width | `FacebookEmbed.fit()` scales by `available / width` with no upper limit, so a narrow player is enlarged (blurry, big controls) | B2 | M |
| 3 | Share icon on playlist detail | Add `Share2` | Share button is text only | A1 | XS |
| 4 | Icon on Library "Clear" | Add `FilterX` | Text only | A2 | XS |
| 5 | Smaller watch button, logo, no percent, shared icon, clickable platform badge | Remove the big button; the platform logo badge on the thumbnail becomes the link, with a hover effect; top-left icon only for shared videos | `VideoCard` has a full-width "Watch on …" button, a `% watched` badge and a text "Your playlist / Shared" badge | B1 | M |
| 6 | In-app confirm instead of browser confirm | One `useConfirm()` hook and a compact alert-style dialog (not a form). Replace all 24 browser dialogs | 22 `confirm()`, 1 `prompt()`, 1 `alert()` calls in 18 files (list in step C) | C | L |
| 7 | Flag icon on Priority page | Coloured `Flag` icons instead of emoji circles | `LEVELS` uses 🔴🟡🟢 and `VideoListRow` badges use the same emoji | A3 | XS |
| 8 | Note editor: half the screen is header | Keep the page header but make it one line, remove duplicated status, collapse it while scrolling, add a Focus button | Page header has up to 4 rows, and its status row repeats the footer status bar | D | M |
| 9 | Merge Continue Learning, Watch Later, Priority, Favorites | **One new page "My Learning" with four tabs**, not Library | They are personal shelves with different layouts (resume list, drag-sort queue, level groups, grid); Library is a searchable catalogue | E | M |

**Order:** A (quick fixes) → B1 → B2 → C → D → E → F (tests, docs).
A1 to A4 are independent. C touches many files, so do it when nothing else is in flight.

---

## 2. Rules for whoever implements this

```
Project: Next.js 16.5.1 (App Router), React 19, Tailwind 4, Radix, Firebase (free Spark plan), lucide-react 0.400.
1. READ FIRST: AGENTS.md says this Next.js has breaking changes. Before touching page.tsx, redirects or
   route files, read the matching guide in node_modules/next/dist/docs/.
2. Smallest change that does the step. No unrelated refactors.
3. No new npm dependency (everything here is doable with the packages already in package.json).
4. Theme: use the existing tokens (bg-card, text-muted-foreground, accent, primary, success, destructive,
   priorityHigh/Medium/Low). Brand colours are allowed ONLY on the platform badge (step B1).
5. Accessibility: every icon-only control has aria-label and a title/tooltip; keyboard path stays; touch targets
   are at least 32 px (44 px for primary actions).
6. No `any` on new code. Do not copy the existing `dragHandleProps?: any` pattern.
7. Add pure-logic tests as *.test.ts (node:test, run by `npm test` through scripts/runTests.mjs).
8. Run `npx tsc --noEmit`, `npm run lint`, `npm test`; report the real output. Anything not run: say so.
9. Widths to check for UI work: 360, 768, 1024, 1280, 1536 px, light and dark, sidebar open and collapsed.
```

**Step 0 (before anything):** run `npm install`, then `npx tsc --noEmit`, `npm run lint`, `npm test` and keep the result as the baseline.

---

## 3. Phase A: quick fixes

### A1. Share icon (point 3)

File: `src/app/playlists/[playlistId]/page.tsx` (line ~934).

- Import `Share2` from `lucide-react` (the file already imports other icons from it; add to that import).
- Change to `<Button variant="outline" size="sm" onClick={handleSharePlaylist} loading={shareBusy} loadingText="Opening…"><Share2 className="h-4 w-4" /> Share</Button>`.
- Same icon the playlist card menu already uses (`PlaylistStackCard`), so it matches.

Acceptance: icon shows before "Share"; while loading the button still shows "Opening…".

### A2. Library "Clear" icon (point 4)

File: `src/app/library/page.tsx` (the `Clear` button, line ~120).

- Import `FilterX` from `lucide-react`; `<Button variant="ghost" size="sm" …><FilterX className="h-4 w-4" /> Clear</Button>`.
- Optional: `disabled` when nothing is filtered (query empty, platform/category/tag `all`, both sources on). Saves a pointless click.

### A3. Priority page: flag icons (point 7) + a bug I found

Files: `src/app/priority/page.tsx`, `src/components/video/VideoListRow.tsx`, `src/components/video/VideoCard.tsx`.

1. `priority/page.tsx`: replace the `emoji` field in `LEVELS` with a class: high `text-priorityHigh`, medium `text-priorityMedium`, low `text-priorityLow`. Heading becomes `<Flag className={cn("h-4 w-4 fill-current", tone)} /> High Priority (3)`. These three colour tokens already exist (used in `PlaylistVideoRow`).
2. `VideoListRow.tsx`: the badge `{"🔴"|"🟡"|"🟢"} {priority}` becomes a `Flag` icon (filled, same colour) plus the word.
3. **Bug (read from code, not run):** in both `VideoListRow` and `VideoCard` the priority control is a `DropdownMenu` that contains only a trigger. There is **no `DropdownMenuContent`** (`DropdownMenuContent` and `DropdownMenuItem` are imported in `VideoListRow` but never used). So the flag button on Priority, Watch Later and Favorites opens nothing, and the page cannot change a priority. Fix: add the same menu content `PlaylistVideoRow` already has: High / Medium / Low (flag icon in each colour) and "Clear priority" when set, calling `onSetPriority`.
4. Extract the menu into one small component `PriorityMenuItems` (new file `src/components/video/PriorityMenu.tsx`) used by `VideoListRow`, `VideoCard` and `PlaylistVideoRow`, so the three can never drift apart again.

Acceptance: Priority headings show coloured flags; clicking the flag on a row lists High, Medium, Low and Clear; choosing one moves the video (the page already handles it in `handleChangeLevel`).

### A4. Playlist card picture clickable (point 1)

File: `src/components/playlist/PlaylistStackCard.tsx`.

Cause: `StackedCover` draws the picture in `relative z-[1]`. The title link uses the "stretched link" trick (`after:absolute after:inset-0`) with no z-index, so the picture paints above it and swallows the click. The same happens in the list layout.

Fix: inside the `overlay` fragment (these children render inside the picture), add a link layer **before** the icons:

```tsx
<Link href={href} aria-hidden tabIndex={-1} className="absolute inset-0 z-[1]" />
```

The visibility icon and the ⋮ menu already have `z-10`, so they stay above it and keep working. The title link stays as the keyboard and screen-reader link (hence `aria-hidden` and `tabIndex={-1}` on the picture link).

Also check (verify): `ResumeGroupCard` in `components/continue/ResumeCards.tsx` uses the same `StackedCover`; open it and confirm its picture is clickable, because the same z-index rule applies.

Acceptance: click on the picture opens the playlist in grid and list view; ⋮ menu, visibility tooltip, Continue button, tags popover still work; Tab key still lands on the title link once (not twice).

---

## 4. Phase B: video card and Facebook

### B1. Video card redesign (point 5)

**What you asked, and how it maps:**

| You asked | Result |
|---|---|
| Watch button smaller, logo instead of name | The big button is removed; the logo badge replaces it |
| Remove the watched percentage | The `{pct}% watched` badge goes. The thin progress bar on the thumbnail stays, and "Completed" stays |
| Icon instead of "Your playlist / Shared" text; none for mine | Small `Users` icon in a dark circle, top-left, **only** when `video.source === "shared"`; nothing for your own |
| Remove the "Watch on" button if possible | Possible. The badge is the link |
| Clickable badge with YouTube/Facebook icon, and a hover cue | See below |

**New pure module** `src/lib/platformBadge.ts` (testable):

```ts
export type PlatformBadgeInfo = {
  key: "youtube" | "facebook" | "vimeo" | "drive" | "link";
  name: string;          // "YouTube"
  actionLabel: string;   // "Watch on YouTube"
  toneClass: string;     // brand colours live here only
};
export function getPlatformBadge(platform: VideoPlatform | null | undefined): PlatformBadgeInfo;
```

Mapping: `youtube` and `youtube-shorts` → YouTube (red `bg-red-600`), `facebook` → Facebook (`bg-[#1877F2]`), `vimeo` → Vimeo (`bg-black/70`, icon `Video`), `google_drive` → Drive (icon `HardDrive`), everything else → "Original video" (icon `Globe`). Lucide has no Vimeo or Drive logo, so those two use neutral icons; do not hand-draw brand logos.

**New component** `src/components/video/PlatformBadge.tsx`:

- An `<a href target="_blank" rel="noopener noreferrer">` (the link comes from the existing `useWatchLink`, so on Android a YouTube badge opens the YouTube app at your saved position, and iOS uses the normal https link; see the earlier watch-page plan).
- Size: `h-6`, icon 14 px, `rounded-md`, `px-1.5`. A tiny `ExternalLink` glyph (10 px) sits after the logo, always visible. That is the touch-screen cue, because touch has no hover.
- Hover and focus-visible (Tailwind 4 applies `hover:` only on devices that can hover): the pill grows to show the word "Watch" (width transition using `max-w`), gets `ring-2 ring-white/80`, a slightly stronger shadow and `scale-105`. `cursor-pointer`.
- `aria-label={actionLabel + " (opens in a new tab)"}` and `title={actionLabel}`.
- `motion-reduce:transition-none`.

**Why the markup must change:** today the platform text sits *inside* the thumbnail `<Link>`. A link inside a link is invalid HTML and breaks clicks. New structure:

```tsx
<div className="relative">
  <Link href={watchHref} className="block">
    <VideoThumbnail …>   {/* top-right cluster, duration, completed overlay stay here */}
  </Link>
  {video.source === "shared" && <SharedMark className="absolute left-2 top-2" />}   {/* pointer-events-none */}
  <PlatformBadge className="absolute bottom-3 left-2 z-10" … />                     {/* sibling, not child */}
</div>
```

**Other card changes in `VideoCard.tsx`:**

1. Delete the `<div className="mt-2"><a …>{watchAction.label}</a></div>` block and the `watchAction` constant.
2. Delete the `{pct}% watched` badge. If the chips row ends up empty (not completed, no priority), do not render the row.
3. Delete the "Your playlist / Shared" `<Badge>` in the text area.
4. Remove the old bottom-left platform text badge and the priority dot (`left-2 bottom-4`; it overlapped the platform badge when both were present).
5. **Recommended, easy to skip:** show priority as a coloured `Flag` in the existing top-right cluster (next to the star and clock), and drop the priority text badge from the chips row. This matches point 7 and keeps one place for the three state icons. Tooltip: "High priority".
6. `dragHandleProps` is typed `any` and no caller passes it (`VideoGrid` does not). Leave it, but it lives top-left on hover, so if it is ever used, move the shared icon right by 2.25 rem.
7. Fix `(video as any).creatorName` and `(video.createdAt as any)` while in the file if `VideoWithState` already has those fields (it does, `creatorName` is mapped in `personalVideoToVideoWithState`). Otherwise leave as is.

**Where the YouTube id comes from:** `VideoWithState` has `youtubeVideoId` (set in `personalVideoToVideoWithState`). Shared items from share records may not have it; fall back to `extractExternalVideoId(video.videoUrl)` (exists in `lib/video-platforms`, used by the share page).

**Same logo on the watch page (small, consistent):** `useWatchLink` also returns `platform`; `VideoActionsBar` shows `PlatformIcon` instead of `SquarePlay` for the "Watch on …" button. Keep its text rules (text from 576 px up).

**Tests** (`platformBadge.test.ts`): each platform maps to the right key/label; `youtube-shorts` maps to YouTube; unknown and `undefined` map to "link"; label text never contains the word "undefined".

**Acceptance:** cards show no percent, no big button; badge bottom-left opens the platform in a new tab (Android: app); hover shows "Watch" + ring; own-playlist cards show no top-left icon, shared cards show the `Users` icon; no nested-anchor warning in the browser console; checked in Library, Favorites and Dashboard (all use `VideoCard`).

### B2. Facebook player on mobile (point 2)

File: `src/components/video/FacebookEmbed.tsx`.

**Likely cause (from reading, not reproduced; confirm on a phone):** after Facebook draws its iframe, `fit()` computes `scale = Math.min(available / width, maxHeightScale, …)` with **no cap at 1**. If Facebook drew the player narrower than the phone screen, the scale is above 1 and the whole player (video and controls) is stretched with a CSS transform: controls look large and soft ("faded"). This code was added to make the video fill the box, so the fix must keep the box filled without enlarging the drawing.

**Fix, in two parts:**

1. **Stop upscaling.** `const scale = Math.min(1, available / width, heightLimit / height)`. The frame is already `bg-black` and centred, so any spare width becomes black bars, not blur. Move this maths into a pure function `computeFacebookScale({ available, width, height, maxHeight, viewportHeight })` in `src/lib/facebookFit.ts` and test it (never above 1; shrinks for narrow or short screens; ignores zero sizes).
2. **Ask Facebook for the real width.** The plugin supports a pixel `data-width`. Measure the frame before drawing:
   - `const [width, setWidth] = React.useState<number | null>(null)`; in a layout effect set it to `clamp(frame.clientWidth, 220, 750)`.
   - Render the `.fb-video` div only once `width` is known, with `data-width={width}` instead of `"auto"`; run `parseFacebookXfbml` after that.
   - Facebook then draws at the screen width (natural control size). `fit()` only has to shrink for height (tall Reels).
   - Do not remount on every resize (that would restart playback). Remount (via `key`) only when the orientation flips (portrait/landscape), the same rule the watch page uses for the sticky player.
3. Remove the three `console.log` lines that print the container HTML on every mount (noise in production). Keep `console.warn` for the real failure case.

**Fallback if (2) misbehaves on a real phone:** keep only (1) and accept black side bars on narrow Reels. Ship (1) first; do (2) after testing.

**Test on real devices (verify):** Android Chrome and iPhone Safari, one landscape Facebook video and one portrait Reel, portrait and landscape rotation: controls are normal size and sharp, no horizontal scroll, the video does not restart on rotation.

---

## 5. Phase C: in-app confirm dialog (point 6)

### Why the current one is not enough

`src/components/sync/ConfirmActionDialog.tsx` already exists, but it is a normal `Dialog`: left-aligned title and text, an **X button**, a footer row. It looks like a form. It is used only by the Google sync cards. The other 24 places still call the browser.

### Design (alert style, not form)

```
        ┌──────────────────────────────┐
        │            ( 🗑 )             │   40 px circle, tint of the tone
        │       Remove video?          │   centred, font-display, text-base
        │  "Intro to SQL" will be      │   centred, text-sm muted, max 3 lines
        │  removed from this playlist. │
        │  ┌─────────┐  ┌───────────┐  │
        │  │ Cancel  │  │  Remove   │  │   equal width; Remove is red for danger
        │  └─────────┘  └───────────┘  │
        └──────────────────────────────┘
```

- `max-w-sm`, `p-6`, `text-center`, **no X button**, buttons side by side (stacked on screens under 360 px).
- Three tones: `danger` (red button, `Trash2` icon), `warning` (`AlertTriangle`), `neutral` (`HelpCircle`, normal button).
- Focus starts on **Cancel**; Esc and a click outside cancel; Enter on a destructive dialog does not confirm. (The existing component already does the focus part; keep it.)
- Needs `hideClose` on `DialogContent` (`src/components/ui/dialog.tsx`): an optional prop that skips the X. Default stays `false`, so no other dialog changes.

### API

New files:
- `src/components/ui/confirm-provider.tsx`: `ConfirmProvider` and `useConfirm()`.
- Mount `ConfirmProvider` in `src/app/layout.tsx` inside `TooltipProvider` (it needs no auth), around `AuthProvider`.

```ts
type ConfirmOptions = {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;          // default "Confirm"
  cancelLabel?: string;           // default "Cancel"
  tone?: "danger" | "warning" | "neutral";   // default "neutral"
};
const confirm = useConfirm();                // (opts) => Promise<boolean>
if (!(await confirm({ title: "Remove video?", description: `"${v.title}" will be removed from this playlist.`, confirmLabel: "Remove", tone: "danger" }))) return;
```

Also `usePromptText()` (same provider): `await promptText({ title: "Rename category", defaultValue, confirmLabel: "Rename" })` → `string | null`, with one input. Needed for the single `window.prompt`.

Implementation notes:
- One dialog instance in the provider; a ref holds the pending promise `resolve`. Closing always resolves `false` (so no promise is left hanging).
- If `confirm()` is called while another is open, resolve the old one with `false` first.
- **Radix gotcha:** when a confirm is opened from a `DropdownMenuItem onSelect`, Radix may leave `pointer-events: none` on `<body>`, or return focus to the wrong element. Open the dialog on the next tick (`setTimeout(…, 0)`) inside the provider, and test every menu-triggered call site by hand.
- Keep `ConfirmActionDialog` (it supports an async confirm with a busy state and shows errors). Restyle its internals to the same look so the app has one look, keeping its props so the five sync files compile unchanged.

### Replace every browser dialog (24 call sites, 18 files)

| File | Calls | Tone |
|---|---|---|
| `app/playlists/page.tsx` (161) | delete playlist | danger |
| `app/playlists/[playlistId]/page.tsx` (685, 709, 839) | remove video, delete playlist, bulk remove | danger |
| `app/playlists/[playlistId]/[videoId]/page.tsx` (272) | replace summary with AI draft | warning |
| `app/video/[videoId]/page.tsx` (193) | same | warning |
| `app/goals/page.tsx` (301) | delete goal | danger |
| `app/study-materials/page.tsx` (156) | remove from Study Lamp (file stays in Drive) | warning |
| `app/settings/ai/page.tsx` (167), `app/settings/default-ai-connection/page.tsx` (138), `app/admin/ai-settings/page.tsx` (138) | delete AI connection | danger |
| `app/admin/playlists/page.tsx` (107), `app/admin/playlists/[playlistId]/page.tsx` (112) | delete playlist, remove video | danger |
| `app/admin/users/[userId]/page.tsx` (139, `window.confirm`) | make admin | warning |
| `components/google/DriveCard.tsx` (81, 97, 115, 203) | disconnect, migrate, delete old records, delete thumbnails | warning, neutral, danger, danger |
| `components/notes/BlockToolbar.tsx` (142, 243, `window.confirm`) | reset table, delete table | warning, danger |
| `components/settings/TaxonomySettings.tsx` (65) | delete category/tag | danger |
| `components/shared/TagCategoryPicker.tsx` (68 `prompt`, 74 `alert`, 79 `confirm`) | rename (prompt dialog), error (`toast.error`), delete category | neutral, –, danger |

Rules while converting:
- Keep the exact wording of the existing messages, but split into a short title and a one-line description. Put the item name in the description in quotes.
- `window.alert(...)` becomes `toast.error(...)` (sonner is already mounted).
- `BlockToolbar` runs inside the Tiptap editor: after the dialog closes, call `editor.chain().focus().run()` so typing continues.
- The confirm functions become `async`; check each caller is already inside an async handler or make it one. Several handlers (for example `handleDeletePlaylist`) already are.
- Add an ESLint guard so they do not come back: in `eslint.config.mjs` add `no-restricted-globals` for `confirm`, `alert`, `prompt`, and `no-restricted-properties` for `window.confirm`, `window.alert`, `window.prompt`.

### Tests

- `confirmOptions.test.ts` for the pure part (default labels and tone → icon/class mapping).
- Manual: for each of the 24 places, open it, press Esc (nothing happens), open again and Cancel (nothing happens), open again and confirm (action runs once). Check at 360 px and in dark mode. Check menu-triggered ones leave the page clickable afterwards.

**Acceptance:** `grep -rn "confirm(\|alert(\|prompt(" src --include=*.tsx` finds only `useConfirm` usages and the provider; the lint rule is on; one visual style everywhere.

---

## 6. Phase D: Note editor space (point 8)

### Answer to "should I show the page header in the editor?"

**Keep a header, but make it one line and make it collapse.** Removing it completely would take away the title field, Read, Save and the page menu. The problem is not that a header exists; it is that it is **tall and repeats itself**.

### What takes the space (from the code; heights are my estimates from class sizes, measure them in the browser)

Top to bottom on a laptop, in `/notes` with a page open:

| Block | Where | Approx. height |
|---|---|---|
| App header (`Header`, `h-14`) | `AppShell` | 56 px |
| Page header: breadcrumb (only when nested), title, "Last edited …" | `PageEditor` top block | 60 to 80 px |
| Page header: tags row (always shown, has an "Add tag" input) | same block | 28 px |
| Page header: "Stored encrypted · words · saved" row | same block | 24 px |
| Banners (recovered draft, conflict, not saved) | only sometimes | 36 px each |
| Formatting toolbar (`EditorToolbar`, sticky) | below header | 44 px |
| Footer status bar (`NoteStatusBar`: words, characters, status) | bottom | 24 px |
| On phones: the "Pages" button bar (`h-10`) | `NotesWorkspace` | 40 px |

That is about 240 to 260 px on desktop and about 300 px on a phone before any text appears. With the keyboard open on a phone it is easily half the visible area.

**Duplication found:** the header row shows word count and the save status, and the footer shows words, characters and the save status again.

### Changes

**D1. One-line page header** (`PageEditor.tsx`, the block starting `{!reading && (<div className="border-b …`):
- Row 1 only: `[breadcrumb (if any) above or inline] Title input … Read · Save · ⋯`. Title stays a normal editable field.
- Remove the third row (encrypted, word count, status). The footer already has words, characters and status. Keep the "encrypted / stored in Drive" meaning as a small `Lock` or `HardDrive` icon with the existing tooltip in the footer, left side.
- Remove the `WordCount` use from the header (leave the component if anything else imports it; check with grep).
- "Last edited …" moves into the footer on the right ("Edited 3 min ago", full date in the tooltip).
- Tags: replace the always-visible row with a `Tag` button in the title row showing a count; clicking opens a popover with the chips and the "Add tag" input. When the page already has tags, show them as small chips on the same line as the title only on screens from `md` up; below that they are in the popover.

Result: header about 52 px instead of about 130 px. Desktop overhead goes from about 250 px to about 175 px (56 + 52 + 44 + 24).

**D2. Collapse while scrolling** (mostly for phones and short laptops):
- `PageEditor` already has `handleScroll` on the scroll container. Add `compact` state: set when scrolling down past 64 px, cleared when scrolling up or near the top. Use a small hysteresis (8 px) so it does not flicker, and put the rule in a pure function `nextCompactState({ prev, scrollTop, delta })` in `src/lib/notes/headerCollapse.ts` with tests.
- The header collapses with `grid-template-rows: 1fr → 0fr` and an opacity fade (`motion-reduce:transition-none`). The sticky formatting toolbar stays, so formatting is always one tap away.
- Never collapse while the title field has focus, or while a banner (conflict, unsaved) is showing.

**D3. Focus button** (point of the biggest gain):
- Add a `Maximize2` / `Minimize2` button to the title row. It calls `setFocusMode(true)` from `useAppChrome()` (already used by Reading mode). The app sidebar, app header and the page list hide; Esc or the same button brings them back.
- Today Focus exists only inside Reading mode. This makes it available while writing. State is not saved.
- Focus mode overhead: title row + toolbar + footer = about 120 px.

**D4. Phones (optional second pass):**
- Move the formatting toolbar to the bottom of the editor, above the keyboard, using `window.visualViewport`. This is the usual mobile pattern and frees the top. It is more work and needs a real phone, so do D1 to D3 first and decide after measuring.
- On phones the "Pages" bar can merge into the page header row (a `Menu` icon at the left of the title row), saving the extra 40 px.

**Tests / acceptance:** `headerCollapse.test.ts` (scroll down collapses, scroll up restores, hysteresis, never collapses when pinned); measure with devtools before and after at 1366×768 and 390×844: header + toolbar + footer is under 30 % of the viewport (desktop) and the phone gets back at least 100 px; saving, conflict banner, reading mode, tags add/remove, "Save as template" all still work.

---

## 7. Phase E: one "My Learning" page (point 9)

### Recommendation: a new page with tabs, not Library

I compared two options.

| | **A. Put them into Library** | **B. New page "My Learning" with 4 tabs (chosen)** |
|---|---|---|
| Fits what the pages do | No. Library is "search and discover" (filters, sort, 24 per scroll). These four are your own shelves | Yes. Each tab keeps its own layout |
| Watch Later and Priority need drag-reorder | Conflicts with sorting and lazy loading | Kept as it is today |
| Priority needs groups (High, Medium, Low, then playlist) | Does not fit a flat grid | Kept |
| Continue Learning also lists PDFs/Word/Excel with a saved position | Library has no documents | Kept |
| Data | Library uses its own loader (`listAllPersonalVideos` + shares); the four use `useAllVideos` (cached in `AllVideosProvider`) | All four tabs share one cached `useAllVideos`, so switching tabs costs no extra Firestore reads |
| Sidebar | Library becomes crowded | 12 items become 9 |

Library keeps its job. Optional later (not in this plan): three small filter chips in Library (Favorites, Priority, Watch later), since personal videos in Library already carry `state` (`personalVideoToVideoWithState`). Shared videos have `state: null`, so the chips would apply to your own videos only; decide when you want it.

### Design

- Route `/learning`, sidebar label **My Learning**, icon `GraduationCap` (checked: exists in lucide-react 0.400.0).
- Tabs, in this order: **Continue** (`PlayCircle`), **Watch Later** (`Clock`), **Priority** (`Flag`), **Favorites** (`Star`). Each tab shows a count badge computed once from `useAllVideos`.
- Selected tab lives in the URL: `/learning?tab=watch-later`. Default tab: `continue`. Browser back/forward works; the tab strip scrolls sideways on phones.
- Page title and the one-line description change with the tab, reusing the existing texts.
- Use the existing `Tabs` from `components/ui/tabs.tsx`; only the active tab's content is mounted.

### Steps

**E1. Extract the four contents** (move code, no behaviour change):
- `app/continue-learning/page.tsx` → `components/learning/ContinueTab.tsx`
- `app/watch-later/page.tsx` → `components/learning/WatchLaterTab.tsx`
- `app/priority/page.tsx` → `components/learning/PriorityTab.tsx`
- `app/favorites/page.tsx` → `components/learning/FavoritesTab.tsx`
Each loses its own `AppShell`, `RequireAuth` and `<h1>`; the parent page provides them. Keep each `max-w` inside the tab content (Continue and Favorites are wide, Watch Later and Priority are `max-w-3xl`; keep them centred).

**E2. New page** `app/learning/page.tsx`: `RequireAuth` + `AppShell` + header + tab strip (counts) + the active tab. Add `src/lib/learningTabs.ts`: `parseLearningTab(value): "continue" | "watch-later" | "priority" | "favorites"` (unknown or missing → `continue`), with a test.

**E3. Keep old links working** (bookmarks, the keyboard shortcuts, the dashboard "View all"):
- Replace the four `page.tsx` files with a server-side `redirect()`:
  `/continue-learning` → `/learning?tab=continue`, `/watch-later` → `/learning?tab=watch-later`, `/priority` → `/learning?tab=priority`, `/favorites` → `/learning?tab=favorites`. (Or `redirects()` in `next.config.js`; read the Next 16 docs in `node_modules/next/dist/docs/` first, as `AGENTS.md` requires, and use whichever the docs recommend.)
- Update `lib/shortcuts.ts` (`c`, `w`, `f` point to the new URLs; add `p` for Priority only if the key is free) and the dashboard link `app/dashboard/page.tsx:533`.

**E4. Sidebar** (`components/layout/Sidebar.tsx`): remove the four items from `studentNav`, add one `My Learning` item after `Shared`. The tour anchor `nav-continue` moves to this item; update the matching step text in `lib/tour/tours.ts` and check `tourForPath` for these routes (verify).

**E5. Tests / acceptance:** `learningTabs.test.ts`; manual: each old URL lands on the right tab; counts match the old pages; drag-reorder in Watch Later and Priority still saves; switching tabs does not reload data (watch the network tab: no new Firestore reads); active highlight in the sidebar for all `/learning` URLs; tab strip usable at 360 px.

---

## 8. Phase F: tests and docs

1. New tests: `platformBadge`, `facebookFit`, `headerCollapse`, `learningTabs`, `confirmOptions`.
2. `docs/`: add this file as `Study-Lamp-Roadmap-v12-UI-Polish.md` (the repo keeps one roadmap file per version).
3. `docs/keyboard-shortcuts.md`: update the three changed shortcut targets.
4. Final: `npx tsc --noEmit`, `npm run lint`, `npm test`, then a build (`npm run build`).

---

## 9. Found along the way (not asked, worth fixing)

1. **Priority flag button does nothing** in `VideoListRow` and `VideoCard` (menu has no content). Fixed in A3.
2. **Nested links** in `VideoCard`: platform badge inside the thumbnail link. Fixed in B1.
3. `FacebookEmbed` prints the container HTML to the console on every mount. Removed in B2.
4. `VideoCard` and `Library` use `as any` for fields that already exist on the types (`creatorName`, `createdAt`). Clean up in the files being touched.
5. "Library" and "Playlists" use the same `ListVideo` icon in the sidebar. Suggest the `Library` icon for Library so the two are distinguishable; one-line change in `Sidebar.tsx` (checked: exists in lucide-react 0.400.0).

## 10. Not verified

Everything runtime. In particular: the z-index cause of point 1 and the scale cause of point 2 are from reading; the Note header heights are estimates; the Android intent and the Facebook plugin width behaviour need a real phone. All icon names used in this plan were checked against the real `lucide-react@0.400.0` package.

## 11. Questions you can answer later (a default is chosen for each)

1. Name of the merged page: default **My Learning**. Alternatives: "Queue", "Study Hub".
2. Show priority as a flag in the card's top-right icons and drop the priority text badge: default **yes**.
3. Remove the "% watched" text from the playlist video rows too (not only cards): default **no, cards only**.
4. Note on phones: formatting bar at the bottom (D4): default **decide after D1 to D3 are measured**.
