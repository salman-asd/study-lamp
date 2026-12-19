# Study Lamp — Roadmap v13 index

Analysis date 2026-12-18, repo `salmanshafiq00/Study-Lamp` HEAD `9b48ad9`. **The repo was only read. No code was changed, and nothing was run** (no `tsc`, `lint`, tests, browser, Lighthouse, or live Firebase). Every **(verify)** needs a real check.

## Files

| File | Covers |
|---|---|
| `Study-Lamp-Roadmap-v13.1-Interests-Roadmap-Goals.md` | Roadmap redesign (phases, **Path tree, Map diagram, Timeline, Reference + coverage check** against roadmap.sh), real step progress, and the **sync model** that keeps Interests, Roadmap and Goals consistent (one shared plan store, 13 sync rules, plan health), plus a level-reset bug |
| `Study-Lamp-Roadmap-v13.2-Bookmarks.md` | **Two separate features:** Video bookmarks (moments: click-to-seek, `b`) and Link bookmarks (browser URLs: folders, tags, import from browser export, tie to a roadmap step); one `/saved` page with two tabs |
| `Study-Lamp-Roadmap-v13.3-PWA.md` | Icons, manifest, small service worker, install UI, sign-in in standalone mode, share target, push (later) |
| `Study-Lamp-Roadmap-v13.4-Browser-Extension.md` | Scoped API token, `/api/ext/*` routes, captures inbox (notes stay encrypted), MV3 extension in the app's theme, and **no-store distribution: download from the app + step-by-step install guide page** (Chrome/Edge/Brave, Firefox, update, troubleshooting) |
| `Study-Lamp-Roadmap-v13.5-Improvement-Review.md` | Performance, UI/UX, code-health findings with impact and effort, order of work |
| `Study-Lamp-Roadmap-v13.6-Near-Future-Features.md` | Ranked list of features that fit the project, with a release sequence |

## The five findings that matter most

1. **Bug:** saving Settings → Interests sets every roadmap level to `null` (v13.1 IR0).
2. Roadmap "progress" is faked from the completed-video count; steps have no status (v13.1).
3. Bookmarks cannot seek the player and have no global page; **web-link bookmarks do not exist yet** and are now a separate feature from video bookmarks (v13.2).
4. Library and Goals re-read the whole library although a shared cache exists (v13.5 P1).
5. Adding a video is client-SDK only and race-prone, so the extension needs server routes with a transaction (v13.4 EX0).

## Order of work

IR0 → BK1 → P1 → IR1 → IR13 (shared plan store + sync) → IR9–IR10 (phases + Path view) → IR3, IR7 → BK2–BK6 (video + link bookmarks) → IR11 (Map) → PW0–PW3 → EX0–EX4 + EX7a–c (extension + install page) → the rest (see v13.1 §11 and v13.5 §5).

## Owner decisions recorded 2026-12-18

- Browser URL bookmarks and video bookmarks are **separate** (own collections, own tabs).
- The extension is **downloaded from the app and installed manually**; no store account; the app teaches the steps.
- The Roadmap section gets a proper structure (phases, tree, map, timeline) designed for learning; roadmap.sh is a reference, not the template.
- Interests, Roadmap and Goals share one plan store with explicit sync rules; sync suggests, the student confirms.

## Rules that apply to every plan

- Read `AGENTS.md` and the matching page in `node_modules/next/dist/docs/` before touching routes or config (Next 16.5.1).
- Keep the v8–v12 rules: narrow Google scopes (`drive.file`, `calendar.app.created`, `tasks`, `userinfo.email`), documents under 20 KB, every list with `limit()`, no per-event writes, no `as any` / `catch (e: any)` on boundaries, never log secrets or tokens.
- roadmap.sh: link and fetch at runtime with credit; **do not copy topic text** until the `developer-roadmap` license has been read.
- Never zip `.env.local`, `.env.local.old`, `node_modules`, `.next`.
- End every implementation step with: files changed, manual test steps, read/write cost, anything unsure, real command output.

## Short Global Rules block (paste once per session)

```
You are working in the existing Next.js 16 (App Router) project Study Lamp (Firebase Auth + Firestore on the FREE
Spark plan, Tailwind 4, Radix UI, sonner). Source is under src/. Server code (src/lib/server, src/app/api) uses the
Firebase ADMIN SDK only and withAuthedRoute. Read AGENTS.md first. Smallest change that satisfies the task, no unrelated
refactors. Authenticate before touching data, validate input, return generic errors, logServerError(label, err), never
log secrets. No `as any`, no `catch (e: any)` at boundaries. Documents < 20 KB, lists use limit(). Add unit tests for
pure logic; run npx tsc --noEmit, npm run lint, npm test and report the real output; say what could not be run.
UI work: list the widths checked (360, 768, 1024, 1280, 1536, sidebar open and closed, light and dark).
```

## Not verified (carry into the work)

- roadmap.sh progress-state names and the `developer-roadmap` license.
- Whether Bookmark rows really have no click handler (read from code only).
- Which Firestore local cache type is enabled, and the Firestore region (vs `sin1` / `bom1`).
- Sign-in popup behaviour in installed iOS PWAs; Web Share Target support.
- Whether the metadata fetchers block private network addresses.
