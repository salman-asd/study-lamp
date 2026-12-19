# Study Lamp — Roadmap v14 (PWA verification, offline-first, every device)

Companion to v8–v13.7. It does not replace them. Free-tier rules, narrow Google scopes, preview-confirm-apply and "no `as any` on boundaries" all stay in force.

**How this was made:** read from the uploaded `src.zip` only (`public/sw.js`, `src/app/manifest.ts`, `src/components/pwa/PwaManager.tsx`, `src/hooks/usePwaInstall.ts`, `src/lib/swRouting.ts`, `src/lib/firebase.ts`, `src/lib/firestore/offlineWrite.ts`, `src/lib/notes/{drafts,keyCache}.ts`, `src/lib/blobClient.ts`, `AuthProvider.tsx`, `RequireAuth.tsx`, `next.config.js`, `docs/deploy.md`, `docs/Study-Lamp-Roadmap-v13.3-PWA.md`). **Nothing was run** (no build, no browser, no device, no Lighthouse). Everything marked **(verify)** must be checked in a real browser or on a real device.

---

## 1. Verdict: is the PWA proper today?

| Area | Status | Evidence |
|---|---|---|
| Manifest | **Present, incomplete** | `manifest.ts` has name, `start_url /dashboard`, `standalone`, 3 icons, `share_target` (GET `/capture`), 3 shortcuts. Missing `id`, `lang`, `orientation`, `display_override`, screenshots, shortcut icons. |
| Icons | **Present, one problem** | 192, 512, 180 PNGs exist. `icon-maskable-512.png` is **byte-identical** to `icon-512.png` (`cmp` said identical), so it almost certainly has no maskable safe-zone padding and will be clipped on Android **(verify visually)**. |
| Service worker | **Registered, but offline pages do not work** | See B1 below. Only `/offline` and 3 icons are precached. |
| Installable | **Probably yes** (manifest + SW + HTTPS) | Needs a check in Chrome DevTools → Application → Manifest on the production build. |
| Update flow | **Has a bug** | See B3. |
| Offline data | **Partly good** | Firestore uses `persistentLocalCache` (100 MB, multi-tab). Notes have encrypted offline bodies and an offline key cache. `blobClient` keeps a local IndexedDB copy with a `dirty` flag. These are real foundations. |
| Offline pages | **Broken** | The service worker never serves a previously visited page. |
| Offline files (PDF/Word/Excel) | **None** | Files come from `/api/drive/stream` with signed URLs; nothing stores them. PDFium WASM (4.6 MB) is not precached either. |
| Offline status UI | **Misleading** | Banner and `/offline` page promise "cached notes and saved items are available" and "previously visited pages may be available". |
| Privacy on shared devices | **Gap** | Sign-out clears `blobs` only (`clearLocalBlobs`). Firestore cache, note drafts DB, and any future SW caches stay. |

**Short answer:** installable app shell, yes; "proper PWA with offline support", no. The strongest pieces (Firestore cache, notes, blob store) exist, but the layer that makes pages open offline is broken, and there is no download-for-offline, no sync status, and no cleanup.

---

## 2. Bugs and gaps found (with evidence)

| ID | Sev | Finding | Where |
|---|---|---|---|
| **B1** | High | **The service worker never serves a cached page.** Navigations are put into `SHELL_CACHE`, but the fetch handler only ever reads `caches.match("/offline")`. Visited pages are written and never read back. Every offline navigation shows the "You are offline" page. | `public/sw.js` navigation branch |
| **B2** | High | UI promises more than exists: banner says "cached notes and saved items are available"; `/offline` says previously visited pages "may be available"; General → App says offline mode keeps visited pages. After B1 is fixed these must still be true per page, so they need tests. | `PwaManager.tsx`, `offline/page.tsx`, `settings/general/page.tsx` |
| **B3** | High | **Unexpected reload on first install.** `controllerchange` always calls `window.location.reload()`. On a first install the new worker calls `clients.claim()`, which also fires `controllerchange`, so the page reloads once, even while someone is typing a note. v13.3 decision PW-D4 said never reload while typing. **(verify in browser)** | `PwaManager.tsx` + `sw.js` activate |
| **B4** | Med | Cache version is a hand-edited string (`sl-2`). If someone forgets to bump it, old caches stay; static cache has no size limit. `docs/deploy.md` makes this a manual release step. | `sw.js`, `docs/deploy.md` line 99 |
| **B5** | Med | Routing rules are written twice: `sw.js` and `swRouting.ts`. Tests only cover the copy, so they can drift. | `sw.js`, `src/lib/swRouting.ts` |
| **B6** | Med | Maskable icon identical to the normal icon (see §1). Also check that `apple-touch-icon.png` (RGBA) has no transparent pixels, or iOS fills them black. | `public/icons/` |
| **B7** | Med | Manifest has no `id`. Without it the app identity comes from `start_url`, so changing `start_url` later makes browsers treat it as a different app. No `lang`, `orientation`, screenshots or shortcut icons. | `manifest.ts` |
| **B8** | Med | App Router soft navigation fetches RSC payloads (`RSC: 1` header, `_rsc` query). These are not `mode: "navigate"`, so the worker ignores them. Offline link clicks fall back to a hard navigation, which then hits B1. Dynamic routes (`/study-materials/[id]`, `/video/...`) only work offline if that exact URL was cached. | `sw.js` |
| **B9** | Med | **Thumbnails vanish offline.** `/_next/image` (used by `VideoThumbnail`, playlists, roadmap) and `/api/drive/thumbnail` are not cached. | `sw.js`, `next/image` users |
| **B10** | Med | **PDF reader cannot work offline even for a saved file:** `/wasm/pdfium.wasm?v=…` and the reader chunks are not precached. | `PdfReader.tsx`, `sw.js` |
| **B11** | Med | **Share target loses the shared link offline.** `/capture?url=…` is a navigation; offline it becomes `/offline` and the payload is gone. | `manifest.ts`, `capture/page.tsx`, `sw.js` |
| **B12** | Med | **First paint offline can hang.** All reads are `getDoc` / `getDocs` (no `onSnapshot` anywhere, I counted 0 files). Firestore usually needs a connection timeout before it answers from cache when the app starts offline. Expect a spinner of several seconds **(verify; Firestore SDK behaviour)**. | all `src/lib/firestore/*` |
| **B13** | Med | **New device or cleared cache + offline = "Account setup could not finish".** The profile comes from `getDoc(users/{uid})`; with no cached copy `RequireAuth` shows the error screen. | `AuthProvider.tsx`, `RequireAuth.tsx` |
| **B14** | Med | **Sign-out leaves data on the device:** Firestore persistent cache and the note-drafts DB (`study-lamp-note-drafts`) are not cleared. Matters on shared computers. | `AuthProvider.tsx` ~line 234 |
| **B15** | Low | `navigator.storage.persist()` / `estimate()` are never used (grep found none). On browsers that treat storage as best-effort, offline data can be evicted silently. | whole app |
| **B16** | Low | Writes while offline succeed locally but nothing shows "saved on this device, will sync". `awaitFirestoreWrite` returns `{ queued: true }` and the UI has no pending counter. | `offlineWrite.ts` |
| **B17** | Low | Standalone Google sign-in uses `signInWithRedirect`, but `getRedirectResult` is never called (grep found none). Sign-in itself still completes through `onAuthStateChanged`, but redirect errors are lost. Redirect with a different `authDomain` can fail where third-party storage is blocked **(verify on iPhone and Android)**. | `AuthProvider.tsx` ~line 211 |
| **B18** | Low | The `/sw.js` response header `Content-Security-Policy: default-src 'self'` also limits what the worker itself may fetch. Any future caching of cross-origin images from inside the worker would be blocked until `connect-src` is widened **(verify)**. | `next.config.js` |
| **B19** | Low | `/offline` is precached as HTML, but its JS chunks are not, so on a cold offline start it shows text without hydrating. Acceptable for a static page, but providers in the root layout will still try to boot. | `sw.js` |
| **B20** | Low | Service worker only registers in production, so nothing offline can be tested with `next dev`. Needs a documented production-build test routine. | `PwaManager.tsx` |

