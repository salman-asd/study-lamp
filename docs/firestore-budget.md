# Firestore budget (Spark plan) — roadmap P1–P4

Free-plan limits to stay under (verify the current numbers in the Firebase console): about 1 GiB stored,
50,000 reads/day, 20,000 writes/day, 20,000 deletes/day.

## How to measure
1. `npm run dev`, sign in, open the browser console.
2. `window.__fsUsageReset()`, use one page, then `window.__fsUsage()` (table of reads/writes/deletes per collection).
3. For stored size: `npx tsx scripts/firestoreSizes.ts <uid> [cap]` (read-only; prints paths and bytes only).

Counted: getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, writeBatch in `src/lib/firestore/*` and `analytics.ts`.
Not counted: transactions, `getCountFromServer`, code that imports Firebase directly.

## Measured baseline
Not measured yet: it needs a browser session with real data. Fill this table with `__fsUsage()` output
(before = commit before P2, after = current).

| Page | Reads on load (before) | Reads (after) | Writes per 5 min of use |
|---|---|---|---|
| Dashboard | _measure_ | _measure_ | – |
| Video page | _measure_ | _measure_ | _measure_ (target ≤ 6) |
| Study-materials list | _measure_ | _measure_ | – |
| PDF page | _measure_ | _measure_ | _measure_ (target ≤ 6) |
| Goals | _measure_ | _measure_ | – |
| Quizzes | _measure_ | _measure_ | – |
| Settings | _measure_ | _measure_ | – |

## What changed (expected effect, from the code)
| Area | Before | After |
|---|---|---|
| Admin users list | read the whole `users` collection | 25 per page + COUNT queries |
| Admin dashboard | whole `users` collection | 7 COUNT queries + ≤ 500 recent signups, cached 10 min |
| quizAttempts, bookmarks, shares, roadmaps, playlists, personal docs | unbounded `getDocs` | `limit()` (50–300) |
| videoStates, categories, tags | read on every call | cached 5 / 10 min, invalidated on every write |
| Learning events | 1 document per event | ≤ 1 write/min into `learningDays/{yyyy-MM-dd}` |
| Reader progress | write every ~2 s of change | ≤ 1 write/min and only if it moved enough; flushed on hide/leave |
| PDF annotations | one Firestore document up to 850 KB | JSON file in the user's Drive; Firestore holds a pointer |

## Document kinds and the 20 KB rule (D16)
| Kind | Typical size | Decision |
|---|---|---|
| goals, bookmarks, categories, tags, shares, pointers, `learningDays` | < 2 KB | keep |
| `userVideoStates`, reader progress | < 1 KB | keep |
| PDF annotations | up to 850 KB | **moved to Drive blob store (P4)** |
| extracted document text (`content/*` chunks) | large | **move to blob store (P5, not done yet)** |
| transcripts, summaries, notes, quiz JSON | unknown | measure with `firestoreSizes.ts`, then move anything > 20 KB (P5) |

## General preferences and thumbnail status (roadmap v10.1)

- `users/{uid}.generalPrefs`: one map, whitelisted and validated on the server, always well under 1 KB. **1 read per login** (`GET /api/preferences/general`, cached in the browser and in `localStorage`) and **1 read + 1 write per changed setting** (`PUT`). Nothing is written per event; an unchanged value sends no request. It does not touch `aiSettings`.
- Thumbnail status counts (Settings → Google → Drive): aggregate `count()` queries only when the card is opened, cached in the response for 60 seconds.

## Note (v11.2): expected cost per action

The numbers below come from the code paths (and the pure planner/controller tests), not from a live
`window.__fsUsage()` session yet. Run that session after deploy to replace them with measured values.

| Action | Firestore reads | Firestore writes | Notes |
|---|---|---|---|
| Open `/notes` | 1 `notePages` query (≤ 500 docs) + 1 `noteTemplates` query (≤ 30 docs) + 1 `noteKeys/main` read on the first page use | 0 | Tree/favorites/recent/tags are derived in memory; there is no per-action re-read. |
| Open a page | 1 `notePageBodies/{pageId}` read; + Drive blob/pointer only when the page is Drive-backed | 0 | `/api/notes/key` is cached for the session; it is not called per page. |
| 10 minutes of typing | 0 | ≤ 6 body writes/min (2 s debounce, ≥ 10 s gap) + at most 1 `touchPage` write per 2 minutes | Each body write is one body document; the excerpt/metadata touch is separate and throttled. Drafts are IndexedDB, not Firestore. |
| Rename, move, indent/outdent, favorite, archive | 0 | 1 `notePages` update | Optimistic; a failure rolls back. |
| Drag a page to reorder or nest (v11.3 N6) | 0 | 1 `notePages` update; when two midpoint orders collide, 1 batch that rewrites only that level | The pure `computeDropMove` decides before any write; a plain drop never rebalances. |
| Reading mode, outline, word count, appearance (v11.3 N5/N8, v11.4 P4) | 0 | 0 | Reading mode and the font scale are in memory plus `localStorage` (`sl:note-reading`). Palette/width/font (and "Reset appearance") are one `generalPrefs` write when changed in Settings or the toolbar menu. |
| Colours, format painter, clear formatting, table styles (v11.4 P2–P6) | 0 | 0 | Text/highlight/cell colours, table borders, row heights and column widths are part of the normal debounced note body save; recent custom colours stay in `localStorage`. |
| Use a built-in or saved template (v11.3 N7) | 0 for built-in; saved template = 1 template-body read | 1 page + 1 body write | Search and category filters run on the in-memory template list; a template always creates a new page. |
| Trash / restore | 0 | 1 `notePages` update | Trashed pages leave the tree through the in-memory list. |
| Delete permanently / empty trash | 0 | 1 delete per page (body + page, plus blob/pointer cleanup) | Chunks of ≤ 400; retention purge does at most 20 expired roots when `/notes` opens. |
| Search | 0 queries | 0 | Searches decrypted titles/tags/excerpts already in memory. |
| Duplicate (with subpages) | 1 body read per copied page (plus Drive when the source is Drive-backed) | 1 page + 1 body write per copy, capped at 50 | Re-encrypts with the new page id. |

