# Study Lamp — Roadmap v15 (verify the PWA + offline build, make it fluid)

Follows v14. Read from the public repo `salmanshafiq00/Study-Lamp`, commit `572965d` ("feat(offline): implement user profile caching and warm-up routes", 2026-12-19). I read source, rendered the icon PNGs and re-generated the icon set. **I did not run `tsc`, the tests, a browser or a device.** Everything marked **(verify)** needs a production build (`npm run build && npm start`) or a real device.

---

## 1. Verdict

You built most of what v14 asked for, and the structure is good. The problem is that several pieces are **wired only halfway**, so the app looks offline-ready but does not behave that way in the places that matter most (notes, bookmarks, opening anything you have not opened before).

| Area | State |
|---|---|
| App icon | **Broken**: the PNGs are a solid gold blob, not the logo (root cause in §2). Fixed files are delivered with this plan. |
| Manifest | Good: `id`, `lang`, `display_override`, `launch_handler`, `share_target`, 4 shortcuts. Missing: monochrome icon, screenshots. One shortcut (`/notes?new=1`) does nothing. |
| Service worker | Good base: versioned caches via `?v=<build>`, shared `sw-routing.js`, cached navigation fallback, RSC cache, image cache, WASM cache, `WARM` / `CLEAR` / `GET_INFO` messages. Real gaps in §3. |
| Update flow | Fixed from v14: reload only if a controller existed **and** the user accepted; drafts are flushed first; other tabs are told via `BroadcastChannel`. |
| Offline data | `readThrough.ts` is correct but **adopted in only 5 places** (goals, notifications, personal documents, large text, profile). Notes, bookmarks (links and video moments), playlists, library and roadmaps still call `getDocs` / `getDoc` directly. |
| Writes | Firestore queues its own writes (good). The custom outbox covers only preferences and quiz attempts. The "pending" counter is in memory only (F7). |
| Notes | Encrypted offline bodies + key cache exist. The O5 helpers (`resolveNoteConflict`, `selectNotesToEvict`, `dedupeSyncedNoteIds`, `AUTO_CACHE_NOTES_LIMIT`) are **not used anywhere** except their own tests. |
| Study files | Pins are wired into the study-material page. |
| Privacy | `wipe.ts` is solid (terminate + clear Firestore, drafts, pins, SW caches, shared-device flag). One hole: F7. |
| Offline Center | Exists (`OfflineCenterCard`): storage estimate and persistence request work. The "ready" ticks can be false (F3). |

---

## 2. The icon bug (the thing you saw)

**Cause.** The source SVGs draw the book glyph inside a scaled group but keep the *unscaled* stroke width:

- `source-apple.svg`: `stroke-width="10"` inside `scale(5)` gives a **50 px** stroke on a 120 px glyph.
- `source-maskable.svg`: `stroke-width="18"` inside `scale(10.67)` gives a **192 px** stroke.

The strokes swallow the whole drawing, so every PNG is a solid gold rounded blob on dark green (I viewed `icon-512.png` and `icon-maskable-512.png`: both are the blob; they also have the same shape and are only different files). The in-app logo is the lucide `BookOpenCheck` in gold (Sidebar, `icon.svg`), so that is the mark I used.

Second small bug: `src/app/icon.svg` has `stroke="&#9;#e1a847"` (a tab character inside the colour) and no background, so the browser-tab icon can render with no stroke on some browsers and is invisible on dark tab bars.

**Fix delivered:** `study-lamp-icon-fix.zip` (drop-in, same paths).

- `public/icons/icon-192.png`, `icon-512.png`: rounded dark-green tile, gold book-with-check at the in-app stroke weight (stroke 2 in a 24-unit box).
- `public/icons/icon-maskable-512.png`: full-bleed green, glyph about 52 % wide, inside the 80 % maskable safe circle.
- `public/icons/apple-touch-icon.png`: 180 px, **opaque** RGB (no black corners on iOS).
- `public/icons/source-any.svg`, `source-maskable.svg`, `source-apple.svg`: corrected sources (stroke 2).
- `src/app/icon.svg`: clean favicon (valid colour, green tile).

**Important: existing installs keep the old icon.** The service worker caches `/icons/*` cache-first, and browsers copy the icon at install time. After deploying:

1. Rename the files with a version (`icon-192.v2.png`, `icon-512.v2.png`, `icon-maskable-512.v2.png`, `apple-touch-icon.v2.png`) and update `manifest.ts`, `layout.tsx` (`icons.apple`) and `PRECACHE` in `sw.js`. A new URL defeats every cache.
2. Android Chrome updates a WebAPK's icon on its own within days **(verify)**; fastest is uninstall and reinstall.
3. iPhone/iPad: remove the home-screen icon and "Add to Home Screen" again (iOS never refreshes it).
4. Desktop Chrome/Edge: uninstall the app (`chrome://apps`) and install again.
5. Add a CI test that guards against this class of bug (step P1): render each PNG, count gold pixels, fail if more than 25 % of the image is gold (the blob is about 60 %).