Things that are already **good** and must not be broken: multi-tab Firestore cache, encrypted offline note bodies (`offlineBodies`), `keyCache` fallback to the device-protected key, blob client's dirty-flag retry, `awaitFirestoreWrite`'s no-hang behaviour, the `/api/*` never-cache rule, `X-Frame-Options`/CSP report-only setup.

---

## 3. What "offline" can honestly mean for each module

Legend: **Full** = read and write offline, syncs later. **Pin** = works offline only for items the user saved to the device. **View** = read only. **No** = needs a connection; the screen says so and nothing breaks.

| Module / page | Offline target | Notes |
|---|---|---|
| Login | View | Cold start offline restores the saved Firebase session. A brand-new sign-in always needs a connection. |
| Dashboard, My Learning, Continue | **Full** | Firestore cache. Needs the warm-up (O3/O8) so the cache is filled. |
| Playlists, Library, Favorites, Watch later, Saved | **Full** | Metadata and progress offline. Adding a link/video by URL saves offline; the title lookup (`/api/youtube*`) is skipped and filled in later when online. |
| Video page | **Full** except playback | YouTube/Vimeo/Facebook embeds cannot play offline and must not be downloaded (platform terms). Everything else works: progress, bookmarks, notes, saved transcript/summary (blob store). Show "Video needs a connection" in place of the player. |
| Notes | **Full** | Already built on encrypted offline bodies; finish: recent N auto-cached, "Make all available", offline create, conflict handling (O5). |
| Study Materials list | **Full** | Metadata from Firestore. |
| Study Materials viewer (PDF/Word/Excel) | **Pin** | Per-file "Available offline" toggle stores the file on this device; plus auto-keep the last 5 opened (O6). Annotations, last page, summary, quiz, notes work offline for pinned files. |
| Google Docs/Sheets files | **Pin (exported copy)** | The in-app reader shows the exported copy; offline keeps the copy. Live Google preview needs a connection. |
| Quizzes | **Full for taking** | Questions already generated are cached; attempts go to the outbox (`/api/quiz-attempts`). Generating new quizzes = No. |
| Roadmap | **View + edit steps**, generation No | AI clarify / generate / suggest need a connection. |
| Goals, Priority | **Full** | |
| Notifications | **View** | |
| Settings → General | **Full** | `generalPrefs` keeps its local cache; changes go to the outbox. |
| Settings → AI Connections, Google, Backups, Storage, Drive import/sync | **No** | Disabled with "Needs a connection". |
| Shared / share links, Find user | **No** | |
| Admin pages | **View (cache only)** | Low priority; never promise anything. |
| Capture (share target) | **Full (queued)** | Saves the link locally and shows "will be added when you're online". |
| AI actions everywhere (explain, summarise, suggest, quiz generation) | **No** | Buttons disabled with a tooltip, never a silent failure. |

---

## 4. Device and browser reality

| Platform | Install | Offline shell | Background sync | Notes |
|---|---|---|---|---|
| Chrome / Edge desktop (Windows, macOS, Linux, ChromeOS) | `beforeinstallprompt`, address-bar icon | Yes | Yes (Background Sync, Badging) | Best support. Multi-window needs update coordination. |
| Chrome Android / Samsung Internet | Install prompt (WebAPK), share target works | Yes | Yes | Back-button behaviour in standalone must be tested. |
| iPhone / iPad Safari | **Manual**: Share → Add to Home Screen (no install prompt event) | Yes | **No** | Flush the outbox when the app comes to the foreground. Non-installed sites can lose storage after ~7 days of no use, installed ones are exempt **(verify current WebKit rules)**. No share target. Push only for installed apps (16.4+). |
| Safari macOS 14+ | File → Add to Dock | Yes | No | |
| Firefox desktop | No install **(verify)** | Yes | No | Treated as "works offline in a tab". |
| Low storage / data saver | n/a | n/a | n/a | Respect `navigator.connection.saveData` (Chromium only): skip the warm-up. |

Design rules that follow: (1) never rely on Background Sync, always have an `online` + `visibilitychange` + app-start fallback; (2) never rely on `navigator.onLine` alone (it says "online" behind a dead Wi-Fi); (3) no feature depends on `beforeinstallprompt`; (4) iOS gets its own install and "keep data" guidance.

---

## 5. Decisions (FINAL for v14)

