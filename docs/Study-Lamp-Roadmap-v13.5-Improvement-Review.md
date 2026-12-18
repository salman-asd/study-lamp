# Study Lamp — Roadmap v13.5 (Where to improve: performance, UI/UX, features, code health)

Review of the repo at HEAD `9b48ad9` (2026-12-16), by reading code. **No profiler, bundle analyzer, Lighthouse or Firestore usage numbers were available. Nothing was run.** Items marked **(measure)** need a number before and after.

Scoring: **Impact** H/M/L, **Effort** S (< 1 day) / M (1–3 days) / L (> 3 days).

---

## 1. Performance

| # | Finding (evidence) | Impact | Effort | Fix |
|---|---|---|---|---|
| P1 | **Library and Goals re-read the whole library.** `src/app/library/page.tsx` (~53) and `src/app/goals/page.tsx` (~116) call `listAllPersonalVideos`, while `AllVideosProvider` already holds a 2-minute cache that the dashboard uses. `listAllPersonalVideos` reads every video of every playlist (concurrency 8). | H | S | Use `useAllVideos()` on both pages; add a manual "Refresh" in the page header that calls the provider's refresh |
| P2 | **`addPersonalVideo` is a racy read-modify-write** (count query + addDoc + getDoc + updateDoc) and appends to the playlist's `sortOrder` array, which grows toward the 20 KB document rule. | H | M | Transaction; per-playlist cap (e.g. 500); long term move order to a numeric `position` field per video (**plan carefully**: drag-and-drop reorder uses `sortOrder`) |
| P3 | **Whole-library read model.** Every full list is O(videos). Fine for a small group today; grows with use. | M | L | Option A: keep and rely on the shared cache. Option B: maintain a compact per-user `libraryIndex` doc (id, title, playlistId, platform, duration, state) rebuilt server side. **(measure)** reads/day first, using the baseline table in `docs/firestore-budget.md`, which is still marked unmeasured |
| P4 | **Almost no code splitting.** `next/dynamic` appears only in `DocumentReaderSwitch` (PDF/Docx/Xlsx readers). Tiptap, dnd-kit, driver.js tours, `RoadmapDiagram`, the quiz and the Google workspace cards are probably in the main route bundles. | M | M | Run `ANALYZE` build once **(measure)**, then `dynamic()` the heavy ones: Tiptap editor, tour (`driver.js`), diagram, dnd-kit lists on first interaction |
| P5 | **Roadmap page reloads everything after each action** and reads the user doc several times (`load()` in `roadmap/page.tsx`). | M | S | Optimistic local updates; one user-doc read (covered in v13.1 IR8) |
| P6 | **`vercel.json` region `sin1` but `docs/deploy.md` says `bom1`.** Firestore location unknown **(verify)**. Wrong region adds latency to every API route. | M | S | Put API routes in the same region as Firestore; fix the doc |
| P7 | **Two hosts, same Firebase project:** server env values must match; in-memory caches (`developerRoadmap` 1 h, rate limits) are per instance and per host. | L | S | Document it; keep rate limiting in a store that works per host or accept per-instance limits and say so |
| P8 | **Firestore usage is not measured.** | H | S | Dev-only read/write counter wrapper around the data layer, logged per page in development; paste the table into `docs/firestore-budget.md` |
| P9 | Images and thumbnails: external hosts allow-listed in `next.config.js`; Drive thumbnails go through the app (`driveThumbs`). | L | – | Already handled (v10 H2); re-check `sizes` and lazy loading on grids |
| P10 | Fonts (Fraunces display) and icon set (lucide-react 0.400): make sure fonts use `next/font` with `display: swap` and only needed subsets **(verify)**. | L | S | |
| P11 | Server: `/api/ai/roadmap/generate` has `maxDuration = 60`; long AI calls block a serverless slot. | L | M | Stream or poll if timeouts appear in logs **(measure)** |

**Quick measurement kit (S):** `next build` output table (route sizes), `ANALYZE=true` bundle report, Lighthouse mobile on `/dashboard`, `/library`, `/video/[id]`, and the Firebase console usage graph for one week.

## 2. UI / UX