**Question for you:** is the gold `BookOpenCheck` book the logo you want on the app icon? If you have a different logo file, send it and I will rebuild the set from it.

---

## 3. Findings in the current code

Ordered by how much they hurt the user. **H** high, **M** medium, **L** low.

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| F1 | H | **Opening a note, document, video or playlist you have not opened before fails offline.** Only exact URLs seen before are in the shell cache; the fallback (`staticSectionFallbackPath`) works only for the 15 static sections in `STATIC_SECTION_ROUTES`. `/notes/[pageId]` is dynamic, even though `NotesRoute` is one shared workspace for `/notes` and `/notes/[pageId]` (its own comment says so). | `public/sw-routing.js`, `sw.js` `handleNavigation`, `src/app/notes/[pageId]/page.tsx` |
| F2 | H | **Warm-up caches HTML and RSC only, not the JavaScript.** `warmUrls` fetches each route's page and RSC payload, but the route's JS chunks are cached only when the browser itself requests them. Only 4 components are dynamically imported in `warmCodeChunks`. A route you never opened while online (Goals, Roadmap, Library...) can show HTML offline and then never hydrate. **(verify)** | `sw.js` `warmUrls`, `warmRoutes.ts` |
| F3 | H | **The Offline Center can say "ready" when it is not.** When the worker returns no result in forced mode, the checklist stores `ok: navigator.onLine`. Readiness is a guess, not a measurement. | `warmRoutes.ts` `runWarmUp` |
| F4 | M | **Warm sidebar pages are the first to be evicted.** The shell cache is trimmed oldest-first at 60 entries; warm pages are inserted first, and every static navigation with a query writes two entries. After a normal week of use, Dashboard/Goals can be gone. | `sw.js` `MAX_SHELL_ENTRIES`, `handleNavigation` |
| F5 | M | **Navigation preload has no timeout.** `await event.preloadResponse` is not raced against `NAV_TIMEOUT_MS`, so on a dead Wi-Fi ("lie-fi") the page can hang instead of falling back to cache. **(verify)** | `sw.js` `handleNavigation` |
| F6 | H | **Notes and bookmarks read straight from Firestore.** `listPages` (inside `cachedRead`), `getPage`, `loadBody`, `listLinks`, `listBookmarks`, `listVideoBookmarks` do not use `readDoc` / `readDocs`. Offline cold start can wait for the Firestore SDK's own offline detection (several seconds) before the cached data appears **(verify)**, and there is no "from cache" marker. | `src/lib/notes/data.ts`, `firestore/links.ts`, `bookmarks.ts`, `videoBookmarks.ts` |
| F7 | H | **Unsynced Firestore writes are invisible after a reload.** `pendingCount` is a module variable. Firestore keeps queued writes on disk, but after a reload the counter is 0, so the chip says everything is synced. The wipe on sign-out (`terminate` + `clearIndexedDbPersistence`) then deletes queued writes without a warning, because nothing checks Firestore itself. **(verify the guard)** | `offlineWrite.ts`, `usePendingWrites.ts`, `wipe.ts` |
| F8 | M | **Notes conflict and cache-limit logic is dead code.** No file outside tests uses `resolveNoteConflict`, `selectNotesToEvict`, `dedupeSyncedNoteIds`. `loadBody` ignores `cached.rev`. There is no "make all notes available" and no cap on cached bodies. | grep, `src/lib/notes/offlineNotes.ts`, `data.ts` |
| F9 | M | **The "New Note" app shortcut does nothing.** The manifest points to `/notes?new=1`; nothing reads `new`. | `manifest.ts` |
| F10 | M | Only `study-materials/[documentId]` uses `OfflineGuard`. Other online-only buttons (AI, Drive, YouTube lookup, share) still fail with a toast or silently. | grep |
| F11 | L | Icons are cache-first with fixed names, and listed in `PRECACHE`, so a corrected icon does not reach existing installs (see §2). | `sw.js` |
| F12 | L | No `monochrome` icon (Android 13+ themed icons), no screenshots (richer Chrome install dialog). | `manifest.ts` |
| F13 | L | Link titles: `title` falls back to the URL when offline; nothing fills it in later. Duplicate check uses only the list already loaded. | `links.ts` `cleanLinkFields` / `addLink` |

**What is solid, keep it:** `shouldReloadOnControllerChange`, cache naming by build id, the shared `sw-routing.js`, `readThrough.ts` (with `decideRead` and permission-denied handling), `outbox.ts` with idempotency keys, `/api/health` and the connectivity state machine, `wipe.ts` ordering and shared-device mode, pins and `resolveSourceDecision`, encrypted `offlineBodies`, the BroadcastChannel update prompt.

---

