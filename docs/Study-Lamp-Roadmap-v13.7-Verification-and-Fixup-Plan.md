# Study Lamp — Roadmap v13.7 (Verify v13 to v13.3, then fix up and improve)

This is the plan for the review, not the review itself. Nothing in the repo has been checked yet beyond a quick file survey, and nothing was run. The findings below marked **suspect** come from that survey and are hypotheses to confirm, not results.

Repo: `salman-asd/study-lamp`, branch `dev`, HEAD `5145fd9` ("13.3", 2026-12-19). The clone is shallow, so only the final state is visible and the 13, 13.1 and 13.2 commits can't be told apart.

---

## 1. Scope

| In scope | Not in scope |
|---|---|
| v13 (index and quick fixes), v13.1 (Interests, Roadmap, Goals, plan sync), v13.2 (video and link bookmarks, Saved page, import, migration script), v13.3 (PWA, share target) | v13.4 browser extension: `extension/` and `public/downloads` do not exist on `dev` yet. Only its prerequisites are checked (see V6) |

## 2. Survey: what is already on `dev`

| Plan item | Seen on `dev` |
|---|---|
| Plan store and sync | `PlanProvider` (mounted in `layout.tsx`), `planState.ts`, `planSync.ts` (+ test), `planHealth.ts`, `planActions.ts` (+ test), `PlanSuggestions`, `PlanHealth` |
| Roadmap v2 | `roadmapModel.ts` (896 lines), `roadmapMapLayout.ts`, `roadmapCoverage.ts`, `roadmapNodes.ts`, Path, Map, Timeline, Reference views, `StepDrawer`, `StepResources`; `phaseId`, `estHours`, `phases` in `types/index.ts` |
| Bookmarks | `bookmarkTime`, `bookmarkSeek`, `bookmarksHtml`, `bookmarkImport` (all with tests), `links.ts`, `linkStepRef.ts`, `firestore/links.ts`, `firestore/videoBookmarks.ts`, `/saved` page with `LinksTab`, `VideoMomentsTab`, `AddLinkDialog`, `ImportBookmarksDialog`, `scripts/migrate-bookmarks.ts`, rules for `videoBookmarks` and `links`, sidebar item, shortcuts `b` and `g b` |
| PWA | `manifest.ts` (share target `/capture`, shortcuts), icons incl. maskable and apple, `public/sw.js` (58 lines, `VERSION = "sl-1"`), `/offline`, `/capture`, `PwaManager`, `usePwaInstall`, `swRouting.ts`, headers for `/sw.js`, `manifest-src 'self'` |
| Size | 845 tracked files, 193 test files. Tests run with `npm test` (`scripts/runTests.mjs`). Scripts: `typecheck`, `lint`, `build` |

## 3. Suspects to confirm (from the survey)

| # | Suspect | Why it matters | Where |
|---|---|---|---|
| S1 | Step status is keyed by `RoadmapStep.order` (`stepId: // matches RoadmapStep.order`). The plan asked for stable step ids. | Reordering or regenerating can attach a status or a goal link to the wrong step | `types/index.ts` ~259, `roadmapModel.ts`, `planActions.ts`, goal `roadmapStepId` |
| S2 | Status lives in a **separate** `roadmapProgress` doc with denormalized `currentStepIndex` and `completedSteps` (the plan kept it inside the step). | Two sources of truth can drift; one extra doc read per roadmap; derived numbers can go stale | `firestore/roadmaps.ts`, `planState.ts`, `dashboard/page.tsx`, `recommendations.ts` |
| S3 | `roadmap/page.tsx` grew from about 500 to 1126 lines; `planSync` 554, `planActions` 589, `roadmapModel` 896. | Hard to maintain; likely mixed concerns | those files |
| S4 | `b` (bookmark) and the `g` then `b` sequence (Go to Saved) share a key. | Pressing `g` then `b` must open Saved and must not also bookmark a moment | `shortcuts.ts` 41 and 66, `ShortcutsProvider.tsx` |
| S5 | Rules differ: `roadmapId` max 200 on links, 40 on goals. | Inconsistent limits; a long id could be accepted in one place and rejected in the other | `firestore.rules` 343 to 375 |
| S6 | `docs/firestore-budget.md` and `docs/keyboard-shortcuts.md` do not mention the new collections or `b` / `g b`. | The plans asked for both | `docs/` |
| S7 | `sw.js` version is `sl-1` and cache rules were not yet read. | A stale shell after a release, or an API call served from cache | `public/sw.js`, `swRouting.ts` |
| S8 | 39 files still contain `catch (x: any)`; the new paths I grepped (plan, saved, pwa, firestore links and bookmarks) had none. | Confirm for all new or touched files | whole `src` |
| S9 | Sign-in in the installed app (PW4) and the `/capture` page behaviour for a signed-out visitor are unknown. | Share target and standalone sign-in are the riskiest PWA parts | `AuthProvider.tsx`, `capture/page.tsx` |
| S10 | `recommendations.ts` and `dashboardUtils.ts` may still use the old "completed videos = steps done" proxy. | Dashboard and Roadmap could show different progress | those files |