- **OD1 Three layers.** (a) App shell and routes: service worker. (b) Data: Firestore persistent cache + a small read-through helper + warm-up. (c) Files: opt-in "Available offline" copies in Cache Storage. Each layer has its own step and its own tests.
- **OD2 Keep the hand-written service worker** (PW-D2 from v13.3), no `next-pwa`, no Workbox dependency. Evaluate `@serwist/turbopack` only if the hand-written one becomes hard to maintain **(verify Next 16 support before considering)**.
- **OD3 Runtime caching + route warm-up instead of a build-time precache list.** After sign-in and when idle, the app prefetches its main routes; the worker caches the chunks and RSC responses it sees. This avoids a post-build step that may not run on Vercel's build output **(verify)**. Dynamic routes (`/study-materials/[id]`, `/video/...`) are available offline only if visited, recently opened, or pinned. This is stated plainly in the UI.
- **OD4 Cache versioning without a manual bump.** Register `/sw.js?v=<NEXT_PUBLIC_BUILD_ID>`; the worker reads `v` from its own URL and names caches `sl-<v>-…`. A new build changes the URL, so the browser updates the worker; activation deletes caches of other versions. Pinned files live in a **separate, unversioned** cache (`sl-pin-v1`) that updates never delete. `NEXT_PUBLIC_BUILD_ID` comes from `VERCEL_GIT_COMMIT_SHA` or a build timestamp in `next.config.js` **(verify it is inlined at build on both hosts)**.
- **OD5 One routing module.** Move the rules into `public/sw-routing.js` (plain script, loaded with `importScripts` and also `require`-able from tests), delete the copy in `sw.js` and `src/lib/swRouting.ts`.
- **OD6 Never cache:** `/api/*` (except the explicit pinned-file store), `/__/auth`, Firebase and Google endpoints, any response with `Set-Cookie`, **opaque** (cross-origin `no-cors`) responses (Chrome pads each to several MB of quota). Images are cached through the same-origin `/_next/image` only.
- **OD7 Offline files are opt-in per file and per device, never automatic except "last 5 opened"**, with a default cap (500 MB, changeable) and a visible usage meter. Wiped on sign-out unless the user turned on "Keep on this device after sign-out" (default off).
- **OD8 Outbox for API writes** (IndexedDB), with an idempotency key per entry. Flush on `online`, `visibilitychange`, app start and the Background Sync event. AI calls are **never** queued.
- **OD9 Honest status.** One status chip: Online / Offline / Syncing N / Sync failed. Every offline claim in the UI is backed by a test.
- **OD10 Shared-device mode.** A switch in Settings that keeps nothing on this device after sign-out (also clears Firestore persistence).
- **OD11 No video downloads.** YouTube/Vimeo/Facebook are never stored offline.
- **OD12 Push notifications stay out of scope** (v13.3 PW6 is still the plan, later).

---

## 6. Steps at a glance

| Step | Title | Type | Risk | Depends on |
|---|---|---|---|---|
| O0 | Verify the current PWA in a browser (baseline) | manual | none | none |
| O1 | Quick fixes: B1, B3, B4/B5, B6, B7, copy | code | medium | O0 |
| O2 | Service worker v3 (strategies, RSC, images, WASM, warm-up) | code | **high** | O1 |
| O3 | Offline-aware data layer + connectivity | code | medium | O1 |
| O4 | Write path: pending counter, outbox, Background Sync | code | medium-high | O3 |
| O5 | Offline Notes, finished | code | medium | O3, O4 |
| O6 | Offline Study Materials (pinned files, readers) | code | **high** | O2, O4 |
| O7 | Module pass: videos, playlists, roadmap, goals, quiz, capture | code | medium | O2–O4 |
| O8 | Offline center in Settings (storage, pins, warm-up, clear) | code | medium | O2, O6 |
| O9 | Privacy: sign-out wipe, shared-device mode | code | medium | O6, O8 |
| O10 | Install experience and platform polish | code | low-medium | O1 |
| O11 | Sign-in in installed apps and offline cold start | code | **medium-high** | O3 |
| O12 | Tests, CI, docs | code | low | all |

**Order:** O0 → O1 → O3 → O2 → O4 → O5 → O6 → O7 → O8 → O9 → O10 → O11 → O12. (O1 first because it fixes real bugs cheaply; O3 before O2 because most pages get their offline behaviour from data, not from the worker.)
**Parallel-safe:** O10 and O11 can start after O1. O5 and O7 touch different pages.

---

## 7. Global Rules block (paste once per session)

```
You are working in the existing Next.js 16 (App Router) project Study Lamp (Firebase Auth + Firestore on the
FREE Spark plan, Tailwind, Radix UI, sonner). Source is under src/. Server code is in src/lib/server/ and uses the
Firebase ADMIN SDK only. API routes authenticate with a Firebase ID token and use withAuthedRoute. One Google OAuth
client. AGENTS.md says to read the Next docs in node_modules/next/dist/docs before touching config: do that first.

FINAL decisions (v8-v14): narrow Google scopes; every write to Google content previewed and confirmed; Firestore
documents under 20 KB and every list has limit(); no per-event writes; PowerPoint out of scope; AI languages EN/BN.

Offline rules:
1. The service worker NEVER caches /api/*, /__/auth, Firebase/Google endpoints, responses with Set-Cookie, or opaque
   (no-cors cross-origin) responses. The only exception is the pinned-file store defined in step O6.
2. Never put tokens, signed URLs or user data in a URL that is cached or logged.
3. Never show "saved", "available offline" or "synced" unless it is true. Every offline claim needs a test.
4. AI calls and Google writes are never queued; show a disabled state with a tooltip instead.
5. Do not use navigator.onLine alone. Use the connectivity hook from O3.
6. No `as any`, no `catch (e: any)` on request, response, storage or Google boundaries (use unknown).
7. Smallest change that satisfies the task; keep old behaviour until the step says to remove it.
8. READ FIRST every file listed. Never invent paths or APIs; search and say so when something is missing.
9. Add unit tests for pure logic. Run npx tsc --noEmit, npm run lint, npm test. Report real output; say what could
   not be run.
10. Anything marked (verify) needs a production build (npm run build && npm start) in a real browser or device.
    Say what you could not check. The service worker only registers in production.
11. UI work: list the widths and platforms checked (360, 768, 1024, 1280, 1536 px; installed and in a tab).
12. End with: files changed (by folder) / manual test steps / read-write cost / anything unsure / real command output.
```

---

## STEP O0 — Verify the current PWA (manual, 45 minutes, no code)

Do this on the **production build**, not `next dev`: `npm run build && npm start`, open in Chrome, then repeat on the deployed host.

