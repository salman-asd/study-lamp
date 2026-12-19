# Study Lamp — Roadmap v13.2 (Bookmarks: two separate things — Video bookmarks and Link bookmarks)

Revised 2026-12-18 after owner feedback: **a browser URL bookmark and a video bookmark are different things** and are now two separate features with separate data, separate screens and separate rules. (The first draft mixed them in one collection; that is withdrawn.)

Read from the repo (HEAD `9b48ad9`). Nothing was run. **(verify)** = needs a real check.

---

## 1. The two features

| | **Video bookmark** ("moment") | **Link bookmark** ("Saved link") |
|---|---|---|
| What it is | A point in a video: "at 12:34 — explains closures" | A web page the student wants to keep: article, docs page, tutorial, tool |
| Belongs to | One video (`videoId`) | Nobody; stands alone, optionally tied to an interest or a roadmap step |
| Key data | `videoId`, `seconds`, `label` | `url`, `title`, `note`, `tags`, `folder` |
| Where it is used | Video page player: click to seek | Saved page, roadmap step "Resources", browser extension |
| Added from | Player button / key `b`, video page tab | "Save link" dialog, browser extension, import from the browser's bookmarks file, "Save link" on a roadmap step |
| Opens | The video at that time | The web page in a new tab |

## 2. What exists today

- Only video bookmarks: `users/{uid}/bookmarks/{videoId}/items/{id}` = `{videoId, timestampSeconds, label, createdAt}` (`src/lib/firestore/bookmarks.ts`: `listBookmarks` limit 100, `addBookmark`, `removeBookmark`). Rules (`firestore.rules` ~271–285): create once and delete, label ≤ 500, no update.
- UI: "Bookmarks" tab on `/video/[videoId]` and `/playlists/[playlistId]/[videoId]` (time + label + add / remove). Clicking does not seem to seek (**verify**).
- `src/lib/playerControl.ts` has `togglePlay`, `seekBy`, `seekToFraction`, volume, mute, fullscreen, speed. **No `seekTo(seconds)` and no `getCurrentTime()`.**
- **No link bookmarks at all.**

## 3. Decisions

- **BK-D1** Two collections, never mixed: `users/{uid}/videoBookmarks/{id}` and `users/{uid}/links/{id}`.
- **BK-D2** One Saved page `/saved` with **two tabs**: "Video moments" and "Links". Same sidebar item ("Saved", icon `Bookmark`).
- **BK-D3** Old video bookmarks keep working. A one-time Admin script copies them to `videoBookmarks` (flat, so one global list is possible without collection-group rules). Until then the video page reads old and new.
- **BK-D4** Links store only what the student typed or the extension sent (URL, tab title, optional note). **No server-side page fetching in v1** (avoids SSRF and slow routes). Favicons are not downloaded; show a letter avatar from the domain. (Option later: fetch Open Graph data through a hardened server route.)
- **BK-D5** Limits (free tier): 500 video moments and 500 links per user, listed with `limit(500)`; UI shows the count and blocks at the limit.
- **BK-D6** Links may be tied to the learning plan: optional `categoryId`, `roadmapId`, `stepId`. The roadmap step drawer (v13.1) shows them as **Resources**. This is part of the interest ⇄ roadmap ⇄ goal sync (see v13.1 §10).
- **BK-D7** Notes are encrypted in the browser, so neither collection stores note content. Labels and notes on a bookmark are short plain text written for the bookmark itself.

## 4. Data shapes and rules

```
videoBookmarks/{id}: { videoId, playlistId?, seconds (0..86400*2), label (<=200), createdAt }
links/{id}:          { url (http/https, <=2048), urlKey (normalized, for duplicate check),
                       title (<=200), note? (<=500), tags? (<=5 x 30), folder? (<=40),
                       categoryId?, roadmapId?, stepId?, source: "manual"|"extension"|"import",
                       createdAt, updatedAt }
```

Rules (both: owner read; owner create/delete; **update** only for the editable keys):
- `videoBookmarks`: update may change only `label`.
- `links`: update may change only `title, note, tags, folder, categoryId, roadmapId, stepId, updatedAt`. `url` is immutable (delete and re-add to change it), which keeps `urlKey` honest.
- Use `request.resource.data.diff(resource.data).affectedKeys().hasOnly([...])`. **(verify with the emulator.)**
- Reject `javascript:`, `data:` and `file:` URLs in the data layer, the server routes and the rules (`url.matches('^https?://.*')`).

Pure helper `normalizeUrl(url)`: lower-case host, strip `#fragment`, strip tracking params (`utm_*`, `fbclid`, `gclid`), remove trailing slash, keep other query params. `urlKey` = that string. Duplicate check = same `urlKey` in the loaded list.

## 5. Steps

| Step | Title | Depends on |
|---|---|---|
| BK1 | Player: `seekTo`, `getCurrentTime`; click-to-seek | none |
| BK2 | Bookmark now (button + key `b`), edit label | BK1 |
| BK3 | `videoBookmarks` data layer, rules, migration script | none |
| BK4 | `links` data layer, rules, URL helpers | none |
| BK5 | Saved page: tabs, search, filters | BK3, BK4 |
| BK6 | Import from browser bookmarks file | BK4 |
| BK7 | Link ⇄ roadmap step (Resources) | BK4, v13.1 IR2 |
| BK8 | Tests, docs | all |

### BK1 — Click to seek