## 4. What "fluid" means here (design rules)

1. **Local first.** Every list and page paints from local data immediately, then refreshes quietly. Nothing waits on the network to show something the device already has.
2. **Optimistic and durable.** Every edit appears instantly, is saved on the device first, and survives closing the app. Items carry a small "saved on this device" dot until the server confirms.
3. **One honest sync state.** Online / Offline / Syncing N / Needs attention, computed from what is really queued (including queued Firestore writes after a reload), shown in one place.
4. **A shell that always opens.** Any in-app URL opens offline; if its data is missing, the page says so inside a working screen instead of showing the generic offline page.
5. **No silent loss.** Sign-out, "clear offline data" and updates never delete unsynced work without a clear choice.
6. **Same on every device.** No feature depends on Background Sync, `beforeinstallprompt` or a build step; iOS gets foreground flush and explicit guidance.

---

## 5. Decisions (FINAL for v15)

- **FD1 Local-first read mode.** Add `readLocalFirst(query)` to `readThrough.ts`: returns the cache result at once (`fromCache: true`) and then a server refresh through a callback. Same server reads as today (one per page load), no extra Firestore cost; first paint becomes instant.
- **FD2 Offline Router.** Let one cached HTML shell serve every dynamic URL of a client-driven section (`/notes/*`, `/study-materials/*`, `/video/*`, `/playlists/*`). Spike first (step P2b): the page must take its id from the browser URL, not from server `params`. If Next 16 hydration rejects this **(verify)**, fall back to query-style URLs (`/notes?p=<id>`) with redirects from the old paths.
- **FD3 Chunk-aware warm-up.** The worker reads the HTML it just fetched and caches every `/_next/static/...` script, stylesheet and preload it references.
- **FD4 Measured readiness.** The checklist ticks only when the worker confirms the route HTML **and** its chunks **and** (for data modules) a cached query result exist.
- **FD5 Pending state from the source.** Use `waitForPendingWrites(db)` at start and after each queued write, plus `onSnapshotsInSync`, so the chip is right after a reload; the wipe asks before deleting when anything is pending.
- **FD6 Notes stay end-to-end encrypted.** Offline search stays client-side over decrypted titles/tags/excerpts; no plaintext is sent to the server.
- **FD7 Conflicts keep both.** On a revision clash, the offline version is saved as a conflict copy; nothing is overwritten.
- **FD8 Optional offline reading of bookmarks.** "Save a readable copy" (opt-in per link, text only) through a server route with SSRF protection. Separate step, can be skipped.
- **FD9 Tab coordination.** Use the Web Locks API so only one tab or window flushes the queues, and share connectivity/sync state through `BroadcastChannel`.
- Still in force: narrow Google scopes, no per-event Firestore writes, documents under 20 KB, no AI or Google writes in the queue, no video downloads, shared-device mode, no `as any` on boundaries.

---

## 6. Steps at a glance

| Step | Title | Risk | Depends on |
|---|---|---|---|
| P0 | Verify on real browsers/devices | none | none |
| P1 | Icons: apply fix, version names, monochrome, CI guard | low | none |
| P2 | Worker correctness: chunk warm-up, protected shell, preload timeout, honest readiness | medium | P0 |
| P2b | Offline Router spike and rollout | **high** | P2 |
| P3 | Local-first reads for every module | medium | none |
| P4 | Sync engine: durable pending state, badges, locks, safe wipe | medium-high | P3 |
| P5 | Notes: finish and polish | medium | P3, P4 |
| P6 | Bookmarks: finish and polish | medium | P3, P4 |
| P7 | Module pass: playlists, library, roadmap, goals, dashboard, video | medium | P3, P4 |
| P8 | Install and platform polish | low | P1 |
| P9 | Offline Center v2 | low-medium | P2, P4 |
| P10 | Tests, e2e, release checklist | low | all |

**Order:** P0, P1, P2, P3, P4, P5, P6, P2b, P7, P8, P9, P10. P1 ships alone, today.

---

## 7. Global Rules block (paste once per session)