1. DevTools → Application → **Manifest**: no errors; installability shows no blocker; icons render; the maskable preview (Application → Manifest → "Show only the minimum safe area for maskable icons") shows the logo inside the circle. Expected finding: B6.
2. Application → **Service Workers**: `sw.js` is activated and running; "Update on reload" off.
3. Application → **Cache storage**: after visiting Dashboard, Notes, a Study Material: `sl-2-static` and `sl-2-shell` exist. Note how many entries are in `-shell`.
4. **Offline test:** Network → Offline. Reload `/dashboard`. Expected today: the "You are offline" page even though the page is in `-shell` (B1). Then click a sidebar link after loading the app online and going offline: expect failure or the offline page.
5. **First-install reload (B3):** Application → Storage → "Clear site data", reload, watch whether the page reloads once by itself after the worker activates.
6. **Offline start:** Offline, close the tab, reopen the site: does the app restore the signed-in user and show cached Firestore data? Time how long the first spinner lasts (B12).
7. **Fresh device offline (B13):** new browser profile, sign in online, then clear only IndexedDB for `firestore/...`, go offline, reload.
8. Phone checks: Android Chrome → install; iPhone Safari → Add to Home Screen; icon corners not black (B6); standalone Google sign-in works (B17); open the installed app in airplane mode.
9. Sign out, then inspect IndexedDB: do `study-lamp-note-drafts` and `firestore/…` still exist? (B14).
10. Write the results next to the B-list above (confirmed / not reproduced). Anything not reproduced is dropped from the steps.

---

## STEP O1 — Quick fixes (bugs B1–B7, honest copy)

**Cost:** 0 Firestore. **Risk:** medium (touches the worker).

```
TASK O1 — fix what is wrong before building more.
Read first: public/sw.js, src/lib/swRouting.ts, src/lib/swRouting.test.ts, src/components/pwa/PwaManager.tsx,
src/app/offline/page.tsx, src/app/manifest.ts, src/app/layout.tsx, next.config.js (/sw.js headers, env),
docs/deploy.md (release checklist), public/icons/*, node_modules/next/dist/docs (manifest and PWA guide).

1. Routing module (OD5): create public/sw-routing.js exporting classifyRequest(url, method, mode, headers) in a
   form usable by importScripts (assign to self.SLRouting) AND by Node (module.exports when defined). sw.js uses it
   through importScripts("/sw-routing.js"). Delete src/lib/swRouting.ts and point swRouting.test.ts at the new file.
   Result values: "static" | "image" | "wasm" | "rsc" | "navigation" | null.
2. Versioning (OD4): next.config.js defines NEXT_PUBLIC_BUILD_ID (VERCEL_GIT_COMMIT_SHA, else a build timestamp)
   inside the existing `env` block. PwaManager registers "/sw.js?v=" + encodeURIComponent(id). sw.js reads the
   id from self.location.search, names caches `sl-${id}-static` and `sl-${id}-shell`, and on activate deletes every
   cache that starts with "sl-" except the current two and the unversioned "sl-pin-v1".
   Remove the manual VERSION step from docs/deploy.md.
3. B1: in the navigation branch, network-first with a 4 second timeout; on failure or timeout answer from
   caches.match(request, { ignoreSearch: false }), then from a cached generic route of the same top-level section
   ONLY for static routes (never for [id] routes), and last "/offline". Only cache responses with status 200 and
   no Set-Cookie. Cap the shell cache at 60 entries (delete oldest first).
4. B3 (PwaManager): remember `hadController = !!navigator.serviceWorker.controller` before registering; on
   controllerchange reload ONLY if hadController is true AND the user pressed "Reload" (set a flag when posting
   SKIP_WAITING). Never reload automatically. Before reloading, if a note editor reports unsaved changes
   (reuse the draft state in notes/drafts.ts), flush it first.
5. B2 copy: banner says "Offline. Pages you opened recently and your saved data are available; AI, Drive and video
   playback need a connection." Only after O2 and O8 does the banner list what is available. /offline page
   gets links to Dashboard, Notes, Study Materials, Goals (they are shown only if the shell cache contains them:
   read caches in a client effect). General -> App text adjusted the same way.
6. B6: regenerate icon-maskable-512.png with the logo inside the central 80 % and a full-bleed pine background
   (#203d30); keep icon-512.png as the "any" icon; check apple-touch-icon.png has no transparent pixels.
   Add the sources next to the existing SVGs.
7. B7 manifest: add id "/", lang "en", orientation "any", display_override ["standalone", "minimal-ui"],
   shortcut icons (reuse icon-192), start_url "/dashboard?source=pwa" (ignore the param in the page),
   and screenshots only if real screenshots exist (do not invent files).
8. Tests: classifyRequest table (static, image, wasm, rsc, navigation, /api, auth, firebase, non-GET, cross-origin);
   cache-name parser; the "reload only if hadController and user asked" decision as a pure function.
```

**Test (browser):** offline reload of a visited page shows that page; a never-visited page shows the offline page; first visit after "Clear site data" does not reload by itself; deploying a new build creates `sl-<new>-…` caches and removes the old ones; pinned cache (later) survives.

---

## STEP O2 — Service worker v3

**Fixes:** B8, B9, B10, B18, B19. **Risk:** high; test on a production build only.

```
TASK O2 — complete the runtime strategies and the warm-up.
Read first: public/sw.js, public/sw-routing.js (from O1), src/components/pwa/PwaManager.tsx,
src/components/layout/Sidebar.tsx (route list), src/components/video/VideoThumbnail.tsx, next.config.js
(images, headers, CSP), src/components/documents/PdfReader.tsx (wasm URL with ?v=), src/app/layout.tsx.

Strategies (table is the spec; write it into docs/security.md too):
 static  /_next/static/*, /icons/*, fonts           cache-first, versioned cache, no cap needed
 wasm    /wasm/*  (?v=…)                            cache-first, own cache "sl-wasm-<v>", kept until version changes
 image   /_next/image?...                           stale-while-revalidate, cache "sl-img", max 300 entries, only status 200
 rsc     GET with header RSC: 1 or ?_rsc=           network-first (3 s timeout) -> cache; key includes the URL and
                                                    the "Next-Router-State-Tree"/"Next-Router-Prefetch" Vary values
                                                    (verify what Next 16 actually sends); cap 80 entries
 nav     navigations                                as in O1
 other   everything else                            untouched
1. Implement the table. Reject opaque responses. Use navigation preload when supported (event.preloadResponse).
2. Warm-up: a message {type:"WARM", urls:[...]} makes the worker fetch each URL itself (same-origin, credentials
   included, with header RSC: 1 where relevant) and cache it. A client helper src/lib/offline/warmRoutes.ts
   builds the list from the sidebar routes plus the user's last 10 opened pages (kept in localStorage), runs only
   when online, idle (requestIdleCallback), once per 24 h, skipped when saveData is on or the device is on a
   metered connection (when the API exists). It also prefetches /wasm/pdfium.wasm?v=… and the PDF, Docx, Xlsx and
   note-editor chunks by dynamic import(), so the first offline PDF does not need a network.
3. B18: widen the /sw.js CSP in next.config.js only as far as the worker needs (same-origin images need nothing;
   do NOT add third-party hosts).
4. Dispatch a BroadcastChannel("sl-sw") message on update so all open tabs/windows show the same "New version"
   prompt and reload together after the user accepts (desktop multi-window case).
5. Tests: strategy selection (pure), cache trimming helper (oldest out, cap respected), warm list builder (dedupes,
   skips /api, max N), opaque response rejected.
```