| # | Finding | Impact | Effort | Fix |
|---|---|---|---|---|
| U1 | **Bookmarks do not seek** and have no global page (see v13.2). | H | M | v13.2 |
| U2 | **No global search / command palette.** No `cmdk` in the project. The keyboard registry (`src/lib/shortcuts.ts`) already has `g` sequences and a help dialog, so a palette can reuse it. | H | M | `Ctrl/Cmd+K`: go to page, search videos (from `useAllVideos`), playlists, goals, roadmap steps; run quick actions (Add video, New goal) |
| U3 | **Interests are managed in three places** (see v13.1 F7). | M | M | v13.1 IR5 |
| U4 | **Destructive actions use confirm dialogs** (`useConfirm`). Dialogs are slow for frequent actions. | M | S | "Undo" toast for removing a bookmark, a list item or a goal; keep confirms only for irreversible bulk actions |
| U5 | **Mobile navigation:** the sidebar is the only nav found in `src/components/layout` (no bottom bar). | M | M | Bottom tab bar on phones (Home, Library, Learn, Goals, More); keep sidebar on ≥ lg. Fits the PWA (v13.3) |
| U6 | **Skeletons and empty states are uneven** (verify page by page). | M | S | One shared `EmptyState` and `ListSkeleton`, used by every list page |
| U7 | **Accessibility audit not done.** Status circles, icon-only buttons, drag handles, diagram nodes need names and keyboard paths. | M | M | axe DevTools pass on 8 key pages; fix; add the checks to the per-step manual checklist |
| U8 | **Notifications and toasts** (sonner) vs in-app notification feed: keep one rule: toast = result of my click; feed = things that happened while away. | L | S | Document in `docs/` |
| U9 | **Dashboard:** "Continue" first, then today's goals, then roadmap focus; hide empty sections. | M | S | Reorder after v13.1 IR7 |
| U10 | **Theme and density:** add a "Compact" density option in General settings for long lists (library, goals). | L | S | |
| U11 | **Onboarding** only offers interests; no "add your first video" step. | M | S | Last onboarding step: paste a YouTube link or playlist (uses the same add flow) |

## 3. Code health and safety

| # | Finding | Fix |
|---|---|---|
| C1 | **95 `catch (x: any)`** across `src` (counted with grep). Breaks the project's own "no `any` on boundaries" rule. | Shared `getErrorMessage(error: unknown)` helper; replace file by file when touched; lint rule `@typescript-eslint/no-explicit-any` as warning first |
| C2 | **Pages import `firebase/firestore` directly** (8 files: `AuthProvider`, `TourProvider`, `InterestsBanner`, `admin/page`, `settings/interests/page`, `roadmap/page`, `playlists/[playlistId]/page`, `onboarding/page`). | Move into `src/lib/firestore/*`, so rules and caching stay in one layer and pages stay testable |
| C3 | `AGENTS.md` says Next 16 differs from older versions: read `node_modules/next/dist/docs/` before touching routes or config. | Keep as step 0 in every plan that changes routes (PWA, extension) |
| C4 | CSP is **report-only** by default. | After one week of clean reports, set `CSP_MODE=enforce` on staging first **(measure reports)** |
| C5 | Rate-limit scopes exist for `withAuthedRoute`; a new extension token path needs its own preset (v13.4). | Add `ext` preset |
| C6 | Secrets in zip files (v10 H0) remain the biggest process risk. | `.gitignore` for `*.zip`, `.env*.old`; share repos, not zips |
| C7 | Tests exist for pure helpers; **no browser tests**. | Add Playwright smoke tests for sign-in-less public pages only, or mock auth; start with 5 flows (open dashboard, add video, bookmark, goal, roadmap status) |

## 4. Features (short list; the long list is v13.6)

- Real roadmap progress and step ⇄ goal link (v13.1)
- Saved page and bookmark-now (v13.2)
- Installable app (v13.3), capture from anywhere (v13.4)
- Command palette (U2)
- Weekly review page using `learningDays` data that already exists

## 5. Suggested order (value per effort)

1. **Week 1:** P1, P6, P8, v13.1 IR0, BK1 (seek on click). Small, visible, low risk.
2. **Weeks 2–3:** v13.1 IR1–IR3 + IR7 (real progress), v13.2 BK2–BK4 (Saved).
3. **Weeks 3–4:** v13.3 PW0–PW3 (installable), U2 (palette), U4.
4. **Month 2:** v13.4 EX0–EX4 (extension MVP), P2, P4 after measuring, U5.
5. **Ongoing:** C1, C2 whenever a file is touched; U7 before each release.

## 6. What to measure before and after

| Metric | How | Target (suggestion) |
|---|---|---|
| Firestore reads per session | dev counter (P8) | dashboard ≤ 150 reads cold, Library ≤ 0 extra after dashboard (cache hit) |
| JS per route | `next build` table | main routes < 200 kB first load **(set after the first measurement)** |
| LCP on `/dashboard` (mobile, 4G) | Lighthouse | < 2.5 s |
| Console errors per session | Sentry-like logs or manual | 0 |