Target to verify: favorites/moves/renames must not move the read counter. The only routine reads after
the first load are a page open and the one-per-session key fetch.

## P5 / P6 notes

- Extracted document text: no `content/*` chunk writes any more; cache = `doctext` Drive blob (1 pointer read per extraction, +1 pointer write when cold). Legacy chunks are read once, copied, hash-verified, then deleted.
- Notes, summaries and transcripts over 20 KB: Firestore keeps `{content: preview, blobKind, blobKey, bytes, preview}`; full text is in Drive. Without Drive and under 50,000 characters the text is written inline instead.
- Not moved: quiz JSON (shared playlist quizzes are not one user's data; a quiz is capped at 50 questions by rules).
- `/settings/storage`: health page = 12 count aggregations (about 12 reads); each cleanup preview = 1 count (+200 index reads for the keep-newest rules); thumbnails scan up to 3,000 ids.

## Video moments and saved links (v13.2)

The numbers below come from the code paths; no live browser session has been measured for these collections yet.

| Action | Firestore reads | Firestore writes | Notes |
|---|---|---|---|
| Open `/saved` | 1 list read for the visible tab: ≤ 500 small documents (`videoBookmarks` or `links`), cached in memory after the first load | 0 | Only the shown tab queries. Video titles/platforms for moments reuse the shared video cache. Tabbing back does not re-read. The Links tab also resolves roadmap category names through the 10-minute cached `listCategories` (≤ 500 tiny docs, 0 reads when already cached by another page). |
| Open a video page (moments) | ≤ 500 `videoBookmarks` for that video (`where videoId ==`, limit 500) + ≤ 100 legacy `bookmarks/{videoId}/items` | 0 | Both lists are read and merged in memory; the legacy read is capped at 100 docs. |
| Bookmark a moment (`b` or button), rename or remove it | 0 | 1 write or 1 delete per moment | New moments write one `videoBookmarks` document; rename updates that one document. Deleting a legacy moment removes one legacy document; deleting a new one removes one `videoBookmarks` document. |
| Save, edit, link to a step, move folder, tag or delete a link | 0 | 1 write or 1 delete per link | One `links` document per action; bulk move/tag writes each selected link once in `writeBatch` chunks of ≤ 400 (no re-read of the list). Undo delete re-adds one link (plus one update only when it had a step link). |
| Import browser bookmarks | 0 extra reads | 1 write per imported link, batched at ≤ 400 per `writeBatch` | Preview counts and invalid/duplicate filtering happen in the browser; hard cap 500 saved links. |
| Open a roadmap step drawer (Resources) | 1 `links` query (≤ 500 small docs) | 0 | Adding a new link writes 1 link document; attaching an existing link updates that one link document. |

## Offline-first & PWA (v14)

- **No new Firestore collections** and **no per-event writes**. Pinned Study Material files, the offline outbox, failed writes, and warm-up metadata are stored locally on the device (Cache Storage + IndexedDB + `localStorage`).
- **Route warm-up** (`src/lib/offline/warmRoutes.ts`) runs at most once per 24 h when idle, online, and not on Data Saver/metered connections. It reuses existing page queries when routes are fetched rather than introducing new background Firestore queries (measure actual counts with `window.__fsUsage()` after deploy).
- **`generalPrefs.offlineCapMb`** adds one small integer field (100–2048 MB, default 500 MB) to `users/{uid}.generalPrefs`, keeping the document well under the size cap.

## Local-first reads (v15)

- `readLocalFirst` and `readDocLocalFirst` (`src/lib/firestore/readThrough.ts`) serve Firestore's IndexedDB cache immediately when present and refresh quietly in the background while online, or read cache-only when offline/unreachable.
- **Same Firestore read count as before:** one server read per page load when online (no extra reads or polling listeners). Only the order of cache and server changed so screens paint immediately.