**Test (production build):** with the network off, you can reload and navigate between Dashboard, Playlists, Library, Notes, Study Materials, Goals, Roadmap; thumbnails stay visible; the PDF reader's engine loads from cache; DevTools shows no `/api` response served by the worker.

---

## STEP O3 — Offline-aware data layer and connectivity

**Fixes:** B12, B13, B16 (status part). **Cost:** warm-up never adds queries; it reuses the page queries (see §9).

```
TASK O3 — make every read fast and honest offline.
Read first: src/lib/firebase.ts, src/lib/firestore/* (list them; note every getDoc/getDocs), src/components/auth/
AuthProvider.tsx, RequireAuth.tsx, src/components/pwa/PwaManager.tsx, src/lib/firestore/offlineWrite.ts,
src/components/video/AllVideosProvider.tsx, src/components/plan/PlanProvider.tsx, docs/firestore-budget.md.

1. src/hooks/useConnectivity.ts + src/lib/offline/connectivity.ts: state "online" | "offline" | "unreachable"
   from navigator.onLine, `online`/`offline` events, and a probe: HEAD /api/health (new, unauthenticated, returns
   204, Cache-Control no-store, ignored by the worker) at most every 30 s while the tab is visible and only after
   a network error or when navigator.onLine is true but a request just failed. Pure state machine, unit-tested.
2. src/lib/firestore/readThrough.ts: readDoc(ref) and readDocs(query):
   - when connectivity is not "online": use getDocFromCache / getDocsFromCache immediately (no waiting for the
     SDK offline timeout) and return { data, fromCache: true };
   - when online: server read with a 6 s guard; on timeout or unavailable, fall back to the cache result;
   - never swallow permission-denied.
   Replace the reads in the pages used by the list in section 3 with it, module by module in O3 and O7
   (start with dashboard, library, playlists, notes list, study materials list, goals).
3. B13: AuthProvider caches the last profile (uid, role, status, displayName, interests, onboarding flag, NOT
   email) in localStorage key "sl.profile.<uid>"; when the profile read fails because the app is offline, use it
   and set profileFromCache = true. RequireAuth shows the app (not the error screen) in that case and the
   "Account setup could not finish" screen only for a true failure while online. Never use the cached profile to
   grant admin access: role-gated pages stay blocked until the server profile loads.
4. Status chip component src/components/pwa/SyncStatusChip.tsx replacing the current banner: Online (hidden),
   Offline, Syncing N, Sync failed (click -> list). Place it in the header; mobile shows an icon only.
5. A small <OfflineGuard> wrapper and useRequiresOnline(reason) hook for buttons that need a connection: it
   disables the control and sets a tooltip ("Needs a connection: AI actions can't run offline").
6. Tests: connectivity state machine; readDocs decision function for all 4 cases (offline, online ok,
   online timeout, permission denied); profile cache never grants admin.
```

**Test:** airplane mode, cold start: the dashboard renders from cache in under about 1 second with an "Offline copy" marker; no spinner longer than about 2 seconds; a fresh device offline shows the proper "needs a first online sign-in" message, not an error about Firestore rules.

---

## STEP O4 — Write path: pending counter, outbox, Background Sync

**Fixes:** B16. **Cost:** 0 extra Firestore writes (queued writes are the same writes, later).

```
TASK O4 — nothing the user did offline is ever lost or hidden.
Read first: src/lib/firestore/offlineWrite.ts, src/lib/blobClient.ts and blobClientBrowser.ts, src/hooks/
useDocumentProgress.ts, src/lib/notes/data.ts, src/lib/generalPrefsClient.ts, the quiz-attempt client code
(grep "quiz-attempts"), src/app/api/quiz-attempts/**, src/app/api/documents/[id]/**, src/app/api/preferences/**.

1. Pending counter: extend awaitFirestoreWrite so every queued write increments a module-level counter and the
   promise's settle decrements it (the Firestore SDK has no "pending count" API). Expose usePendingWrites().
   Failures go to a persisted list (IndexedDB "study-lamp-outbox" store "failed", at most 50) that the
   SyncStatusChip can open ("These changes could not be saved: retry / discard").
2. API outbox (OD8): src/lib/offline/outbox.ts with enqueue({ uid, method, path, body, idempotencyKey }), flush(),
   remove(), list(). IndexedDB, entries encrypted? No: store only non-secret JSON (progress, attempt answers,
   preferences); anything containing note text stays in the existing encrypted stores. Backoff 5/15/60 s,
   max 8 attempts, 4xx (except 408/429) = permanent failure -> "failed" list. Flush on: online event,
   visibilitychange to visible, app start, and the worker's "sync" event (tag "sl-outbox"). A ServiceWorker
   registration.sync.register("sl-outbox") is a bonus where supported; never required.
3. Make these routes idempotent (accept an Idempotency-Key header, ignore a repeated key for 24 h using a tiny
   server-side Map plus the natural document id where one exists): quiz-attempts POST, preferences/general PUT,
   documents progress writes. Do NOT touch AI routes.
4. Use the outbox in: quiz attempts, generalPrefs changes, document progress, link capture. Keep blobClient's
   own dirty-flag retry as it is, but make sure flushAll() runs on the same triggers (check that today something
   calls it on `online`; grep showed no listener for it outside PwaManager).
5. Conflict policy (write it in docs): Firestore fields = last write wins; blobs and notes = revision check (rev);
   on conflict keep both ("Your offline version" saved as a copy, never silently overwritten).
6. Badging API: navigator.setAppBadge(pendingCount) when available (installed Chromium), cleared at zero.
7. Tests: outbox ordering, backoff, permanent vs temporary failure, idempotency-key reuse, counter never goes
   negative, flush triggers fire once (no double sends on concurrent triggers).
```

