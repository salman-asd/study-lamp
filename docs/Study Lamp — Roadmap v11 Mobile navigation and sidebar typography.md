# Study Lamp — Roadmap v11: Mobile navigation and sidebar typography

Plan only, read from the `dev` branch (head `6d35e2c`), 29 December 2026. No repo files were changed.

## 1. What the code does today

| Finding | Where | What it means for the plan |
| --- | --- | --- |
| There is no top header. Each page has a `PageHeader`, moved on phones into a slot above `<main>` | `AppShell.tsx`, `PageHeader.tsx` | “Hide the header” means hiding this title bar |
| `<main>` scrolls, not the window | `AppShell.tsx` | Scroll detection listens on `<main>`; the browser’s own toolbars will not collapse |
| Phones navigate only through a drawer opened from the top left | `Sidebar.tsx`, `MobileMenuButton.tsx` | The most used pages are out of thumb reach |
| Four pages have their own floating button | playlists, bookmarks, study materials, goals | All four would collide with a bottom bar |
| `body` already pads for safe areas and the shell height subtracts them | `globals.css`, `AppShell.tsx` | The bar must **not** add the bottom inset again |
| Menu text is 13 px (14 px on touch); rows are 30 px even on touch | `Sidebar.tsx`, `--control-text` | Rows are too small to tap, not only to read |
| From 768 px up the full 224 px sidebar shows | `Sidebar.tsx` | Tablet portrait loses a lot of width |
| `QuickActions` already hosts the Add video and Create playlist dialogs | `QuickActions.tsx` | Reuse it for the + button |
| `/notes?new=1` already creates a note | `NotesWorkspace.tsx` | Create note needs no new logic |
| The app is on Next.js **16.5.1** and React 19 | `package.json` | Your v10.1 rules block says Next 14; use the block below |

The v10.1 roadmap in your message appears to be in the branch already (`ReaderToolbar`, `ViewerMenu`, `GeneralPrefsProvider` exist). I did not verify it, and this plan does not redo it.

## 2. Navigation design

### Phone (under 768 px)

```
┌─────────────────────────────┐
│ ☰  Playlists            (i) │  title bar, hides on scroll
│                             │
│          content            │
│                             │
│  Home  Playlists ( + ) Materials  Note │
└─────────────────────────────┘
```

| Slot | Route | Why |
| --- | --- | --- |
| Home | `/dashboard` | PWA start page, continue learning, goals |
| Playlists | `/playlists` | The core video workflow |
| + | create sheet | One place to create |
| Materials | `/study-materials` | Frequent reading workflow |
| Note | `/notes` | Frequent capture workflow |

Library, Bookmarks, Shared, My Learning, Goals, Roadmap, Settings, admin, account and notifications stay in the ☰ drawer. On phones the drawer leaves out the four bar items, so nothing appears twice. On screens where the bar is absent, the drawer lists everything.

I have no usage data, so these four are a judgement from the features. If you use Bookmarks more than Materials, it is a one-line swap in the config. There is no “More” tab because ☰ already does that job. The trade-off is that ☰ stays at the top; scrolling up slightly brings it back.

### The + sheet

A bottom sheet, built on the existing `Dialog`. The action belonging to the current page is listed first.

| Action | How it works |
| --- | --- |
| Add video | existing `QuickAddVideoDialog` |
| Create playlist | existing `QuickAddPlaylistDialog` |
| Import playlist | `/playlists/import`, disabled offline |
| Create note | `/notes?new=1` |
| Add bookmark | `/bookmarks?add=1` (small new handler) |
| Add study material | `/study-materials?add=1` (small new handler), disabled offline |
| Add goal | only on `/goals`, `/goals?add=1` |
| Import bookmarks | only on `/bookmarks`, `/bookmarks?import=1` |

### Where the bar is shown

| Screen | Bar | Scroll hiding |
| --- | --- | --- |
| Lists and dashboards | shown | yes |
| Video watch pages | shown | yes, in portrait |
| Note list | shown | no (nested scroller) |
| Note editor | hidden | — |
| Document reader and focus mode | hidden | — |
| Login, onboarding, signed-out share pages | hidden | — |
| Bookmark multi-select | hidden (`BulkBar` takes its place) | — |
| Text field focused with keyboard open | hidden | — |

### Tablet and desktop

- **768–1023 px:** the existing icon rail by default, with 44 px targets on touch. A saved choice to expand wins.
- **1024 px and up:** sidebar as today, with the new typography.
- **No bottom bar from 768 px up.** A phone in landscape that is wider than that gets the rail.

## 3. Scroll behaviour

