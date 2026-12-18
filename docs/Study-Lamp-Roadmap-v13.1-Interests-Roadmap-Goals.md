# Study Lamp — Roadmap v13.1 (Interests, Roadmap and Goals that work as one system)

Companion to v8–v12. Everything below was read from the GitHub repo `salmanshafiq00/Study-Lamp` (shallow clone, HEAD `9b48ad9`, 2026-12-16). **Nothing was run** (no `tsc`, no tests, no browser, no live Firebase). Every **(verify)** item needs a real check.

> **Update 2026-12-18 (owner feedback):** the Roadmap section needs a proper plan with a well-organized **tree and diagram** (roadmap.sh is only an example), and **Interests, Roadmap and Goals must stay in sync**. Sections 9 to 11 below add that design (phases, three views, a coverage check against roadmap.sh, one shared plan store and a sync model). Where they differ from steps IR2 and IR4, sections 9 to 11 win. Steps IR9 to IR14 are new; the updated order is in §11.

---

## 1. What exists today (read from code)

| Area | What is there | File |
|---|---|---|
| Interests | Topic chips, default subtopics from a static taxonomy, custom subtopic with AI spelling check, custom topic | `src/app/settings/interests/page.tsx` |
| Roadmap | One card per interest, level buttons (basic / intermediate / advanced), collapsible panel with Plan or Diagram, AI generate / regenerate, onboarding offer, "Set a goal for this step", YouTube playlist suggestions per step | `src/app/roadmap/page.tsx`, `src/app/roadmap/components/*` |
| roadmap.sh | **Already integrated**: ~80 topics mapped, `https://roadmap.sh/<slug>.json` fetched server side (1 h memory cache + 24 h revalidate), used to ground the AI prompt and to draw a pan/zoom diagram | `src/lib/roadmapReference.ts`, `src/lib/server/developerRoadmap.ts`, `RoadmapDiagram.tsx` |
| Goals | Stat tiles, tabs (all / active / completed / overdue), sort, dialog with linked playlists and videos, Calendar and Tasks sync, daily-pace hint | `src/app/goals/page.tsx`, `src/lib/goalUtils.ts`, `goalPace.ts` |

## 2. Findings

| # | Finding | Evidence | Impact |
|---|---|---|---|
| F1 | **Bug: saving Settings → Interests resets every interest's roadmap level to `null`** (Roadmap page then shows "basic"). | `saveInterests()` builds interests with `level: null` for all selected ids instead of keeping the existing entry | Users lose their level choice silently |
| F2 | A roadmap step has **no status**. `RoadmapStep = {title, description, details?, order, week?}`. | `src/types/index.ts` | Cannot say "I finished step 3" |
| F3 | "Progress" is a proxy: *one completed video in the category = one step done*. | `currentRoadmapStepIndex = min(completedVideos, steps.length-1)` in `roadmapGoalUtils.ts`; `resolveCurrentStep` in `recommendations.ts`; `buildRoadmapFocusRows` in `dashboardUtils.ts` | Dashboard percentage is not real |
| F4 | A goal made from a step stores **no reference** to the roadmap or step. | `createGoalFromStep` → `addGoal({title, notes, targetDate, linkedPlaylists})` | Finishing the goal does not move the roadmap |
| F5 | The diagram is read-only: nodes only open roadmap.sh in a new tab. No per-node state. | `RoadmapDiagram.tsx` | Biggest gap compared with roadmap.sh itself |
| F6 | The user cannot see **which roadmap.sh topic** matched their interest, or pick another. | slug resolved silently in `/api/ai/roadmap/generate` | Wrong match = wrong plan, no way to fix |
| F7 | Interests are edited in three places: Settings → Interests, Roadmap page (add, focus, level), Onboarding. | three pages | Confusing, caused F1 |
| F8 | Goals have no checklist / milestones, and completion is manual only (no hint at 100 %). | `Goal` type, `goals/page.tsx` | |
| F9 | Goals page calls `listAllPersonalVideos` itself instead of the shared `AllVideosProvider` cache. | `goals/page.tsx` ~line 116 | Duplicate full-library read |
| F10 | Roadmap page reloads everything after each action and reads the user document several times. | `load()` in `roadmap/page.tsx` | Slow, extra reads |
| F11 | `catch (error: any)` is used heavily on these pages. | roadmap, interests, goals | Breaks the "no `any` on boundaries" rule |