**Test:** go offline, mark a goal done, answer a quiz, change the view mode, capture a link: chip shows "Syncing 4"; go online: it drops to zero, data appears on a second device, no duplicates (replay the flush twice).

---

## STEP O5 — Offline Notes, finished

**Builds on:** `drafts.ts` (offlineBodies, deviceKeys, offlineSecrets), `keyCache.ts`, `PageEditor.tsx`, `notes/data.ts`.

```
TASK O5 — notes work fully offline, safely.
Read first: src/lib/notes/drafts.ts, keyCache.ts, data.ts, crypto.ts, src/components/notes/PageEditor.tsx,
src/app/notes/**, docs/Study-Lamp-Roadmap-v11.* (the note design and key handling), src/lib/blobClient.ts.

1. Find out (and report) exactly when offlineBodies are written today and which notes get one. Then:
   - cache the encrypted body of the last 30 opened notes automatically, and offer "Make all notes available
     offline" (progress bar, cancel) in the Offline center (O8);
   - show a small "Offline copy" or "Not available offline" marker in the notes list when the connectivity
     state is not online.
2. Create / rename / move / delete offline: local ids, queued through the existing Firestore writes; the note
   body for a new note is stored in offlineBodies first and uploaded when online. Deleting is queued, never
   applied to Drive until the confirmation rules in v9 are satisfied online.
3. Conflicts: if the server rev changed while the device was offline, open a merge notice
   ("This note changed on another device") with "Keep mine as a copy / Use theirs / Open both". Never overwrite.
4. Editor chunks (Tiptap, lowlight, table) are included in the O2 warm-up so the editor opens offline.
5. Offline image paste: store as a local blob reference and upload when online (skip if images are Drive-only
   today: report instead of guessing).
6. Tests: rev conflict decision; "last 30" eviction; new note offline then online produces exactly one note.
```

**Test:** airplane mode: open, edit, create, move a note; reload the app; edits survive; go online: exactly one copy appears on the other device; edit the same note on two devices offline → merge notice, nothing lost.

---

## STEP O6 — Offline Study Materials (pinned files)

**Fixes:** B10. **Risk:** high (storage, quota, signed URLs). **Firestore cost:** 0 (the pin list is local).

```
TASK O6 — read PDFs, Word and Excel files offline.
Read first: src/app/study-materials/**, src/components/documents/{PdfReader,DocxReader,XlsxReader,
DocumentReaderSwitch,DocumentStudyPanel}.tsx, src/lib/driveClient.ts, src/app/api/drive/stream/route.ts and sign/,
src/app/api/documents/[id]/**, src/hooks/useDocumentProgress.ts, src/lib/blobClient.ts, docs/security.md
(signed URL rules), next.config.js (/wasm headers).

1. Store: Cache Storage bucket "sl-pin-v1" (OD4/OD7), key https://<origin>/__pin/<docId>/<fileRev>, value =
   the file Response. Index in IndexedDB "study-lamp-pins" { docId, uid, title, fileType, size, rev, pinnedAt,
   lastOpenedAt, source: "manual" | "recent" }. Local only; nothing in Firestore.
2. Pin flow: "Available offline" toggle in the document toolbar and the list card menu. It requests a fresh signed
   URL through the existing route, downloads with progress and cancel, verifies size > 0 and the content type,
   stores it, and ALSO stores the extracted text blob, annotations blob and last page through blobClient so the
   summary, quiz, notes and "Explain this page" context work offline. Never write the signed URL anywhere.
3. Auto-keep: the last 5 opened files (source "recent") are kept and trimmed oldest first; pinned files are never
   trimmed automatically. Total cap default 500 MB; if full, ask which files to remove.
4. Readers: before requesting a signed URL, DocumentReaderSwitch asks resolveSource(docId): if a pinned copy
   exists and (offline OR the file rev is unchanged) use URL.createObjectURL(blob); revoke on unmount. If the
   online file rev changed, show "A newer version exists. Update offline copy". Docx/Xlsx readers get the same.
5. Google-native Docs/Sheets: pin the exported copy the in-app reader already uses; the "Last changed in Google"
   note keeps working from its stored timestamp. The Google preview viewer (v10 H6) is disabled offline with
   the reason shown.
6. Disable offline what cannot work: Drive thumbnails refresh, Explain page (AI), import, backup.
7. Quota handling: catch QuotaExceededError, delete the oldest "recent" entry, retry once, then show a clear
   message with the usage numbers. Call navigator.storage.persist() the first time something is pinned
   (explain why in a one-line dialog) and show the result.
8. iOS note in the pin dialog when not installed: "Install the app to keep offline files safe on iPhone."
9. Tests: pin index logic (trim order, cap), resolveSource decisions, no signed URL stored, quota error path.
```

**Test (throwaway account):** pin a PDF, a Word file and a sheet; airplane mode; open each; annotate; reload; go online: annotation syncs. Unpin frees space (check Application → Storage). A 200 MB PDF stops cleanly at the cap.

---

## STEP O7 — Module pass

Applies O3's `readDocs`, `<OfflineGuard>` and the outbox to every page in the §3 table. One sub-task per module so they can be reviewed separately.

```
TASK O7 — make each module behave correctly offline (do them one at a time, commit separately).
Read first: the page folder for the module, its hooks under src/hooks, its src/lib/firestore/* file.

For EACH of: dashboard, learning/continue-learning, playlists (list + detail), library, favorites, watch-later,
saved (links), goals, priority, roadmap (view + step editing), notifications, video page, quiz taking,
capture, settings/general, onboarding:
 a. Replace direct getDoc/getDocs with readDoc/readDocs from O3.
 b. Show the "Offline copy" marker when data came from cache; no spinner longer than 2 s.
 c. Wrap each online-only control in <OfflineGuard> with a specific reason (AI, Drive, YouTube lookup, share).
 d. Video page: replace the player with a placeholder when not online; keep progress, bookmarks, notes,
    transcript and summary usable; progress writes use the outbox.
 e. Adding a video/link by URL offline: save the URL immediately with title = hostname and a "Details will be
    filled in when online" flag; fill the title/duration when connectivity returns (no queue of AI calls).
 f. Capture page (B11): the worker caches /capture shell; payload is read from the URL on the client and saved
    through the outbox even when the shell was served from cache; confirmation text says "saved on this device".
 g. Roadmap: view and step edits offline; generate/clarify/suggest disabled with a reason.
 h. Each page gets a short test list in the PR: offline cold start, offline edit, back online sync.
Report which pages still call an /api route on load (they need an offline branch) as a table.
```