```
You are working in the existing Next.js 16 (App Router) project Study Lamp (Firebase Auth + Firestore on the FREE
Spark plan, Tailwind, Radix UI, sonner). Source under src/. Server code in src/lib/server/ uses the Firebase ADMIN SDK
only. Routes authenticate with a Firebase ID token (withAuthedRoute). AGENTS.md: read the Next docs in
node_modules/next/dist/docs before touching config.

FINAL decisions: narrow Google scopes; Google writes previewed and confirmed; Firestore docs under 20 KB, every list
has limit(), no per-event writes; AI languages EN/BN; notes stay end-to-end encrypted; no video downloads.

Offline rules:
1. The worker never caches /api/*, /__/auth, Firebase/Google endpoints, Set-Cookie responses, opaque responses.
2. No tokens, signed URLs or plaintext note content in any cache key, URL or log.
3. Never show "saved", "synced", "ready" or "available offline" unless it was measured. Every claim has a test.
4. AI calls and Google writes are never queued: disable the control with a reason (OfflineGuard).
5. Local first: paint from local data, refresh in the background. Never block a screen on the network.
6. No data is deleted without a confirm that lists what would be lost, including unsynced changes.
7. No `as any`, no `catch (e: any)` on request, response, storage or Google boundaries.
8. READ FIRST every listed file. Never invent paths or APIs; search and say so when something is missing.
9. Smallest change that satisfies the task. Add unit tests for pure logic. Run npx tsc --noEmit, npm run lint,
   npm test and report REAL output; say what could not be run.
10. (verify) items need `npm run build && npm start` in a real browser or device (the worker registers in production only).
11. UI work: list widths and platforms checked (360, 768, 1024, 1280, 1536 px; tab and installed).
12. End with: files changed (by folder) / manual test steps / Firestore read-write cost / anything unsure / real output.
```

---

## STEP P0 — Verify on real browsers and devices (manual, about 60 minutes)

Use the deployed production build and Chrome DevTools → Application on desktop; then one Android phone and one iPhone/iPad.

1. **Icon:** Application → Manifest shows the real logo (not a blob). Maskable preview: logo inside the circle.
2. **Offline reload of a visited page:** open Dashboard, Notes, Saved, Goals online; Network → Offline; reload each. Expect: they open.
3. **F1:** while online open note A only. Offline: open note B from the notes tree. Expect today: the offline page or a dead screen.
4. **F2:** clear site data, sign in, run "Get ready for offline" (Settings → General → Offline), go offline, open Goals and Roadmap for the first time. Expect: HTML but no interactivity, or an error.
5. **F3:** after step 4, are the ticks green anyway?
6. **F6:** offline cold start (close tab, reopen): time until Saved → Links and Notes show content. Time until the first spinner ends.
7. **F7:** offline, add a saved link and edit a note, reload the page: does the chip still show pending changes? Then Sign out and check whether unsent changes are warned about.
8. **F9:** long-press the installed app icon on Android, choose "New Note": does a new note open?
9. **F5:** Network → "Slow 3G"/custom with 0 kbps (not "Offline"), open a visited page: does it fall back within about 4 s?
10. Write confirmed / not reproduced beside each finding; drop anything not reproduced.

---

## STEP P1 — Icons (ship first)

```
TASK P1 — correct, version and guard the app icons.
Read first: public/icons/*, src/app/icon.svg, src/app/manifest.ts, src/app/layout.tsx (metadata.icons), public/sw.js
(PRECACHE), public/sw-routing.js (isStatic rules for /icons/).

1. Copy the files from study-lamp-icon-fix.zip over public/icons/ and src/app/icon.svg.
2. Version the names: icon-192.v2.png, icon-512.v2.png, icon-maskable-512.v2.png, apple-touch-icon.v2.png (rename
   and update manifest.ts, layout.tsx icons.apple, PRECACHE in sw.js). Keep the old files for one release so open
   clients do not 404, then delete them.
3. Manifest: add a monochrome icon (white glyph on transparent, 512 px, purpose "monochrome") for Android themed
   icons; keep "any" and "maskable" as separate entries (do not combine purposes). Add shortcuts icons using the v2
   192 file. Screenshots only when real screenshots exist (wide 1280x720 and narrow 750x1334, form_factor set).
4. scripts/checkIcons.mjs: with sharp (devDependency), for each PNG in public/icons verify the size, that apple and
   maskable have no alpha, and that gold pixels (#e1a847 within a tolerance) are between 3 % and 25 % of the image.
   Wire it into `npm test` through scripts/runTests.mjs. A blob fails; the real logo passes.
5. Store the generator (the small node script that renders the SVGs) in scripts/generateIcons.mjs so the icons can
   be rebuilt from the SVG sources with `node scripts/generateIcons.mjs`.
6. docs/deploy.md: "Changing the icon" section with the reinstall steps per platform.
```

**Test:** the check script passes; Application → Manifest shows the logo; reinstall on a phone shows the logo on the home screen.

---

## STEP P2 — Worker correctness

**Fixes:** F2, F3, F4, F5.