| Rule | Value (tune on a real device) |
| --- | --- |
| Always visible near the top | scroll position under 48 px |
| Hide after scrolling down | 24 px in one direction |
| Show after scrolling up | 12 px in one direction |
| Scrolling stops | state stays as it is |
| Short page | never hide if there is under 180 px to scroll |
| Rubber-band overscroll | clamp the position before comparing |
| Route change | show |
| Scroll restoration and code-driven scrolling | ignored until the user touches, wheels or presses a key |
| Focus moves into the bar or title bar | show |
| Motion | `transform` only, 200 ms; off with reduced motion |

Both bars **overlay** `<main>`, which keeps constant top and bottom padding. Collapsing their height instead would resize the scroller, move the content and cause flicker. Because of this, sticky elements inside `<main>` must follow a shared `--app-header-offset` variable (3rem when shown, 0 when hidden).

## 4. Typography

Add navigation tokens and leave `--control-text` alone, so buttons and inputs across the app do not change.

| Token | Mouse | Touch |
| --- | --- | --- |
| `--nav-text` | 14 px | 15 px |
| `--nav-line` | 20 px | 20 px |
| `--nav-row` | 34 px | 44 px |
| `--nav-icon` | 18 px | 20 px |

- Weight 500 everywhere. Active state uses colour and background, so labels do not shift.
- Long labels truncate and carry a `title`. Width stays `w-56`; check “Default AI Connection” and the indented Settings items.
- Apply to main links, Settings and its submenu, admin links and `SidebarFooter` rows. Section labels stay 12 px.
- Bottom bar labels are 12 px, the smallest size your UI guidelines allow.

## 5. Rules block for the coding session

```
Project: Study Lamp (github.com/salmanshafiq00/Study-Lamp, branch dev). Next.js 16.5.1 App Router, React 19,
Tailwind 4 (tokens in src/app/globals.css, no tailwind.config), Radix, lucide-react, Firebase free plan.
Read docs/ui-guidelines.md and AGENTS.md first.
- Read every file under "Read first". Never invent props, paths or APIs; say when something is missing.
- Smallest change. No new dependencies. No unrelated refactors. Do not revive the unused Header.tsx.
- Keep routes, permissions and business logic. No placeholder actions.
- One source of truth for navigation items. Use existing colour tokens.
- Add tests for pure logic. Run typecheck, lint, test and build; report real output.
- Say which widths and devices you could not check.
- End with files changed by folder, manual test steps and open doubts.
```

## 6. Steps

Do them in order. Each one leaves the app usable.

### N1 — Navigation config and typography

```
Read first: components/layout/Sidebar.tsx, SidebarFooter.tsx, app/globals.css, lib/tour/tours.ts.
1. New src/lib/navigation/navConfig.ts: all student, settings and admin items (href, label, shortLabel, icon,
   tour id, match rule, bottomBar order). Move the active-state logic here as isNavActive(item, pathname).
   /playlists/[id] and /playlists/[id]/[videoId] should mark Playlists active.
2. Sidebar.tsx renders from the config. No visual change other than typography and the active fix.
3. globals.css: add --nav-text, --nav-line, --nav-row, --nav-icon with the (pointer: coarse) values from
   section 4. Use them in Sidebar and SidebarFooter. Rail buttons use --nav-row for both sides.
4. Tests: isNavActive table; bottomBar returns exactly four items in order.
```

**Done when:** drawer rows are 44 px on a phone, nothing wraps or overflows, desktop rail still works.

### N2 — Bottom bar and layout

```
Read first: AppShell.tsx, AppChromeContext.tsx, PageHeader.tsx, PwaInstallHint.tsx, BulkBar.tsx,
DocumentStudyPanel.tsx, NotesRoute.tsx, NotesWorkspace.tsx.
1. New components/layout/BottomNav.tsx: <nav aria-label="Primary">, five equal slots, md:hidden, print:hidden,
   height 3.75rem, links from navConfig with aria-current, icon + label, a pill behind the active icon.
   Centre button: 52 px circle in bg-accent, aria-label "Create", aria-haspopup="dialog".
2. Render it inside AppShell as an absolute overlay at the bottom of the content column. No safe-area padding
   (body already has it). Set --bottom-nav-space (3.75rem when the bar applies, else 0px); add it to <main>
   bottom padding and to PwaInstallHint's offset.
3. AppChromeContext: add a way for a page to hide the bar, e.g. useHideBottomNav(boolean), safe with several
   callers. Use it for: note editor open, document reader, bookmark selection, onboarding.
4. In the phone drawer only, omit the four bar items when the bar is present.
```