## 3. Learning from roadmap.sh and developer-roadmap

What was confirmed from the public pages:

- roadmap.sh groups roadmaps as role-based (31), skill-based (62) and best-practices (5), plus guides, projects and an AI tutor.
- The `developer-roadmap` repository keeps one folder per roadmap, with topic text in `roadmaps/<slug>/content/<topic-slug>@<node-id>.md`. The **node id** ties a text file to a graph node.

What was **not** confirmed (mark **(verify)**): the exact progress states roadmap.sh offers (I recall Pending / Learning / Done / Skipped), and the repository **license** (the page fetched did not show it).

Rules that follow:

1. **Never copy topic text into Firestore or the repo** before reading the license. Keep today's approach: fetch the public JSON at runtime, link to the topic on roadmap.sh, credit roadmap.sh (the diagram already does).
2. Use the **node id** only as a key for the user's own progress (`nodeId → status`). An id is a reference, not content.
3. Copy the *idea*, not the content: per-topic status, click for detail, colour by status, "% done" per roadmap.

## 4. Decisions

- **IR-D1** Four statuses per step and per node: `todo`, `learning`, `done`, `skipped`.
- **IR-D2** Plan steps keep status **inside the step** (`RoadmapStep.status`, `id`, `doneAt`). Reason: one roadmap doc (limit 50 per user), a few KB, no new rules needed (rules only require `steps is list`).
- **IR-D3** roadmap.sh **diagram nodes** keep status in **one** document `users/{uid}/roadmapProgress/{roadmapId}` = `{ nodes: { [nodeId]: status }, updatedAt }`. Cap 200 nodes. One write per change, debounced 800 ms.
- **IR-D4** Goal gets optional `roadmapId` and `roadmapStepId`. Two-way: finishing the goal offers "Mark step done", marking the step done offers "Complete linked goal".
- **IR-D5** Old roadmaps without statuses keep the old video-count proxy until the user marks anything; then real status wins.
- **IR-D6** Interests are managed on **one** page (Settings → Interests). Roadmap page keeps only "add interest" shortcut that opens the same dialog.
- **IR-D7** No new Google scope, no new collection except `roadmapProgress`.

## 5. Steps

| Step | Title | Risk | Depends on |
|---|---|---|---|
| IR0 | Fix the level-reset bug (F1) | low | none |
| IR1 | Pure progress module + step statuses | medium | none |
| IR2 | Roadmap UI: status control, progress bar, step drawer | medium | IR1 |
| IR3 | Step ⇄ goal link | medium | IR1 |
| IR4 | Interactive diagram with node status | medium | IR1 |
| IR5 | Interests page: one home, matched-topic picker | low | IR0 |
| IR6 | Goals: checklist, Today/Week view, completion hint, shared cache | medium | IR3 |
| IR7 | Dashboard uses real progress | low | IR1 |
| IR8 | Hygiene: `any`, reloads, tests | low | all |

Order: see §11 (updated 2026-12-18).

---

### IR0 — Fix the level reset

```
Read first: src/app/settings/interests/page.tsx (saveInterests), src/lib/userInterests.ts
(normalizeUserInterests, setUserInterestLevel, setUserInterestSubtopics), src/types/index.ts (UserInterest).
1. In saveInterests, build a Map from the loaded interests by categoryId. For every selected id reuse the
   existing entry's `level`; only new ids get level null. Subtopics come from the page state as today.
2. Put the merge in a pure function mergeInterestSelection(existing, selectedIds, subtopicsById) in userInterests.ts.
3. Tests: existing level kept, new id gets null, removed id disappears, order of selectedIds is kept.
```
Test: set a roadmap level to "advanced", open Settings → Interests, change one subtopic, save. Level is still "advanced".

### IR1 — Progress module and step statuses

