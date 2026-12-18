# Study Lamp — Roadmap v13.6 (Near-future features, ranked by fit)

Which features fit **this** project best: a small group of students learning from external videos and their own documents, free-tier infrastructure, notes encrypted in the browser. Based on what already exists in the repo (HEAD `9b48ad9`). Nothing was run; effort and cost figures are estimates **(verify)**.

Existing assets these ideas build on: `learningDays` (daily aggregated activity), quizzes and AI summaries for documents, goals with pace, roadmap steps, Calendar/Tasks sync, keyboard shortcut registry, AI connections (users bring their own keys), personal and shared playlists.

---

## 1. Ranking

Relevance = how directly it helps "learn from videos and documents and keep going". Cost = Firebase / AI spend risk on the free plan.

| Rank | Feature | Relevance | Effort | Free-tier risk | Builds on |
|---|---|---|---|---|---|
| 1 | **Today page** ("what should I study now": next roadmap step, goals due, continue-watching, a review item) | ★★★★★ | M | low | v13.1 progress, `recommendations.ts`, goals |
| 2 | **Spaced-review flashcards** from quiz answers, notes and bookmarks (simple SM-2 style schedule, 4 buttons) | ★★★★★ | M–L | low (one small doc per card or one deck doc per document) | quizzes, `saved` (v13.2) |
| 3 | **Weekly review** (hours watched, pages read, steps finished, goals hit, streak, "plan next week") | ★★★★ | S–M | none (`learningDays` already aggregates) | `learningDays`, `goalPace` |
| 4 | **Video clips and loops** (A–B repeat, "clip" = two timestamps with a label) | ★★★★ | M | none | bookmarks (v13.2), `playerControl` |
| 5 | **Focus timer** (Pomodoro) that logs study minutes into `learningDays`, optional Calendar block | ★★★★ | S–M | none | `learningDays`, Calendar sync |
| 6 | **Note-taking at the moment**: notes tied to a timestamp or PDF page, jump back from the note | ★★★★ | M | none | bookmarks, Note module (encrypted: store only the reference unencrypted or inside the encrypted payload) |
| 7 | **Shared roadmaps** inside the group (publish, clone to my account; progress stays private) | ★★★★ | M | low | v13.1, existing `roadmapTemplates` |
| 8 | **Study buddy view**: opt-in "who studied this week" for a small group (streak only, no content) | ★★★ | M | low | `learningDays`, admin user list |
| 9 | **Transcript-aware AI** for YouTube (summary, chapters, "ask this video") | ★★★★ | L | **AI cost + terms** | AI connections |
| 10 | **Playlist health checks** (find removed / private videos, duplicate videos, wrong durations) | ★★★ | S–M | read cost | metadata routes |
| 11 | **Import / export** (JSON backup of goals, roadmaps, bookmarks; Anki CSV for flashcards) | ★★★ | S | none | backups (Drive backup exists) |
| 12 | **Web Push reminders** (goal behind pace, daily nudge) | ★★★ | L | host cron limits | v13.3 PW6 |
| 13 | **Offline reading** of cached summaries | ★★ | M | none | PWA; conflicts with encryption, decide carefully |
| 14 | **Certificates / badges** | ★★ | S | none | goals, roadmap |

## 2. Notes on the top picks

### 1. Today page
One screen, five blocks: *Continue* (one video), *Next roadmap step*, *Goals due today / overdue*, *Review due* (flashcards, when built), *Quick add*. No new data: composed from existing providers and v13.1 progress. Empty blocks hide. It replaces the dashboard's role as the default landing for returning users; keep the dashboard for the overview.

### 2. Spaced review
- Card source: a quiz question the student got wrong, a note line they star, a bookmark label.
- Storage: one doc per deck (`users/{uid}/decks/{documentId or "general"}`) holding up to 100 cards `{id, front, back, due, interval, ease, reps}` (≈ 20 KB limit: **verify size per card**, otherwise one doc per 50 cards).
- Scheduler: pure function `nextReview(card, grade)` (unit-tested). Daily "Review N cards" session, keyboard 1–4.
- Notes are encrypted: a card made from a note stays in the encrypted note or is created from text the user explicitly sends to the deck.

### 4. Clips and loops
`saved` item kind `video-clip` with `seconds` and `endSeconds`. The player controller gets `loop(start, end)`. Useful for languages, coding demos, math steps.

### 7. Shared roadmaps
Only structure is shared (titles, order, week). No progress, no personal goals. The `roadmapTemplates` collection already exists for global templates; add a "Publish to group" flag. Respect the roadmap.sh license note in v13.1: do not publish copied roadmap.sh text.

### 9. Transcript-aware AI (decide carefully)
Needs a transcript source. Server-side scraping of YouTube captions can break and may conflict with YouTube's terms **(verify)**; the official Data API's captions endpoint needs owner permission for most videos. Options: (a) let the student paste a transcript, (b) use only title/description/chapters already available, (c) later, a browser-extension feature that reads captions the student can already see **(verify terms)**. Start with (a) and (b). Costs fall on the student's own AI key, not on the project.

## 3. Suggested sequence

| Release | Contents |
|---|---|
| R1 (next) | v13.1 (real progress), v13.2 (bookmarks), Weekly review (3) |
| R2 | v13.3 PWA install, Today page (1), Focus timer (5) |
| R3 | v13.4 extension MVP, Clips (4), Note-at-moment (6) |
| R4 | Spaced review (2), Import/export (11), Playlist health (10) |
| R5 | Shared roadmaps (7), Study buddy (8), Push (12), transcript AI (9) after a terms check |

## 4. Things to avoid

- Public profiles, global leaderboards: the audience is a small private group.
- Hosting or downloading videos: the project's rule is "metadata only".
- Per-event Firestore writes: use aggregated docs like `learningDays` (v8 D16 rule).
- Copying third-party learning content (roadmap.sh text, course material) into the database.
- Features that need a paid service before the free plan is outgrown.

## 5. Questions for the owner (answer when convenient; none blocks v13.1–v13.4)

1. How many active students are there now and in 6 months? (decides P3 in v13.5)
2. Is a Chrome Web Store listing wanted, or is "load unpacked" for the group enough?
3. Which host is canonical (Vercel or Hostinger) for PWA install and push?
4. Is a shared roadmap or a study-buddy view wanted, or should everything stay private?