**Done when:** at 360 and 414 px the last row of every list scrolls fully above the bar, and nothing overlaps.

### N3 — Create sheet and removal of floating buttons

```
Read first: QuickActions.tsx, QuickAddVideoDialog.tsx, QuickAddPlaylistDialog.tsx, the four pages with
.fab-mobile, app/capture/page.tsx, DocumentStudyMobileSheet (Back-button pattern), ui/dialog.tsx.
1. QuickActions becomes the single host of the two quick-add dialogs and exposes openers through context.
   Shortcuts A and C keep working.
2. New CreateSheet.tsx with the actions in section 2, contextual action first, rows at least 48 px.
3. Android Back closes the sheet (history entry, as DocumentStudyMobileSheet does). A navigation action must
   replace that entry, not call history.back() and then push. Open dialogs only after the sheet has closed.
4. Handle ?add=1 on bookmarks, study materials and goals, and ?import=1 on bookmarks: open the existing
   dialog once, then remove only that parameter (keep ?type= and others).
5. After a quick add, dispatch "sl:content-created" so an open list reloads (playlists, playlist detail).
6. Check whether QuickAddVideoDialog can preselect the current playlist. If it cannot, say so; do not fake it.
7. Remove the four .fab-mobile blocks and the CSS class, only after each action is reachable from the sheet.
   Between 640 and 767 px make sure header buttons are not duplicated by the sheet in a confusing way.
```

**Done when:** every old floating-button action still works, online and offline, and a new item appears without reload.

### N4 — Hide on scroll

```
Read first: AppShell.tsx, useScrollRestoration.ts, PageHeader.tsx, WatchLayout.tsx, BulkBar.tsx,
SettingsLayout.tsx, app/playlists/[playlistId]/page.tsx (the sticky filter row).
1. Pure lib/navigation/chromeVisibility.ts: (state, {scrollTop, maxScroll}) -> state, using section 3 values.
2. useAutoHideChrome(mainRef): passive scroll listener, one requestAnimationFrame per frame, set React state
   only when visibility changes. Reset on route change. Ignore scroll until user input.
3. Below md, make the title bar slot an overlay above <main>; give <main> matching top padding only when a
   title bar exists (video pages render an inline menu button instead).
4. Translate both bars. The bottom one moves by 100% + env(safe-area-inset-bottom).
5. Set --app-header-offset and use it in every sticky element inside <main> (search for "sticky").
6. Keyboard: hide the bar while an input, textarea or contenteditable is focused and visualViewport shows
   the keyboard (height difference over 150 px). Restore when the keyboard closes.
7. Tests: the reducer (jitter, direction change, top zone, short page, overscroll).
```

**Done when:** no flicker on slow back-and-forth drags, Back restores position with bars visible, sticky video and filter rows leave no gap.

### N5 — Tablet, tour and polish

```
1. With no saved preference, collapse the sidebar at 768-1023 px. Never overwrite a saved choice. Avoid a
   hydration mismatch and a visible width animation on first load.
2. lib/tour/tours.ts: on phones point the Playlists step at the bottom bar and add a step for +. Keep the
   drawer steps for Roadmap, Goals and Settings. Update tours.test.ts and bump the tour version.
3. Pressed, focus-visible and active states on bar and sheet, in light and dark.
4. docs/ui-guidelines.md: replace the "no top header" navigation note with the bar, sheet and offset rules.
```

### N6 — Verification

Widths: 360, 414, 767, 768, 1023, 1024, 1440. Devices: Android Chrome and installed PWA; iPhone Safari and installed PWA.

- [ ] Scroll down and up on playlists, bookmarks, a long playlist and a watch page
- [ ] Every bar item, every + action, Android Back with the sheet open
- [ ] Keyboard open in search, dialogs and the note editor
- [ ] Video playback and fullscreen are unaffected by hiding
- [ ] Install hint, toasts and bulk bar do not overlap the bar
- [ ] Keyboard-only and screen reader: bar is labelled, current page announced
- [ ] Offline: disabled actions are clearly disabled
- [ ] Print still hides all navigation

## 7. Baseline before you start

Measured in a scratch copy. My sandbox could not download `xlsx` 0.20.3 from its CDN, so I substituted 0.18.5 there.

| Check | Result today |
| --- | --- |
| `tsc --noEmit` | passes |
| `npm test` | 1814 of 1814 pass |
| `eslint .` | **fails**: 100 errors, 9 warnings, already there |
| `next build` | not run |
| Browser or device check | not done |

The bar for this work is no new lint problems; fixing the old ones is a separate task.