```
Read first: src/types/index.ts (RoadmapStep, LearningRoadmap), src/lib/roadmapGoalUtils.ts,
src/lib/recommendations.ts (resolveCurrentStep), src/lib/dashboardUtils.ts (buildRoadmapFocusRows),
src/lib/firestore/roadmaps.ts (updateLearningRoadmap), firestore.rules (learningRoadmaps block).
1. Types: type StepStatus = "todo"|"learning"|"done"|"skipped";
   RoadmapStep gains optional id (string, 8 chars), status?, doneAt? (ISO string).
2. Pure src/lib/roadmapProgress.ts:
   ensureStepIds(steps), setStepStatus(steps, id, status, nowIso),
   roadmapProgress(steps, legacyCompletedVideos) -> { done, learning, skipped, total, percent, currentIndex, mode: "status"|"legacy" }
   (mode "legacy" only when no step has a status; skipped steps do not count in total).
3. Generation route and editor must call ensureStepIds so new roadmaps always have ids; old ones get ids on first
   status change. Regenerating keeps status for steps whose title still matches (case-insensitive), others reset.
4. Replace the three proxy call-sites by roadmapProgress (keep currentRoadmapStepIndex for the legacy mode).
5. Rules: add a size guard `request.resource.data.steps.size() <= 60`. Keep the rest unchanged. (verify with emulator)
6. Tests: every status transition, legacy fallback, regenerate keeps matching statuses, percent with skipped steps.
```
Cost: 0 extra reads; one write per status change (debounce 500 ms).

### IR2 — Roadmap UI

```
Read first: src/app/roadmap/components/RoadmapView.tsx, RoadmapPanel.tsx, StepPlaylistSuggestions, GoalFromStepForm.
1. Each step row gets a compact status control (a circle button that cycles todo → learning → done; long press / menu
   for skipped) with aria-label and keyboard support. Done steps are dimmed with a check; the week badge stays.
2. Panel header shows "6 / 14 done · 43 %" with a thin progress bar (pine primary colour) and "Resume at step N".
3. Clicking a step title opens a StepDrawer (Radix Dialog; bottom sheet on phones): description, details, status,
   linked goals (IR3), playlist suggestions, "Search my library" (links to /library?q=<title>), notes link.
4. Optimistic update with rollback and a sonner toast on failure; no full page reload() after a status change.
5. Widths to check: 360, 768, 1024, 1280, 1536; sidebar open and closed.
```

### IR3 — Step ⇄ goal link

```
Read first: src/types/index.ts (Goal), src/lib/firestore/goals.ts, GoalFromStepForm.tsx, goals/page.tsx,
firestore.rules (goals block: optional fields only).
1. Goal gains roadmapId?: string, roadmapStepId?: string (each <= 40 chars). Rules: add optionalString checks.
2. createGoalFromStep stores both ids. Step row shows a small "Goal: due 12 Jan" chip when a goal exists.
3. toggleGoal(done) on a goal with a link shows a toast action "Mark step done". Marking a step done with an
   open linked goal shows "Complete the goal too?". Never changes anything without that click.
4. If the roadmap or step no longer exists, the goal keeps working and the chip disappears (no error).
5. Tests: link creation, chip lookup, orphan link ignored.
```

### IR4 — Interactive diagram

```
Read first: RoadmapDiagram.tsx, src/lib/server/developerRoadmap.ts (normalized node shape incl. id, href),
/api/roadmap/reference route, roadmapReference.ts.
1. Add GET/PUT for users/{uid}/roadmapProgress/{roadmapId} through a new API route or direct client SDK
   (match the repo pattern: client SDK is used for user-owned docs; add a rules block: owner read/write,
   nodes map size <= 200, values in the four statuses).
2. Node click selects the node: a small popover with the label, status buttons, "Open on roadmap.sh" (link) and,
   if a plan step has the same title, "Show plan step".
3. Node colours by status (todo neutral, learning accent/brass, done primary/pine, skipped muted + line-through),
   plus a legend and "% done" for the whole diagram. Keep pan / zoom and the roadmap.sh credit.
4. Do NOT store roadmap.sh titles or text; the label is read live from the fetched JSON. Only nodeId → status is saved.
5. Touch: tap = select, double-tap = zoom is not needed; keep pinch zoom working (verify on a phone).
6. Tests: pure reducer for node status map, 200-node cap, unknown node ids dropped when the roadmap JSON changes.
```
Risk: roadmap.sh can change node ids. Orphan ids are ignored and trimmed on next write.

### IR5 — Interests page