---

## STEP O8 — Offline center in Settings

Placed in **Settings → General → Offline** (new card under "App"). **Cost:** 0 writes.

```
TASK O8 — one place to see and control offline behaviour.
Read first: src/app/settings/general/page.tsx (App section), src/hooks/usePwaInstall.ts, src/lib/offline/*
(from O2–O6), src/components/settings/GeneralPrefsProvider.tsx, src/lib/server/generalPrefs.ts.

Card content:
 - Status: Installed / In a browser tab; Service worker: active / not active; connectivity; last warm-up time.
 - Storage: used / available from navigator.storage.estimate(), "Persistent storage: granted / not granted"
   with a "Request persistence" button, pinned files total, note copies count, cache sizes.
 - "Get ready for offline" button: runs the warm-up (O2), caches the last 30 notes, last 5 documents, shows a
   per-module checklist (Dashboard, Playlists, Library, Notes, Study Materials, Goals, Roadmap) with ticks and
   the time each was prepared.
 - Pinned files list with size, "Update copy", "Remove".
 - "Make all notes available offline" (O5).
 - Storage cap slider (100 MB - 2 GB, default 500 MB); stored in generalPrefs.offlineCapMb (add to the whitelist,
   still under 1 KB) and mirrored in localStorage.
 - "Keep offline data after sign-out" switch (default off) and "Shared device mode" (O9).
 - Danger zone: "Clear offline data on this device" (confirm dialog that lists what goes: caches, pinned files,
   drafts, outbox; and warns that unsent changes will be lost, showing the pending count).
Tests: checklist state machine; cap validation; clear-data confirm text includes the pending count.
```

---

## STEP O9 — Privacy: sign-out wipe and shared-device mode

**Fixes:** B14.

```
TASK O9 — no data of a signed-out person stays on the device (unless they chose it).
Read first: src/components/auth/AuthProvider.tsx (sign-out around line 232), src/lib/blobClientBrowser.ts
(clearLocalBlobs), src/lib/notes/drafts.ts, src/lib/firebase.ts, the O4 outbox, O6 pins, public/sw.js.

1. src/lib/offline/wipe.ts: wipeDeviceData({ keepPins }) runs, in this order and each in its own try/catch:
   (a) refuse and ask if the outbox has unsent entries (offer "Sign out and discard" / "Stay signed in");
   (b) clear outbox; (c) clearLocalBlobs; (d) delete the note-drafts DB (study-lamp-note-drafts) including
   deviceKeys and offlineSecrets; (e) delete pins (unless keepPins); (f) post {type:"CLEAR"} to the worker to
   delete sl-*-shell, sl-img, sl-*-static is fine to keep; (g) terminate(db) then clearIndexedDbPersistence(db)
   and schedule a reload (Firestore requires it).
2. Sign-out button and automatic sign-out (token revoked, account disabled) both call it. Default: wipe all but
   keep the static assets. "Keep offline data after sign-out" (O8) skips (d) and (e) but never keeps another
   user's data when a different account signs in: on sign-in compare uid with the stored uid and wipe on mismatch.
3. Shared-device mode: when on, Firestore uses memoryLocalCache for this browser (stored flag read at boot in
   firebase.ts before initializeFirestore), no pins, no outbox persistence (explain: changes made offline are
   lost on close).
4. Check what the cached HTML shell and RSC payloads contain: they must hold no user data (names, emails, titles).
   Report findings with a sample from DevTools; if any page embeds user data on the server, exclude that route
   from the shell cache.
5. Tests: wipe order and error isolation, uid mismatch wipe, unsent-entries guard.
```

---

## STEP O10 — Install experience and platform polish

```
TASK O10 — install and run well on every device.
Read first: src/hooks/usePwaInstall.ts, src/lib/pwa.ts, src/app/settings/general/page.tsx (App section),
src/components/layout/AppShell.tsx and Header.tsx, src/app/globals.css (safe areas), src/app/layout.tsx, manifest.ts.

1. Install UI by platform (detect with userAgent + feature checks, pure function, unit-tested):
   - Chromium: dismissible banner after the 3rd visit using beforeinstallprompt; "Install" button in General.
   - iOS Safari: a bottom hint with the exact steps (Share -> Add to Home Screen), shown once per 14 days.
   - macOS Safari: "File -> Add to Dock".
   - Firefox/others: say "Works offline in the browser. Install is not available here." (verify).
   Handle `appinstalled` to hide prompts. Keep dismissals in localStorage (try/catch).
2. Manifest extras (only if real): launch_handler { client_mode: "navigate-existing" }, screenshots (wide + narrow)
   for the richer Chrome install UI, shortcuts for New note and Study Materials.
3. Standalone behaviour: back button works (no history trap after login redirect), external links open in the
   browser with rel="noopener", the header and bottom sheets respect env(safe-area-inset-*) on notched phones,
   theme-color follows light/dark (already in layout.tsx; verify the iOS status bar style looks right).
4. Desktop: confirm the sidebar + reader layouts at 1024-1536 px in an installed window; keyboard shortcuts still
   work; multi-window works with the BroadcastChannel update prompt from O2.
5. iOS splash images (apple-touch-startup-image) only if the default white flash is unacceptable; otherwise skip.
6. Tests: platform detection table; dismissal timing.
```

---

## STEP O11 — Sign-in in installed apps and offline cold start

**Fixes:** B17. **Risk:** medium-high; needs real devices.