```
TASK P2 — make warm-up complete, durable and honest.
Read first: public/sw.js, public/sw-routing.js, src/lib/offline/warmRoutes.ts, src/components/settings/
OfflineCenterCard.tsx, src/components/pwa/OfflineCachedLinks.tsx, the sw-routing tests.

1. F2: in warmUrls, after fetching a route's HTML, extract every same-origin URL matching
   /_next/static/[^"'\s)]+\.(js|css|woff2?) from the markup (src, href, preload) and cache each in the static cache
   (cache-first rules unchanged). Also cache the route's CSS. Report counts per route in the WARM_DONE message:
   { url, html: bool, chunks: { found, cached } }.
2. F4: add a "protected" list (the SIDEBAR_WARM_ROUTES and /offline). keysToTrim must never return a protected
   key; raise the limit to 80 and trim only unprotected entries. Do not store a second copy for ?source=pwa and
   other query variants of static routes; look them up with ignoreSearch instead.
3. F5: race event.preloadResponse against NAV_TIMEOUT_MS; if it loses, fall through to cache.
4. F3: readiness must be measured. Extend GET_INFO to return, per sidebar route, { html: bool, chunksCached: n,
   chunksFound: n }. getWarmChecklist() becomes async and maps a route to ok only when html is true and all found
   chunks are cached. Remove the `ok: navigator.onLine` fallback; when the worker is not active the checklist shows
   "Not ready: the app is not installed as an offline app in this browser".
5. Keep warm-up limits: once per 24 h automatic, skipped on data saver or cellular; the manual button always runs.
6. Tests (pure, in sw-routing): chunk extraction from sample HTML (dedupes, ignores cross-origin and /api), protected
   keys never trimmed, readiness mapping.
```

**Test (production build):** clear site data, run "Get ready", go offline: every sidebar section opens **and works** (interactive), including ones never opened before.

---

## STEP P2b — Offline Router (dynamic routes without a visit)

**Fixes:** F1. **Risk:** high. Do the spike first and report before changing routes.

```
TASK P2b — any note, document, video or playlist URL opens offline if its data is on the device.
Read first: src/app/notes/[pageId]/page.tsx, src/components/notes/NotesRoute.tsx and NotesProvider, src/app/
study-materials/[documentId]/page.tsx, the video and playlists [id] pages, public/sw-routing.js
(isDynamicRoutePath, staticSectionFallbackPath), node_modules/next/dist/docs (App Router, caching, hydration).

SPIKE (no product change): on a production build, make NotesRoute read the page id from usePathname() instead of
the server `params`, and let the worker answer an offline navigation to /notes/<unvisited-id> with the cached
/notes HTML (and the cached RSC for /notes). Report whether Next 16 hydrates and shows the right note, whether the
URL is kept, and whether history/back still behave. If it fails, try Option B: notes use /notes?p=<id>.
ROLLOUT (after the report is accepted), one section at a time: notes, study-materials, video, playlists.
 1. Section pages take the id from the URL on the client; the server page becomes a thin shell.
 2. sw-routing: dynamicShellFallback(pathname) maps /notes/*, /study-materials/*, /video/*, /playlists/* to the
    section shell, used only when the exact URL has no cache entry. Never used when online.
 3. Inside the shell, if the data for that id is not on the device, show a normal in-page empty state ("This note
    is not available offline yet") with a link to the list; never the generic offline page.
 4. Tests: dynamicShellFallback table; the page-id parser for both URL styles.
```

**Test:** offline, open a note you have never opened but whose body is on the device (recent 30, or "all notes" from P5); open a missing one and see the in-page message.

---

## STEP P3 — Local-first reads for every module