```
Read first: settings/interests/page.tsx, roadmap/page.tsx (add-interest flow, FocusEditor), onboarding/page.tsx,
roadmapReference.ts (resolveDeveloperRoadmapSlug), InterestsBanner.tsx.
1. One screen: list of selected interests as rows: name, level segmented control (writes level), subtopic chips,
   "Matched roadmap: Frontend (roadmap.sh)" with a Change menu (searchable list of DEVELOPER_ROADMAP_TOPICS plus
   "None / AI only"). The choice is stored on the interest (referenceSlug?: string) and used by generate.
2. Roadmap page: "Add interest" opens the same dialog; level buttons stay as a shortcut and write the same field.
3. Show roadmap status per row: "No roadmap yet · Generate", "8 / 14 done".
4. Empty state with 3 suggested starter topics from the taxonomy.
5. Rules: UserInterest is inside the user doc; check the users/{uid} rule allows referenceSlug (verify).
```

### IR6 — Goals

```
Read first: goals/page.tsx, goalUtils.ts, goalPace.ts, firestore/goals.ts, AllVideosProvider, GoalSuggestionsList.
1. Use useAllVideos() instead of listAllPersonalVideos (F9).
2. Checklist: Goal.checklist?: {id, text, done}[] max 20 items, text <= 200. Progress = linked videos + checklist
   (pure function goalProgress). Checklist UI inside the edit dialog and as a collapsible list on the card.
3. At 100 % show a one-click "Mark complete" banner on the card (no auto-complete).
4. Filter chips: Today / This week (due within 7 days) added to the tabs.
5. "Goal from template": small static list (Finish a playlist, Weekly hours, Revise a document) that pre-fills the dialog.
6. Rules: allow checklist list with size <= 20 (verify rule syntax in emulator).
7. Tests: goalProgress (videos only, checklist only, both, empty), this-week filter at the date boundaries.
```

### IR7 and IR8

- **IR7** `ActiveRoadmapSection` and `buildRoadmapFocusRows` use `roadmapProgress`; show "Next step: <title>" with a link into the step drawer (`/roadmap?step=<id>`).
- **IR8** Replace `catch (error: any)` in the touched files with `unknown` plus a message helper. Remove the full `load()` after actions (update local state). Merge the repeated `getDoc` of the user doc into one load. Run `npx tsc --noEmit`, `npm run lint`, `npm test` and report the real output.

## 6. Firestore cost

| Action | Reads | Writes |
|---|---|---|
| Open Roadmap | 1 user doc + ≤ 50 roadmap docs (as today, minus duplicate user-doc reads) | 0 |
| Change step status | 0 | 1 (debounced) |
| Diagram node status | 0 (progress doc loaded once per open diagram) | 1 per debounce window |
| Goal checklist toggle | 0 | 1 |

All documents stay far below the 20 KB rule (60 steps ≈ 15 KB worst case; with long `details` check this **(verify)**).

## 7. Manual test checklist

1. IR0: level survives a save in Settings → Interests.
2. Mark 3 of 10 steps done: Roadmap, Dashboard and a second device all show 30 %.
3. Create a goal from a step, complete the goal, accept "Mark step done".
4. Diagram: change a node to done, reload, colour persists; go offline, nothing crashes.
5. Old roadmap without statuses still shows the old proxy progress until a status is set.
6. Widths 360 / 768 / 1024 / 1280 / 1536, sidebar open and closed.
7. Light and dark theme.

## 8. Not in this plan

Copying roadmap.sh topic text, sharing roadmaps between users (see v13.6), push reminders (see v13.3).

---

## 9. Roadmap section redesign (owner request 2026-12-18)

### 9.1 What a good learning roadmap needs (design reasoning)

A student opens the Roadmap page to answer four questions: **Where am I? What is next? How far is the end? What does each topic need from me?** The current page answers none of them well (one long card per interest, flat steps, fake progress). The design below answers each in one glance and keeps roadmap.sh as a *reference*, not as the product.

| Question | Answered by |
|---|---|
| Where am I? | Progress ring, per-phase bars, the current step highlighted in every view |
| What is next? | "Next up" button (jumps to and opens the step), same card on Dashboard and Today |
| How far is the end? | Estimated finish date from remaining hours and the student's weekly hours |
| What does a topic need? | Step drawer: description, hours, resources (videos, playlists, documents, links), goal, notes, status |