```
TASK O11 — installed apps must sign in and stay signed in.
Read first: src/components/auth/AuthProvider.tsx (loginWithGoogle, onAuthStateChanged), src/app/login/**,
docs/Study-Lamp-Roadmap-v13.3-PWA.md section PW4, docs/deploy.md (two hosts, authDomain), Firebase Auth docs on
redirect best practices (verify current guidance before changing).

1. Call getRedirectResult(auth) once on the login page and in AuthProvider's first effect; surface errors with
   the same message mapping as the popup path (account-exists-with-different-credential etc.).
2. Test matrix (write results in the PR): installed Android, installed iPhone, installed desktop Chrome, each with
   popup vs redirect; both hosts (Vercel and Hostinger). If redirect fails where third-party storage is
   blocked, document the supported fix (authDomain on the app's own domain + proxying /__/auth) and implement
   only the part that is safe.
3. Offline cold start: with a persisted user and no network, AuthProvider must not sign the user out and must not
   call updateDoc/ensureUserHasDefaultCategories in a way that blocks the UI (they are fire-and-forget already;
   confirm). When the ID token has expired and cannot refresh, keep the cached UI usable and mark API actions
   "reconnect to continue"; never sign out because of a network error.
4. When the connection returns, refresh the token, flush the outbox, and only then show "Session expired" if the
   server really rejected it.
5. Tests: error mapping; "network error never signs out" decision.
```

---

## STEP O12 — Tests, CI, docs

```
TASK O12 — keep it working.
Read first: scripts/runTests.mjs, package.json, docs/deploy.md, docs/security.md, docs/firestore-budget.md, README.md.

1. Unit tests exist for every pure helper added above (routing, versioning, trimming, readThrough, outbox,
   pins, connectivity, platform detection, wipe order).
2. End-to-end offline test (optional but recommended): add Playwright as a devDependency only. Script
   "test:e2e:offline" starts `next start` on a fixed port, then: signs in with an emulator-free test account,
   visits routes, waits for the worker, calls context.setOffline(true), reloads and asserts each route renders,
   asserts the SyncStatusChip shows Offline, performs one offline write and one pinned-PDF open, goes online and
   asserts the outbox empties. Not part of `npm test`.
3. docs/deploy.md: remove the manual VERSION step; add the production-build test routine (service worker is
   registered in production only), the "two hosts, install from one canonical URL" note, and the device checklist.
4. docs/security.md: the strategy table from O2, what is never cached, what is stored on the device and when
   it is wiped, the shared-device mode.
5. docs/firestore-budget.md: warm-up reuses existing queries; the extra reads per daily warm-up are N (fill with
   measured numbers); no new collections; generalPrefs gains offlineCapMb.
6. README: a short "What works offline" table copied from section 3 of this file, shown in the app under
   Settings -> General -> Offline as a "What works offline" link.
7. Run npx tsc --noEmit, npm run lint, npm test; report real output.
```

---

## 8. Manual test checklist (after all steps, every device)

Run each on: Chrome desktop (installed), Edge desktop, Safari macOS, Chrome Android (installed), iPhone Safari (installed), iPad Safari. Skip Firefox install items.

1. Install works; the icon looks right (round and square masks); the app opens full-screen; theme colour is correct in light and dark.
2. First visit after clearing site data: no automatic reload.
3. Sign in (popup in a tab, redirect in the installed app). Close and reopen the app: still signed in.
4. "Get ready for offline" finishes; all checklist ticks are green.
5. Airplane mode, cold start the app: dashboard appears quickly with an "Offline copy" marker. Open every sidebar section.
6. Offline: create a note, edit a note, mark a goal done, answer a quiz, capture a link, change a preference. Chip shows the count.
7. Offline: open a pinned PDF, a pinned Word file, a pinned sheet; annotate the PDF.
8. Offline: an AI button and a Drive button are disabled with a reason; the video page shows a placeholder, not a broken player.
9. Back online: counter reaches zero, a second device shows everything once, no duplicates; the same note edited on two devices offline produces the merge notice.
10. Deploy a new build with the app open in two windows: both show the update prompt; accepting reloads both; old caches are gone; pinned files remain.
11. Sign out: Application → Storage shows no Firestore, drafts or pinned data left (unless "Keep offline data" was on). Sign in as another account: no data of the first.
12. Storage: pin until the cap; message is clear; unpin frees space.
13. Share a link into the installed Android app while offline: it is saved and appears after reconnect.
14. Lighthouse: run Performance and Best Practices; the old PWA category was removed in newer Lighthouse versions, so rely on the DevTools Manifest and Service Worker panels for installability **(verify)**.

## 9. Cost and limits

- **Firestore (Spark):** no new collections, no per-event writes. The warm-up only runs the queries the pages already run, once per 24 h, so it adds reads equal to one extra visit per day. Measure with `scripts/firestoreSizes.ts` and record the numbers in `docs/firestore-budget.md` before shipping O3.
- **Device storage:** shell and chunks about 5–15 MB (**verify**), PDFium 4.6 MB, thumbnails capped at 300 entries, pinned files capped at 500 MB by default.
- **Server:** one tiny `/api/health` route (204) and idempotency keys; no new services, no paid tier.

## 10. Definition of done (every step)

1. `npx tsc --noEmit` has zero errors, `npm test` is green, `npm run lint` runs.
2. The step's test passes on a **production build**, with the platforms listed.
3. No offline claim in the UI that is not covered by a test or a written manual check.
4. No scope widened, no secret or signed URL logged or cached.
5. The report lists files changed (by folder), real command output, read/write cost and anything uncertain.

## 11. Assumptions (tell me if any is wrong, the steps change accordingly)

1. Offline copies of Study Material files are **opt-in** and stay on the device only; shared computers use "Shared device mode".
2. Videos from YouTube, Vimeo and Facebook are **never** stored offline.
3. Canonical install host is one of the two (Vercel or Hostinger); the other works in a tab.
4. Playwright may be added as a **dev** dependency for the offline end-to-end test.
5. Web Push stays out of scope for this roadmap.
6. Real test devices are available (at least one Android phone and one iPhone or iPad); without an iPhone, O11 and the iOS items stay unverified.

## 12. Quick summary

- **Installable:** probably yes. **Offline:** not yet. The worker writes visited pages to a cache and never reads them back (B1), the first install can reload the page (B3), the maskable icon is a copy of the normal icon (B6), and thumbnails, the PDF engine and the share-target payload have no offline path.
- **Already good:** Firestore persistent cache, encrypted offline notes, the blob store's retry queue, the offline write helper.
- **Plan:** fix the bugs (O1), harden the worker (O2), make reads offline-aware (O3), add a visible write queue (O4), finish notes (O5), add pinned files for PDF/Word/Excel (O6), go module by module (O7), give users an Offline center (O8), clean up on sign-out (O9), polish install on every platform (O10), make installed sign-in reliable (O11), and lock it in with tests and docs (O12).