**Fixes:** F6. **Cost:** no extra Firestore reads (the server refresh replaces today's single read).

```
TASK P3 — instant paint everywhere, honest "offline copy" marker.
Read first: src/lib/firestore/readThrough.ts (+ test), src/lib/firestore/{links,bookmarks,videoBookmarks,
playlists,personalPlaylists,roadmaps,userVideoState,categoriesTags,plan,notes}.ts, src/lib/notes/data.ts
(cachedRead, listPages, getPage, loadBody), src/components/video/AllVideosProvider.tsx, src/hooks/useVideoLibrary.ts,
src/app/dashboard/**, src/app/saved/page.tsx, docs/firestore-budget.md.

1. readThrough.ts: add readLocalFirst(query, onFresh): returns getDocsFromCache immediately (if the cache has the
   query) and then calls onFresh(serverSnapshot) when getDocs resolves; when the cache has nothing, it awaits the
   server with the existing 6 s guard and cache fallback. Same for readDocLocalFirst. Offline uses cache only.
2. Replace direct reads in: listLinks, listBookmarks / listVideoBookmarks, listPages, getPage, loadBody (use
   getDocFromCache first, then server; keep the encrypted offline body as the second fallback and compare revs),
   playlists, library videos, roadmaps, categories, dashboard queries.
3. A hook useLocalFirstList(key, loader) used by pages: returns { items, fromCache, refreshing }. Pages show a
   small "Offline copy" badge when fromCache and the connectivity state is not online, never when online.
4. cachedRead (notes) must not hide cache failures: when it returns stale in-memory data older than its TTL while
   offline, mark it fromCache.
5. Document in docs/firestore-budget.md: same reads as before; only the order of cache and server changed.
6. Tests: readLocalFirst for 4 cases (cache hit + fresh ok, cache miss + server ok, cache hit + server timeout,
   offline); no "Offline copy" badge when online.
```

**Test:** airplane mode cold start: Saved and Notes show content within about 1 second; online, content appears at once and refreshes without flicker.

---

## STEP P4 — Sync engine: durable pending state and safe wipe

**Fixes:** F7. **Cost:** 0.

```
TASK P4 — the user always knows what is unsynced, even after a reload, and never loses it silently.
Read first: src/lib/firestore/offlineWrite.ts, src/hooks/usePendingWrites.ts, src/components/pwa/SyncStatusChip.tsx,
src/lib/offline/{outbox,wipe,connectivity}.ts, src/lib/firebase.ts, src/components/auth/AuthProvider.tsx
(logout), src/components/settings/OfflineCenterCard.tsx.

1. Durable pending: at app start and after every queued write call waitForPendingWrites(db); while it is pending,
   state = "syncing" even if the in-memory counter is 0. Use onSnapshotsInSync only as a hint. The chip shows
   "Syncing" with the count when known, "Syncing..." when only the boolean is known.
2. Per-item badges: a small <SyncDot> (cloud-off icon) on notes in the tree and on saved links that were created or
   edited while not confirmed. Track ids in a lightweight in-memory set plus a localStorage mirror (ids only, no
   content) and clear them when waitForPendingWrites resolves.
3. Safe wipe: wipeDeviceData and logout must check pending (Firestore boolean + outbox + dirty blobs + note drafts).
   If anything is pending and the device is online, wait up to 10 s for sync; if still pending or offline, open a
   confirm dialog: "N changes have not reached your account. Sign out and lose them / Stay signed in".
4. Web Locks: wrap flushOutbox and flushLocalBlobs in navigator.locks.request("sl-flush", { ifAvailable: true }) so
   only one tab or window flushes; fall back to the current behaviour when Locks is unavailable (older iOS).
5. Share connectivity and sync state across tabs with a BroadcastChannel("sl-state").
6. Failed items: the chip opens a list (outbox "failed" entries and Firestore write errors reported by
   offlineWrite) with Retry and Discard (discard asks first).
7. Tests: pending-state machine (boolean + counter), wipe guard decision table, lock fallback.
```

**Test:** offline, edit a note and add a link, reload, then sign out: warned. Online, the dots disappear and the chip returns to idle; two windows flush once.

---

## STEP P5 — Notes: finish and polish

**Fixes:** F8, F9. Notes are encrypted; everything below keeps that.

```
TASK P5 — notes feel like a native notes app, online or not.
Read first: src/lib/notes/{data,drafts,keyCache,offlineNotes,saveController,tree,pageStorage}.ts, src/components/notes/
{NotesRoute,PageEditor,NotesProvider}.tsx, src/app/notes/**, the notes sidebar/tree components.

1. Wire the dead code: on every successful loadBody / save, call saveOfflineBody and then selectNotesToEvict(entries,
   limit) to trim to AUTO_CACHE_NOTES_LIMIT (30 recent + pinned). Pinned notes ("Keep on this device") get a pin
   toggle in the note menu and in the tree.
2. "Make all notes available offline": background job (idle, cancellable, progress) that loads bodies for the rest;
   enabled from the Offline Center; shows a count "212 of 240 ready". Respect storage cap and quota errors.
3. Offline note states in the tree: "On this device" (cached), "Needs a connection" (not cached), plus the SyncDot
   from P4. Opening a not-cached note offline shows the in-page message (P2b).
4. Conflicts: before applying a server body, run resolveNoteConflict({ localRev, serverRev, hasLocalEdits }).
   "conflict" opens a dialog: Keep mine as a copy / Use theirs / Open both side by side. Never overwrite. The copy
   is a new page titled "<title> (offline copy)".
5. Offline create / rename / move / delete: create with a client id (the Firestore auto-id), body in offlineBodies
   first; dedupeSyncedNoteIds guarantees one note after sync. Delete offline goes to trash (soft) only; permanent
   delete needs a connection.
6. Offline search: searchPages already runs on the client; make listPages local-first (P3) so search works from
   cache, and add "searching offline copies" in the UI when offline.
7. F9: handle ?new=1 on /notes: create a blank note once (guard with a ref and replace the URL after creation so
   a reload does not create another).
8. Editor chunks (Tiptap, lowlight, table, formatPainter) are part of the P2 warm-up; verify the editor opens
   offline for a never-opened note.
9. Images pasted offline: keep as a local blob reference and upload when online (report if images are Drive-only
   today instead of guessing). Drive-stored note bodies (store "drive") are kept via the blob client local copy.
10. Tests: eviction with pins, conflict outcomes, one-note-after-sync, ?new=1 runs once, offline search matches.
```

**Test:** airplane mode: open, edit, create, move, search notes; reload; edits remain; online: nothing duplicated; edit the same note on two devices offline: dialog appears, both versions survive.

---

## STEP P6 — Bookmarks (Saved links and video moments)

**Fixes:** F6, F13.

```
TASK P6 — saved links and video moments are instant and fully usable offline.
Read first: src/app/saved/page.tsx, src/components/saved/{LinksTab,VideoMomentsTab}.tsx, src/lib/firestore/{links,
bookmarks,videoBookmarks}.ts, src/app/capture/page.tsx, src/lib/links/* (validate, normalizeUrl, findDuplicate),
src/app/api/find/** and any title-lookup route (grep "title" in /api).

1. Reads are local-first (P3). All up-to-500 links and all video moments are available offline because Firestore's
   cache keeps the query result; show "Offline copy" when applicable.
2. Add link offline: save immediately with the URL as the title and a `titlePending: true` flag in the same small
   doc; show a "Details will be added when you are online" hint and the SyncDot. When online (and only then),
   fetch the title through the existing lookup route, one link at a time with a small rate limit, and update the
   doc (one write per link, no loops). Never queue AI work.
3. Duplicate detection runs against the full local list (it is cached), also for the share target and the
   extension.
4. Capture (share target): the page works from the cached shell with the shared params; saving uses the same
   offline path; the message says "Saved on this device. It will sync when you are online."
5. Video moments offline: list and edit labels offline; "jump to time" opens the video page, which shows the player
   placeholder when offline (P7) with the timestamp and label still visible.
6. Folders, tags, bulk edit and delete work offline (they are Firestore writes); bulk batches (400) are fine.
7. Optional FD8 (own PR, can be skipped): "Save a readable copy" per link. New route POST /api/links/snapshot:
   authenticated, https only, blocks private/loopback/link-local IPs after DNS resolution (SSRF), 5 s timeout,
   1 MB cap, 3 redirects max, text extraction only, result stored encrypted in the existing blob store, never
   logged. The Saved list shows a "Readable offline" badge; the reader view works offline. Cost: one blob per link.
8. Tests: duplicate detection on the full list, titlePending fill-in runs once per link, capture offline path.
```

**Test:** airplane mode: add, tag, move and delete links; reload; online: titles fill in, no duplicates, nothing lost.

---

## STEP P7 — Module pass (playlists, library, roadmap, goals, dashboard, video)

```
TASK P7 — same pattern, module by module, one commit each.
Read first: each module's page folder, its hooks and its src/lib/firestore file; src/components/pwa/OfflineGuard.tsx,
src/hooks/useConnectivity.ts.

For each of: dashboard, learning/continue, playlists (list and detail), library, favorites, watch-later, roadmap
(view and step edits), goals, priority, notifications, video page, quiz taking, onboarding:
 a. Local-first reads and the "Offline copy" badge (P3).
 b. Wrap every online-only control in OfflineGuard with a specific reason (AI, Drive, YouTube/Facebook lookups,
    sharing, import, backup). Today only study-materials does this.
 c. Video page: placeholder instead of the player when not online (never a broken iframe); progress, bookmarks,
    notes, transcript and summary stay usable; progress writes are normal Firestore writes.
 d. Adding a video/link by URL offline: save with title = hostname and a pending flag; details are filled in online.
 e. Roadmap: view and edit steps offline; generate / clarify / suggest are disabled with a reason.
Report as a table which pages still call an /api route on load (they need an offline branch).
```

---

## STEP P8 — Install and platform polish

```
TASK P8 — install well and behave like an app on every device.
Read first: src/components/pwa/{PwaInstallHint,PwaManager}.tsx, src/hooks/usePwaInstall.ts, src/lib/pwa.ts,
src/components/layout/{AppShell,Header,Sidebar}.tsx, src/app/globals.css, src/app/layout.tsx, manifest.ts.

1. Chromium: install banner after the 3rd visit (exists); add "Install" in the header user menu while installable;
   hide on `appinstalled`.
2. iOS / iPadOS: clear steps (Share, Add to Home Screen), shown at most once per 14 days; explain that installing
   also keeps offline data safer on iPhone (verify current WebKit storage rules).
3. Desktop: optional `display_override: ["window-controls-overlay", "standalone"]` only after testing the header
   (needs title-bar-area CSS); otherwise leave as is.
4. Android: back button never traps after login redirect; external links open in the browser (rel noopener);
   safe-area padding on notched phones; status bar colour for light and dark.
5. Share target: also accept shared text-only payloads; (later, optional) POST share target for files so a PDF
   shared from the phone lands in Study Materials. Not for this release.
6. Shortcuts: New Note works (P5), Saved, Study Materials, Continue Learning.
7. getRedirectResult(auth) on the login page and in AuthProvider for installed-app sign-in errors; test popup vs
   redirect on both hosts, installed Android, iPhone and desktop (verify).
```

---

## STEP P9 — Offline Center v2

```
TASK P9 — one honest place to see and control offline.
Read first: src/components/settings/OfflineCenterCard.tsx, src/lib/offline/{pins,warmRoutes,wipe}.ts,
src/lib/notes/offlineNotes.ts, the worker GET_INFO message (P2).

1. Per-module readiness from measurements (P2/P3): Dashboard, Playlists, Library, Saved, Notes (n of m on device),
   Study Materials (pinned files), Goals, Roadmap, each "Ready / Partly / Not ready" with the reason.
2. Buttons: Get ready now, Make all notes available (P5), Request persistent storage (exists), Clear offline data
   (uses the safe wipe from P4).
3. Show pending/failed counts and a link to the list.
4. "What works offline" table (module by module) written from the real behaviour after P2b-P7.
```

---

## STEP P10 — Tests, e2e, release checklist

```
TASK P10 — keep it working.
Read first: scripts/runTests.mjs, package.json, docs/deploy.md, docs/security.md, docs/firestore-budget.md.

1. Unit tests for every pure helper added in P1-P9.
2. Optional end-to-end (Playwright as a devDependency only, script test:e2e:offline, not part of npm test): build,
   `next start`, sign in with a test account, open sections, wait for the worker, setOffline(true), reload, assert
   each section is interactive, create a note and a link offline, reload, setOffline(false), assert they sync once,
   assert the sign-out guard.
3. docs/deploy.md: production-build test routine, the icon change steps, the canonical install host, the release
   checklist (worker version changes with the build id, icons versioned).
4. docs/security.md: cache table (what is cached, what is never cached), what is on the device and when it is
   wiped, offline search stays client-side, snapshot route SSRF rules (if built).
5. Run npx tsc --noEmit, npm run lint, npm test; report real output.
```

---

## 8. Manual test checklist (every release, every device)

Chrome and Edge desktop (installed), Safari macOS, Chrome Android (installed), iPhone Safari (installed), iPad.

1. The installed icon shows the Study Lamp logo (round, square and themed masks).
2. Clear site data, sign in, "Get ready": all ticks are real. Airplane mode: every sidebar section is interactive.
3. Open a note and a document never opened on this device but marked "on this device": they open.
4. Offline: create, edit, move, search notes; add, tag, delete links; mark a goal; answer a quiz; change a preference.
5. Reload offline: everything is still there; the chip shows the pending count.
6. Online: counts drop to zero, a second device shows each change once, titles of new links fill in.
7. Two devices edit the same note offline: conflict dialog, both versions kept.
8. Sign out while changes are pending: warned. Sign in as another account: no data of the first.
9. Slow connection (not offline): pages fall back to cache within about 4 seconds.
10. New release while the app is open in two windows: both show the update prompt; accepting reloads both; unsynced drafts are flushed first.
11. App shortcuts work (New Note creates exactly one note).

## 9. Cost and limits

- **Firestore (Spark):** no new collections; local-first reads do the same single server read per load; titlePending fill-in is one write per saved link; no per-event writes.
- **Device storage:** app shell and chunks roughly 5-15 MB **(verify)**, PDF engine 4.6 MB, notes about a few KB each, pinned files capped by the Offline Center setting.
- **Server:** `/api/health` exists; the optional link-snapshot route is the only new server work.

## 10. Definition of done (every step)

1. `npx tsc --noEmit` zero errors, `npm test` green, `npm run lint` runs (real output in the report).
2. The step's test passes on a production build, on the platforms listed.
3. No readiness or sync claim in the UI that is not measured.
4. No scope widened, no secret, signed URL or note plaintext cached or logged.

## 11. Assumptions

1. The gold `BookOpenCheck` book on dark green is the logo for the app icon (question in §2).
2. Notes remain end-to-end encrypted; offline search stays on the device.
3. "Readable copies" of links (FD8) are optional; skip P6 item 7 if you do not want a server fetch of third-party pages.
4. Playwright may be added as a dev dependency.
5. At least one Android phone and one iPhone or iPad are available for testing; without an iPhone the iOS items stay unverified.

## 12. Quick summary

- **Icon:** the PNGs are a gold blob because the SVG stroke width was not scaled; a corrected set is in `study-lamp-icon-fix.zip`. Rename files with a version so installs update, and reinstall to see it.
- **Best things already built:** worker versioning, update flow, `readThrough`, outbox, pins, safe wipe, Offline Center.
- **Biggest gaps:** unvisited notes/documents/videos do not open offline (F1); warm-up caches pages but not their JavaScript (F2) and can report "ready" falsely (F3); notes and bookmarks bypass the local-first layer (F6); pending writes disappear from view after a reload and sign-out can delete them (F7); the notes conflict and cache helpers are unused (F8).
- **Plan:** P1 icons today, P2 worker correctness, P3 local-first reads, P4 sync engine, P5 notes, P6 bookmarks, P2b Offline Router, P7 other modules, P8 install polish, P9 Offline Center v2, P10 tests.