### 9.2 Structure of a roadmap (data model v2)

A roadmap becomes **Phases → Steps (→ optional sub-topics)**. Typical phases: *Foundations → Core skills → Tools and ecosystem → Projects → Specialize*.

```
LearningRoadmap (users/{uid}/learningRoadmaps/{id}, still one doc per category+level, <= 60 steps, < 20 KB)
  phases?: { id, title, order, summary? }[]                      // 3 to 6
  steps:   RoadmapStep[]
RoadmapStep (existing fields kept: title, description, details?, order, week?) plus:
  id, phaseId?, kind?: "learn"|"practice"|"project"|"checkpoint",
  estHours?: number (0.5..80), optional?: boolean,
  parentId?: string (sub-topic of another step; one level only),
  status?: StepStatus, doneAt?, targetDate? (derived from the linked goal; see §10)
```

- **Legacy roadmaps** (flat steps, no phases) still work: shown as one phase "Plan", or grouped by `week` ("Weeks 1-2") when weeks exist. Nothing is rewritten until the student regenerates or edits.
- `kind: "project"` and `"checkpoint"` steps are the milestones: a project step means "build something", a checkpoint means "quiz / review before moving on" (links to a document quiz or a flashcard review later).
- `optional: true` steps appear as side branches in the Map and are excluded from the percent.

### 9.3 Page layout

```
Roadmap
├── Left rail (desktop) / top chips (mobile): my interests, each with a progress ring and level badge
└── Main: the selected interest's roadmap
    ├── Header: title, level control, "Matched with roadmap.sh: Frontend [Change]", progress, Next up, menu (Regenerate, Sync, Copy prompt)
    ├── Summary strip: done / total, hours left, weekly hours, estimated finish, goals linked, "Plan health" badge (see §10)
    └── Views (segmented control): Path · Map · Timeline · Reference
```

On a phone: interests become a horizontal chip row, **Path** is the default view, the others are reachable from the segmented control; Map opens full screen.

### 9.4 The four views

**Path (default): an organized, collapsible tree**
- Phase headers (title, "4 / 9 done", mini bar, collapse). Under each: steps with status circle, title, kind icon, hours, week badge, goal chip, resource count. Sub-topics are indented chips (check boxes), counted in the step's progress.
- Current phase is expanded, finished phases collapse to one line, future phases show titles only. Keyboard: arrows move, `Space` cycles status, `Enter` opens the drawer.
- Filters: All · Not done · Learning · This week. Search box over titles.
- Drag to reorder inside a phase (dnd-kit is already a dependency); reorder keeps `id`s so links never break.

**Map: a real diagram of the student's own plan (not only roadmap.sh's)**
- Vertical **spine** of phases in order; steps are nodes along the spine; optional steps are **side branches**; sub-topics are small chips attached under the node; checkpoint = diamond, project = double-border node; edges are thin lines with arrowheads; phase bands are subtle background strips with the phase title on the left.
- Node colour by status: todo = neutral, learning = brass accent, done = pine primary with a check, skipped = muted with line-through. The current step has a ring and **Focus current** scrolls and zooms to it.
- Controls: pan, wheel / pinch zoom, **Fit to screen**, zoom +/-, collapse a phase to one node, minimap (desktop only), export as PNG/SVG (stretch).
- Click or tap a node opens the same step drawer as in Path. Status can be changed from the node's popover.
- **No new dependency in v1:** a small pure layout function `layoutRoadmapMap(phases, steps)` returns node and edge coordinates (fixed column width, vertical stacking, side lane for optional steps); rendering is SVG inside the existing pan/zoom wrapper from `RoadmapDiagram.tsx`. (A graph library such as dagre or elkjs is only worth adding if the plan needs cross-branch dependencies: decide after the first version; measure bundle size first.)
- Accessibility: nodes are focusable buttons with `aria-label` "Step 3, React hooks, learning, 4 hours"; an "Outline" toggle shows the Path view for screen readers.