## 4. Method

| Phase | What | Output |
|---|---|---|
| **V0** Baseline | `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` in the cloud workspace; record real output, time and route-size table | Pass / fail list, build size table |
| **V1** Contract review | Read each area against its plan (section 5), with file and line for every finding | Findings table |
| **V2** Rules review | Read `firestore.rules` for `links`, `videoBookmarks`, `learningRoadmaps`, `roadmapProgress`, `goals`, `users` (interests, generalPrefs); check every write path in code is allowed by the rules and every rule is used. Try the Firebase emulator only if Java and `firebase-tools` install here; otherwise review by reading | Rules findings |
| **V3** Targeted checks | Throwaway scripts or tests (not committed unless you ask) for logic that is easy to get wrong: URL normalization and duplicates, `parseBookmarksHtml` on a real export shape, step id stability across reorder and regenerate, plan sync events, map layout overlaps with 60 steps, coverage matcher false positives, `swRouting` for every URL class | Pass / fail list with inputs |
| **V4** Performance and reads | Count reads per page from the code: Roadmap, Goals, Dashboard, Saved, Library; look for leftover direct `getDoc`, `listGoals`, `listAllPersonalVideos` calls that bypass `PlanProvider` and `AllVideosProvider`; bundle sizes from the build output | Read table, bundle table |
| **V5** UX read-through | From the code only: empty and loading states, mobile layout classes at 360, 768, 1024, 1280, 1536, focus order, `aria-label` on icon buttons, drawer on phones | UX findings (marked "needs a real browser") |
| **V6** Next-step readiness | EX0 prerequisites for the extension: server-side private-address protection, a server transaction insert for videos, per-playlist cap | Go / no-go for v13.4 |
| **V7** Report and fixes | One report file with severity, evidence, fix. Then the fixes, in the order below | Report `.md`; then patch files |

## 5. Checklists per area

### 5.1 v13 and v13.1: Interests, Roadmap, Goals

1. **IR0** Saving Settings → Interests keeps each level (test exists?).
2. **Step identity (S1):** is there a stable `id` per step? What happens to statuses and goal links on reorder, regenerate, delete?
3. **Single source of truth (S2):** is status stored once? Is `currentStepIndex` ever read instead of recomputed?
4. **Plan sync:** one test per event in `planSync.test.ts` for the 13 events. Level change keeps the other level's progress. Interest removal archives, never deletes. Nothing is applied without a click, except the three safe automatic cases.
5. **PlanProvider:** loads once, refreshes after own writes and after 2 minutes on focus, rolls back on failure, `apply()` uses a batch for multi-document changes.
6. **Leftovers:** grep roadmap, goals, interests, onboarding, dashboard for direct Firestore calls.
7. **Views:** Path, Map, Timeline, Reference show the same statuses; legacy flat roadmap still renders; Map keyboard and screen-reader path ("Outline" toggle); Timeline drag updates `week` and offers to move the goal date.
8. **Generation v2:** validator rejects bad model output; regenerate keeps statuses and lists removed steps; roadmap.sh text is not stored.
9. **Goals:** checklist limits, "this week" filter, completion hint, shared video cache.
10. **Rules:** `steps.size() <= 60`, `phases.size() <= 6`, goal optional fields, `roadmapProgress` node map capped at 200.

