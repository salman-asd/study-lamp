# Study Lamp Roadmap v13.7 — Verification and Fixup Report

Verification date: 2026-12-19

## Baseline

| Check | Result |
|---|---|
| `npm ci --no-audit --no-fund` | Pass after restoration; Node 22 emitted Firebase engine warnings because Firebase packages require Node 24.12+ |
| `npm run typecheck` | Pass |
| `npm test` | Pass: 1652 tests, 0 failures |
| `npm run build` | Pass after the build-time Firebase configuration fix; 65 routes prerendered or generated |
| `npm run lint` | Fail: repository-wide React hook and ref rules violations, concentrated in existing pages and components |
| Touched-file lint | Pass for v13.7 implementation files |

## Findings

| ID | Severity | Area | Evidence | Fix |
|---|---|---|---|---|
| V7-01 | Blocker | Build | Missing Firebase public env values caused `auth/invalid-api-key` during prerender, including `/capture`. | Added build-safe placeholders in `src/lib/firebase.ts`; real deployment env values replace them. |
| V7-02 | High | Roadmap progress | Status actions and progress documents were keyed by mutable `order` even where stable step ids existed. | `createInitialRoadmapProgress`, reconciliation, status application, plan actions and Firestore writes now prefer `step.id` and fall back to `order` for legacy data. |
| V7-03 | High | Derived progress | `getRoadmapProgressSummary` trusted denormalized `currentStepIndex` and `completedSteps`. | It now recomputes current index and completed count from progress entries keyed by stable step id. |
| V7-04 | Medium | Firestore rules | Link `roadmapId`/`stepId` accepted 200 characters while goal links accepted 40. | Aligned link fields to 40 characters. |
| V7-05 | Medium | Firestore rules | Goal `checklist` had no 20-item/200-character rule, and roadmap progress `nodes` had no 200-key/status validation. | Added checklist and node-map validation. |
| V7-06 | Medium | PWA capture | `/capture` depended on Firebase config during static prerender and is only meaningful for signed-in users. | Build-safe Firebase config added; `/capture` still uses `RequireAuth`, safely redirects signed-out visitors to `/login`, and validates links through BK4. |
| V7-07 | Medium | PWA worker | Cache version and cache-scope behavior need explicit release discipline. | `/sw.js` remains static-only for cache-first assets and network-first for navigation; deploy procedure and cache-bump step are documented. |
| V7-08 | Low | Onboarding input | Onboarding offer parser used `any` casts at the JSON boundary. | Replaced with `unknown` record checks and enum narrowing. |
| V7-09 | Medium | Lint | Repository-wide lint has existing React hook and ref violations outside v13.7 touched files. | Touched v13.7 files pass lint; broad cleanup is separate from data/build correctness. |
| V7-10 | Medium | Read leftovers | Roadmap, Goals, Interests, Onboarding and Dashboard showed no direct `getDoc`/`listGoals`/`listLearningRoadmaps`/`listAllPersonalVideos` bypass in the audited areas. | Shared PlanProvider and AllVideosProvider path remains in use. |

## Confirmed areas

- Stable step ids are now preferred across progress creation, reconciliation and status writes.
- Legacy roadmaps using only `order` continue to work.
- The 13 plan-sync events and 7 plan-health cases have passing pure tests.
- `b` remains a player bookmark action and `g b` remains a navigation sequence; typing and open overlays block the global handler.
- Link normalization, import, migration, link-to-step cleanup and PWA routing have focused tests.
- Firestore rules include size caps for roadmaps, phases, progress docs, links and goals.
- The PWA worker excludes `/api/`, auth handler paths, Firebase traffic and cross-origin hosts.

## Remaining manual checks

1. Use Node 24.12+ for Firebase package compatibility and repeat `npm ci`.
2. Set real Firebase public env values and test `/capture` signed out and signed in.
3. Test Google sign-in popup in a normal browser and redirect in Android and iOS standalone/PWA mode.
4. Install from Chrome/Android and iPhone; verify icon, standalone theme and safe-area insets.
5. Use DevTools Application → Manifest and Service Workers to verify `/sw.js`, update toast and offline fallback.
6. Test a new deployment: bump `VERSION` in `public/sw.js`, verify no stale shell or stale static assets remain.
7. Run Firestore emulator rules tests if Java and Firebase tools are available.
8. Check the real read table in Firebase Usage: Roadmap, Goals, Dashboard, Saved and Library.
9. Verify 360, 768, 1024, 1280 and 1536 px layouts, with sidebar open/closed and light/dark themes.

## Prioritized follow-up

1. Keep Node 24.12+ in deployment and CI.
2. Fix repository-wide lint violations when a dedicated lint-cleanup pass is scheduled.
3. Run real PWA and auth-device tests.
4. Add emulator coverage for the new checklist and node-map rules.
5. Measure live Firestore reads and replace `_measure_` placeholders in `docs/firestore-budget.md`.