```
Read first: src/lib/playerControl.ts, all callers of registerPlayer (grep -rn registerPlayer src),
src/lib/shortcuts.ts + ShortcutsProvider.tsx, the Bookmarks tab on the video pages.
1. PlayerController gains seekTo(seconds) and getCurrentTime(): number | null. Implement in the YouTube (iframe API)
   and native <video> controllers. Providers that cannot seek (Facebook, Vimeo embeds: verify what each exposes) return null
   and the row shows an "Open at this time" link with ?t=<seconds>.
2. Bookmark rows: whole row is a button -> getActivePlayer()?.seekTo(seconds) and scrolls the player into view on phones.
3. Pure src/lib/bookmarkTime.ts: formatTimestamp, parseTimestamp("1:02:03" | "62:03" | "123"), clamp to duration if known.
4. Tests: round trips, bad input, fake controller records seekTo.
```

### BK2 — Bookmark now

- Button "Bookmark this moment" in the player toolbar and the tab; shortcut **`b`** (`player.bookmark`; **verify** no clash in `SHORTCUTS`).
- Reads `getCurrentTime()`, saves with an empty label, toast "Bookmarked 12:34 · Add a label" focuses an inline label field. Never pauses playback.
- Rename label inline (needs the update rule from §4).

### BK3 — Video bookmarks storage and migration

```
src/lib/firestore/videoBookmarks.ts: listVideoBookmarks(uid, videoId?) limit 500 ordered by createdAt desc,
add, updateLabel, remove; reject the 501st client side.
scripts/migrate-bookmarks.ts (Admin SDK, same style as scripts/reencrypt.ts): dry-run by default, --apply writes
videoBookmarks/{same id} from bookmarks/{videoId}/items, skips existing ids, never deletes; --delete-old only after the owner checked.
Print counts only, never labels.
```

### BK4 — Link bookmarks storage

```
src/lib/links.ts (pure): validateLinkInput, sanitizeUrl, normalizeUrl, findDuplicate(links, url), searchLinks(links, q) over
title, note, tags, domain, groupLinks(links, by: "folder"|"tag"|"domain"|"day").
src/lib/firestore/links.ts: listLinks(uid) limit 500, addLink (duplicate check first: "Already saved · Open"), updateLink, removeLink.
Tests: scheme rejection (javascript:, data:, file:), tracking-param stripping, duplicates, over-length fields, search.
```

### BK5 — Saved page

- `/saved`, sidebar item "Saved", shortcut `g` then `b` (**verify** free; `g` sequences come from `NAV` in `shortcuts.ts`).
- **Video moments tab:** grouped by video (video title, platform badge), rows with time + label, click opens `/video/<id>?t=<seconds>`; the video page reads `t` and seeks when the player is ready.
- **Links tab:** search box, folder and tag filter chips, sort (newest / title / domain), row = letter avatar, title, domain, note excerpt, tags, "Open" and a menu (Edit, Move to folder, Link to roadmap step, Copy link, Delete with Undo toast). "Add link" button opens a dialog (URL + optional title, note, folder, tags). Bulk select for tag / folder / delete.
- Empty states explain the difference in one sentence each and point at `b` and at the extension.
- Mobile single column, 44 px targets; widths 360 / 768 / 1024 / 1280 / 1536.

### BK6 — Import browser bookmarks

- "Import from browser" accepts the **HTML export** every browser can produce (Chrome, Edge, Firefox, Safari: "Netscape bookmark file"). Parse in the browser with `DOMParser` (no upload to the server). Keep folder names as `folder` (first level only, ≤ 40 chars).
- Preview screen: counts (new / duplicates / invalid), tick folders to include, hard cap 500 total with a clear message. Write with `writeBatch` in chunks of 400. Never import non-http(s) URLs.
- Pure `parseBookmarksHtml(html)` returns `{folder, title, url, addDate}[]`; tests with a sample export including nested folders and a `javascript:` bookmarklet.

### BK7 — Link ⇄ roadmap step

- In the step drawer (v13.1): **Resources** list = links with that `stepId` + "Add link" (new or pick from Saved). Link row shows the step chip ("Roadmap: React · Hooks").
- Deleting a roadmap step or roadmap leaves links alone and clears their `stepId` at the next sync (v13.1 §10); links are never deleted by sync.

### BK8 — Tests and docs

Pure tests as listed. `docs/firestore-budget.md`: one list read ≤ 500 small docs when `/saved` opens, one write per bookmark or link. `docs/keyboard-shortcuts.md`: `b`, `g b`.

## 6. Cost

`/saved`: one query per tab (only the tab shown). A typical student has tens of items. Video page: moments for that video only (single-field filter on `videoId`, no composite index **(verify)**).

## 7. Manual test checklist

1. Press `b` while a YouTube video plays: moment appears, label focused, playback continues. Click it: player seeks. Native Drive video too. On an embed that cannot seek, "Open at this time" works.
2. Add a link by hand; add the same URL with `?utm_source=x`: "Already saved".
3. `javascript:alert(1)` is rejected everywhere (dialog, import, extension).
4. Import a real browser export (200+ links, folders, one duplicate): preview counts are right, only the chosen folders are written.
5. Tie a link to a roadmap step; it shows under Resources in the drawer.
6. Edit a link title; `url` cannot be edited.
7. Migration dry-run prints counts; `--apply` twice gives the same result.