### 5.2 v13.2: Bookmarks

1. Video and link bookmarks are separate in code, rules and UI. Counts are capped at 500 and the 501st is refused.
2. `seekTo` and `getCurrentTime` exist in the YouTube and native controllers; providers that cannot seek show "Open at this time".
3. **S4:** `b` and `g` then `b` do not collide, and `b` never fires while typing.
4. `normalizeUrl` strips tracking parameters and fragments, keeps real query parameters; `javascript:`, `data:`, `file:` are rejected in the dialog, import, data layer and rules.
5. Import: parsed in the browser, cap 500, duplicates counted, chunks of 400, nested folders, bookmarklets skipped.
6. Rules: `url` immutable, update limited to the allowed keys, `videoBookmarks` update limited to `label`.
7. Migration script: dry-run by default, never deletes without `--delete-old`, logs counts only.
8. Link ⇄ step: `StepResources` shows links with the step's id, and sync clears dangling `stepId` without deleting links.

### 5.3 v13.3: PWA

1. `manifest.ts` fields, icon sizes and the 192/512/maskable files; `viewport` and `themeColor` in `layout.tsx`; apple touch icon.
2. `sw.js` rules: never touches `/api/`, auth handler, Firebase, Google hosts, Drive streams or thumbnails; cache-first only for static assets; navigation network-first with `/offline` fallback; cache version bump process; `SKIP_WAITING` only on request.
3. `PwaManager`: registers only in production, `updateViaCache: "none"`, update toast does not reload while a note is being edited.
4. `/capture` for signed-in and signed-out users, with no open redirect and no unescaped URL, and links saved through the same validation as BK4.
5. Headers on `/sw.js`; CSP `worker-src`, `manifest-src`; no change that breaks the Google sign-in popup (COOP rule in `next.config.js`).
6. **S9:** sign-in inside the installed app on Android and iPhone; document the result.
7. Install UI in General settings; the offline indicator disables AI and upload buttons.

## 6. Severity and output

| Level | Meaning | Rule |
|---|---|---|
| **Blocker** | Data loss, wrong data shown as right, security hole, build or test failure | Fix first |
| **High** | Feature does not work as planned, or silent drift between Interests, Roadmap and Goals | Fix in this round |
| **Medium** | Costs reads, hurts mobile, missing tests or docs | Fix in this round if small |
| **Low / Nit** | Naming, style, refactor candidates | Listed, scheduled later |

Report format: a findings table (`ID · severity · area · file:line · evidence · fix · effort`), then a prioritized fix list, then a manual test checklist for what can't be done here.

## 7. Fix and improve order (after the report)

1. Blockers from V0 to V3 (build, tests, data correctness, rules).
2. Step identity and the single source of truth (S1, S2), with a migration for existing roadmaps and progress docs if the data shape changes.
3. Leftover direct reads and any page that bypasses the shared stores (V4).
4. Shortcut collisions, `sw.js` hardening and version process, `/capture` safety.
5. Docs (S6), rule alignment (S5), `catch any` in new or touched files (S8).
6. Improvements: split the oversized files (S3) only where tests already cover the behavior; mobile polish from V5.

## 8. What can and cannot be verified here

| Can | Cannot |
|---|---|
| Typecheck, lint, unit tests, build, bundle sizes, reading and reasoning about code and rules, targeted scripts for pure logic | Sign in to the app, see the real UI, test on a phone or in an installed PWA, run against a real Firebase project, measure real read counts, test Google features |

Anything in the second column goes into a manual checklist for you, with exact steps.

## 9. Effort and deliverables

About 1 working session for V0 to V6 and the report; fixes take another session, sized by the report. Deliverables: (1) the verification report `.md`, (2) fixes as changed files in the repo's folder structure (zip), (3) the manual checklist.

## 10. Decisions needed from you

1. **Go ahead with V0 to V7 now?** (Default: yes, report first, then fixes.)
2. **Apply fixes myself or report only?** (Default: report first; apply the blockers and highs after you read it.)
3. **Is the existing data in production?** If students already have roadmaps, goals and progress docs, a data-shape fix (S1, S2) needs a migration script instead of a plain code change.