**Timeline: weeks**
- Horizontal week strip (this week highlighted) with the steps that have a `week` or a goal date, plus an "Unscheduled" lane. Drag a step to a week to set `week` (and offer to move the linked goal's date). Helps the question "what do I do this week?".

**Reference: roadmap.sh diagram with my progress and a coverage check**
- Keeps today's `RoadmapDiagram` (fetched live from roadmap.sh, credited) but nodes now carry the student's `todo / learning / done / skipped` colours (IR4).
- **Coverage check:** compare the reference concepts (already extracted by `developerRoadmap.ts`, up to 140) with my step titles and sub-topics using a pure fuzzy matcher (`coverage.ts`: normalized word overlap, aliases). Show "My plan covers 31 of 48 reference topics (65 %)" and a list **"Not in my plan"** with `Add to plan` (creates a step or sub-topic in the right phase, text typed by the student or the topic *name* only, never roadmap.sh descriptions). This is the practical use of roadmap.sh: it tells the student what they might be missing.
- License rule unchanged: names are read live from the public JSON and credited; no roadmap.sh text is stored.

### 9.5 Step drawer (shared by all views)

Title and kind · status control · hours and week · phase · description and details · **Goals** (linked, add / open) · **Resources** (library videos and playlists, documents, link bookmarks from v13.2, "Search my library") · **Video moments** from linked videos · notes link · "Mark done" with the sync prompts of §10. Bottom sheet on phones.

### 9.6 Generation (AI) v2

- `/api/ai/roadmap/generate` returns phases and steps in the v2 shape, grounded on the roadmap.sh concepts as today. The prompt asks for: 4-6 phases, 6-12 steps per phase max 40 total, hours per step, at most 2 projects and a checkpoint per phase, optional steps flagged, sub-topics only from the student's chosen subtopics and the reference.
- A pure **validator** `validateRoadmapV2(json)` (caps, enums, hours range, unique ids, parent exists and is not itself a child, phase exists) runs before saving; on failure fall back to the old flat shape or retry once. Never trust model output.
- **Regenerate keeps work:** statuses by matching title, links by step `id` where the new plan reuses the id or the title; steps that disappear are listed "Removed from plan: 2 steps (goals still linked: 1)" and the student chooses keep or drop.
- Subtopics chosen in Interests become **sub-topics** under the matching step or a "Your focus" phase when nothing matches.

### 9.7 Steps for §9

| Step | Title | Depends on |
|---|---|---|
| IR9 | Data model v2 (phases, step fields), pure helpers, validator, legacy grouping | IR1 |
| IR10 | Roadmap page shell (interest rail, header, summary strip) and **Path** view | IR9, IR13 |
| IR11 | **Map** view: pure layout + SVG render + controls | IR9 |
| IR12 | **Timeline** view and **Reference** view with coverage check | IR9, IR4 |
| IR14 | Generation v2 + regenerate-with-keep + migration helper for legacy roadmaps | IR9 |

```
IR9 (pure, unit-tested): src/lib/roadmapModel.ts
  groupByPhase(roadmap) (legacy: week groups or "Plan"), stepChildren, phaseProgress, hoursLeft(steps, weeklyHours),
  estimateFinish(steps, weeklyHours, today), validateRoadmapV2, mergeRegenerated(old, next) -> { steps, removed }.
  Types in src/types/index.ts. Firestore rules: keep "steps is list", add steps.size() <= 60 and phases.size() <= 6.

IR11 (pure): src/lib/roadmapMapLayout.ts  layoutRoadmapMap(phases, steps, options) -> { nodes:[{id,x,y,w,h,lane,kind}], edges:[{from,to}], bands:[{phaseId,y,h}], size }
  Tests: ordering, optional steps in the side lane, children under parents, no overlapping boxes, 60-step performance.

IR12 (pure): src/lib/roadmapCoverage.ts  coverage(referenceConcepts, steps) -> { covered, missing[], percent }
  Tests: aliases (JS / JavaScript), plural forms, empty plan, 140 concepts.
```

Widths to check for every view: 360, 768, 1024, 1280, 1536; sidebar open and closed; light and dark; keyboard only; 60-step roadmap scroll performance **(measure)**.

---

## 10. Interest ⇄ Roadmap ⇄ Goal sync (owner request 2026-12-18)

### 10.1 The problem today

Three places edit interests, goals made from a step keep no link, completing a goal does not touch the roadmap, changing the level hides the old roadmap, removing an interest leaves orphans, and each page loads its own copy of the data. Result: the three features drift apart.

### 10.2 One model, one owner per fact

| Fact | Owner (single source of truth) | Others only read it |
|---|---|---|
| What I want to learn, level, focus subtopics, matched roadmap.sh topic | **Interest** (`users/{uid}.interests[]`) | Roadmap, Dashboard |
| The plan: phases, steps, step status | **Roadmap** (`learningRoadmaps/{id}`) keyed by `categoryId + level` | Goals (via link), Dashboard |
| Commitments with a date; completion | **Goal** (`goals/{id}`) with `roadmapId`, `stepId` | Roadmap shows chip and date |
| Resources for a step | Link bookmarks and library items with `stepId` (v13.2) | Drawer |

Step ⇄ goal is stored **once**, on the goal (`roadmapId`, `stepId`); the step's goal chip is derived. Nothing is stored twice, so nothing can disagree.

### 10.3 Sync rules (event → proposal)

A pure reducer `planSync.ts` takes the current state and one event and returns **proposals** (suggested changes). The UI shows proposals as inline suggestions with one click to apply. **Sync never deletes anything silently, and nothing is written without a click, except the safe automatic cases marked "auto".**

| # | Event | Proposal / result |
|---|---|---|
| 1 | Interest added | Offer to generate the roadmap for the chosen level (exists today) |
| 2 | Interest level changed | **Switch** the active roadmap to that level. Old level's roadmap and statuses are **kept** (chips "Basic 9/12 · Intermediate not started"). Offer to generate if none |
| 3 | Subtopic added to an interest | Offer "Add *React* to your roadmap?" (a sub-topic under the best matching step or in "Your focus") |
| 4 | Subtopic removed | Offer to mark the matching sub-topic skipped (never delete) |
| 5 | Interest removed | Roadmap gets `archivedAt` (hidden, restorable when the interest returns); goals stay but show "Interest removed" |
| 6 | Matched roadmap.sh topic changed | Offer regenerate with keep-by-title (§9.6) |
| 7 | Step marked **done** | If a linked open goal exists: "Complete goal *X*?" (one click). If all non-optional steps are done: "Level up to *Intermediate*?" |
| 8 | Goal marked **complete** | "Mark step *Y* done?" (one click) |
| 9 | Goal due date changed | Step `targetDate` follows the goal (**auto**, display only) |
| 10 | Goal deleted | Link disappears from the step (**auto**, nothing else) |
| 11 | Step deleted or removed by regenerate | Goals keep working, chip shows "Step removed", health item "Goal points to a missing step" with Relink / Unlink |
| 12 | A video in the interest's category is completed | Suggest "You finished *V*. Mark *Y* done?" for a step whose resources or title match (never automatic; replaces the old count-based proxy once any status is set) |
| 13 | Goal created from a step | Pre-filled title, date, linked playlists; stores `roadmapId` + `stepId` (**auto**) |

### 10.4 Plan health (one badge, one list)

`planHealth(state)` returns issues with a fix action each, shown as a badge on the Roadmap header and a compact list on the Dashboard:

1. Interest without a roadmap · 2. Roadmap for a level that is no longer the interest's level (info only) · 3. Goal linked to a missing step · 4. Step done but linked goal still open (and the reverse) · 5. Step with a target date earlier than its dependency/phase start (info) · 6. Roadmap older than the interest's subtopics (stale: exists today as a warning) · 7. Goal overdue and linked step not started.

### 10.5 One shared store: `PlanProvider`

- A single provider (next to `AllVideosProvider`) loads **once per session**: interests (user doc), roadmaps (limit 50), goals (limit 500), progress docs on demand. It exposes `selectPlanState()`: per interest `{ roadmap, progress, nextStep, linkedGoals, issues[] }`, plus `apply(proposal)` which performs the writes.
- Roadmap, Goals, Interests, Dashboard and Today **read this one state**; no page calls `getDoc` / `listGoals` / `listLearningRoadmaps` itself any more. This also removes the duplicate reads found in F9/F10.
- Multi-document changes ("step done" + "goal complete") use one `writeBatch` so they succeed or fail together; failure rolls back the optimistic state and shows a toast.
- Cross-tab consistency: `onSnapshot` is **not** used (read cost); the provider refreshes on focus after 2 minutes, like `AllVideosProvider`, and after every own write.

### 10.6 Steps for §10

| Step | Title | Depends on |
|---|---|---|
| IR13 | `PlanProvider`, `selectPlanState`, `planSync` reducer, `planHealth`, suggestions UI component, migrate pages to the provider | IR1, IR3 |

```
IR13 detail
Read first: src/app/roadmap/page.tsx, src/app/goals/page.tsx, src/app/settings/interests/page.tsx, onboarding/page.tsx,
InterestsBanner.tsx, dashboard sections (ActiveRoadmapSection, ActiveGoalsSection), AllVideosProvider.tsx, src/lib/userInterests.ts,
src/lib/firestore/{roadmaps,goals}.ts.
1. Pure modules (no Firebase import): src/lib/planState.ts (selectPlanState), planSync.ts (reduce(state, event) -> Proposal[]),
   planHealth.ts. Types: PlanEvent union (the 13 events), Proposal { id, kind, message, apply: Action[] }.
2. PlanProvider (client): loads once, caches, exposes state + apply(proposal) + refresh(). Mount after AuthProvider.
3. <PlanSuggestions/> component: shows up to 3 proposals with Apply / Dismiss (dismissals kept in memory for the session;
   "Don't suggest again" only for rule 12, stored in generalPrefs.hiddenSuggestions - small list, <= 20 ids).
4. Move writes into apply(): setInterestLevel, setStepStatus, completeGoal, linkGoalToStep ... all through src/lib/firestore/*
   (also removes the direct getDoc/updateDoc in roadmap/page.tsx and settings/interests/page.tsx).
5. Tests (table driven, recording fake writer): every one of the 13 events -> expected proposals; no proposal is applied without
   apply(); level change keeps the other level's statuses; interest removal archives, never deletes; batch rollback on failure;
   health issues for each of the 7 cases.
```

Cost: the provider's one load replaces the reads that Roadmap, Goals, Interests and Dashboard each did separately (target: fewer total reads per session, **measure** with the P8 counter in v13.5).

---

## 11. Updated step list and order for v13.1

| Step | Title | Risk |
|---|---|---|
| IR0 | Fix the level-reset bug | low |
| IR1 | Pure progress module + step statuses | medium |
| IR13 | PlanProvider, sync reducer, plan health | medium |
| IR9 | Data model v2 (phases) + validator | medium |
| IR10 | Roadmap shell + Path view | medium |
| IR3 | Step ⇄ goal link (UI on top of IR13) | medium |
| IR11 | Map view | medium |
| IR12 | Timeline + Reference with coverage check | medium |
| IR14 | Generation v2, regenerate-with-keep | medium |
| IR2 | (merged into IR10: status control, progress bar, drawer) | – |
| IR4 | Node status on the roadmap.sh diagram (inside IR12) | – |
| IR5 | Interests page: one home, matched-topic picker | low |
| IR6 | Goals: checklist, Today / Week, completion hint | medium |
| IR7 | Dashboard uses real progress and plan health | low |
| IR8 | Hygiene | low |

**Recommended order:** IR0 → IR1 → IR13 → IR9 → IR10 → IR3 → IR7 → IR11 → IR14 → IR12 → IR5 → IR6 → IR8.

### Extra manual tests for §9 and §10

1. Open an old flat roadmap: it shows as one "Plan" phase (or week groups) and everything still works.
2. Regenerate with v2: phases appear, statuses carry over for matching titles, a "Removed from plan" list appears if steps vanished.
3. Path, Map, Timeline and Reference all show the same statuses; changing a status in one updates the others without reload.
4. Map with 40 steps: fit-to-screen, focus current, collapse phase, optional steps on the side lane, 360 px phone full-screen.
5. Coverage: a Frontend plan lacking "Accessibility" lists it under "Not in my plan"; "Add to plan" creates a step with the topic name only.
6. Sync: change level basic → intermediate → plan switches, basic progress kept; mark the last step done → "Level up?"; complete a linked goal → "Mark step done?"; delete a goal → chip disappears; remove the interest → roadmap archived, goal stays, re-add interest restores.
7. Plan health shows a missing-step goal with Relink / Unlink.
8. Dashboard, Roadmap and Goals show the same numbers.
