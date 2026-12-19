# Study Lamp — Roadmap v13.4 (Browser extension: save a video, playlist, note or bookmark in two clicks)

Read from the repo (HEAD `9b48ad9`). Nothing was run. **(verify)** = needs a real browser or store check.

---

## 1. Goal

From any page the student can: save a video to a playlist, import a playlist, save a link, jot a note, and bookmark "this moment" of a YouTube video. The extension looks like the web app (pine green, brass accent, Fraunces display font).

## 2. Constraints found in the code

| # | Fact | Consequence |
|---|---|---|
| E1 | Adding a video is **client SDK only**: `QuickAddVideoDialog` → `detectVideoProvider`, `validateVideoUrl`, `fetchVideoMetadata`, `addPersonalVideo` (`src/lib/firestore/personalPlaylists.ts`). | An extension cannot reuse it; it needs **server routes** using the Admin SDK |
| E2 | `addPersonalVideo` is read-modify-write: `getCountFromServer` + `addDoc` + `getDoc(playlist)` + `updateDoc` that appends to the playlist's `sortOrder` **array** and `videoCount: increment(1)`. | Race-prone and the array grows against the 20 KB document rule. Server route must use a **transaction** (and cap the playlist size) |
| E3 | Server metadata helpers already exist: `src/lib/video-platforms/*`, `video-metadata.ts`, `/api/external-playlist`, `/api/youtube-playlist`, `/api/youtube-duration`. `src/lib/server/batchInsert.ts` (400 per batch) exists. | Reuse, do not rewrite |
| E4 | API auth = Firebase ID token in `Authorization: Bearer`, verified by `requireAuthenticatedUid`, routes wrapped with `withAuthedRoute(handler,{scope,preset})` (rate limiting built in). | A new, **separate** auth path for the extension is needed |
| E5 | **Notes are encrypted in the browser** (AES-GCM, key from `/api/notes/key`). | The extension must not create notes directly. It writes a plain **capture** that the web app turns into an encrypted note |
| E6 | No CORS handling anywhere; `X-Frame-Options: SAMEORIGIN`; CSP report-only. | Extension background worker with `host_permissions` avoids CORS; content scripts must not call the API |
| E7 | Server-side URL fetching: only `facebookGraph.test.ts` matched my search for SSRF protection words (`isPrivateIp`, `169.254`, …). | **Verify** that the metadata fetchers refuse private/loopback addresses before exposing them to a new caller |
| E8 | App runs on two hosts (Vercel, Hostinger). | Extension options page lets the user choose the base URL; default = canonical host |

## 3. Decisions

- **EX-D1 Auth = scoped personal API token, not a Firebase session.** In the web app (Settings → Extension) the signed-in user creates a token. The extension stores it. Server stores only its SHA-256 hash. Reason: least privilege (the token can save things, not read notes or Drive), easy revoke, no Firebase SDK inside the extension. A Firebase custom-token login would hand the extension the whole account.
- **EX-D2** Token scopes: `capture:write`, `videos:add`, `videoBookmarks:write`, `links:write`, `playlists:read`. No scope for reading notes, documents, AI keys or Google connections.
- **EX-D3** Notes and arbitrary text go to **captures** (inbox), never straight into notes (E5).
- **EX-D4** Extension code lives in `extension/` in the same repo with its own `package.json`, excluded from the Next `tsconfig`, lint and Vercel build.
- **EX-D5** Manifest V3, TypeScript, Vite build (verify the current best bundler choice when starting; `@crxjs/vite-plugin` status changes). React + Tailwind in the popup using the **same CSS variables** as `globals.css` (copy the token block, not the whole file).
- **EX-D6** Minimal permissions: `activeTab`, `contextMenus`, `storage`, `scripting`; `host_permissions` only for the Study Lamp origin(s); YouTube access via **optional** host permission requested when the user enables the bookmark button.
- **EX-D7** **No store account.** The extension is downloaded **from the Study Lamp app itself** (Settings → Extension) as a zip and installed manually ("Load unpacked"). A step-by-step guide is part of that page (see §10). Chrome Web Store / Firefox add-ons stay an optional later step.

## 4. Server design

### 4.1 Token model

`users/{uid}/extTokens/{tokenId}`: `{ hash, label (≤ 40), scopes[], createdAt, lastUsedAt, revokedAt? }`.
Token format `slx_<tokenId>_<32 random bytes base64url>`. Show it **once**. Server verifies by reading the doc by `tokenId` (1 read, cached in memory 60 s) and comparing SHA-256 with a timing-safe compare. `lastUsedAt` is written at most once per hour. Max 5 active tokens per user.

Rules: clients may **read** their token docs (no hash needed in the UI, the hash is not secret-equivalent but strip it in the API anyway) and may not write them; creation and revoke go through `/api/ext/tokens` (Admin SDK).

### 4.2 Routes (all under `src/app/api/ext/`)

| Route | Method | Scope | Does |
|---|---|---|---|
| `/api/ext/me` | GET | any | `{ displayName, playlists: [{id,title,videoCount}] (limit 100) }` |
| `/api/ext/videos` | POST | `videos:add` | `{ url, playlistId? }` → detect provider, fetch metadata, duplicate check (`findDuplicatePersonalVideoUrl` logic server-side), transactional insert, returns `{ status:"added"|"duplicate", videoId, playlistId }` |
| `/api/ext/playlists/import` | POST | `videos:add` | `{ url }` for a YouTube playlist → create a personal playlist and insert up to **200** videos via `batchInsert`; returns counts. Longer playlists: return `partial:true` with the count added |
| `/api/ext/video-bookmarks` | POST | `videoBookmarks:write` | `{ videoUrl or videoId, seconds, label? }` → writes to `videoBookmarks` (v13.2). If the video is not in the library yet, returns `{ needsVideo:true }` and the popup offers "Add video first" |
| `/api/ext/links` | POST | `links:write` | `{ url, title?, note?, folder?, tags? }` → `links` (v13.2): scheme check, `urlKey` duplicate check (returns `status:"duplicate"`), cap 500. **No server fetch of the page** |
| `/api/ext/captures` | POST | `capture:write` | `{ kind:"note"|"link", title?, text?, url?, sourceUrl? }` → `users/{uid}/captures/{id}` (text ≤ 5000, max 100 unprocessed) |
| `/api/ext/tokens` | POST/DELETE | Firebase session (web app only) | create / revoke |

Every route: authenticate first, validate input (URL scheme http/https, length caps), generic error messages, `logServerError(label, err)`, rate limit preset (new `ext` preset, e.g. 30 requests per minute per token **(tune)**), no tokens or Google bodies in logs. CORS: none needed (background fetch with host permission); do **not** add `Access-Control-Allow-Origin: *`.

### 4.3 Captures inbox (web app side)

`/inbox` page (or a tab inside `/saved`): list of captures with actions "Make note" (client encrypts using the existing notes crypto, then deletes the capture), "Save as link", "Dismiss". Badge count in the sidebar. Reads: one query `limit(100)`.

## 5. Extension design

```
extension/
  manifest.json            MV3
  src/background.ts        service worker: context menus, API client, message router, keyboard command
  src/api.ts               fetch wrapper (base URL, token, timeout 10 s, typed errors)
  src/popup/*              React popup (Save · Note · Moment tabs)
  src/options/*            base URL, token paste, test connection, sign out (delete token)
  src/content/youtube.ts   optional: reads currentTime and shows a small "Bookmark" button (fragile, phase EX5)
  src/tokens.css           copied design tokens
```

### Popup tabs

1. **Save**: detects the current tab URL. YouTube watch → "Add video", YouTube playlist → "Import playlist", any other http(s) page → "Save link" (a **link bookmark**: title from the tab, optional note, folder, tags). Playlist picker (last used first, "New playlist…" inline). Result toast: Added / Already in this playlist.
2. **Note**: text area prefilled with the page selection (via `scripting.executeScript` on the active tab on click only) + source URL; saves a capture.
3. **Moment** (video bookmark): on a YouTube watch tab shows current time (read with `scripting.executeScript`, no always-on content script) and a label field; Save → `/api/ext/video-bookmarks`. (A plain **web link** is saved from the **Save** tab as a Link bookmark, not as a moment.)

### Other entry points

- Context menus: "Save video to Study Lamp", "Save selection as note", "Save link to Study Lamp".
- Keyboard command `Alt+Shift+S` (quick save with the last playlist) — shortcut conflicts: **verify**.
- Badge: green tick for 2 s after success; red `!` with a title on failure.

### Theme

Same tokens as the web app: light `--background 40 20% 97%`, `--primary 160 45% 20%` (pine), `--accent 38 68% 55%` (brass), dark variants from `globals.css`; follow `prefers-color-scheme`; rounded-xl cards, Fraunces for the title (bundle the font file locally; extensions should not load remote fonts).

## 6. Security checklist

1. Token only in `chrome.storage.local` (not `sync`), never logged, never put in a URL.
2. Content scripts never see the token and never call the API; they message the background worker.
3. Server validates scheme, length, and refuses private/loopback targets in metadata fetches (E7).
4. Per-token and per-user rate limits; revoke is immediate (cache TTL 60 s documented).
5. Extension permissions reviewed before each release; no `<all_urls>`.
6. Token is shown once; settings page lists tokens with label, created, last used, Revoke.
7. Never include `.env*` or `extension/node_modules` in zips (same rule as v10 H0).

## 7. Steps

| Step | Title | Depends on |
|---|---|---|
| EX0 | Prerequisites: confirm SSRF protection in metadata fetchers, server-side transactional insert helper | none |
| EX1 | Token model, `/api/ext/tokens`, Settings → Extension page | EX0 |
| EX2 | `/api/ext/me` and `/api/ext/videos` | EX1 |
| EX3 | Extension skeleton: popup Save tab, options page, load-unpacked docs | EX2 |
| EX4 | Captures route, Inbox page, Note tab, context menus | EX1 |
| EX5 | Moment tab, Save-link mode and optional YouTube button (needs v13.2 BK3, BK4) | EX3, v13.2 |
| EX6 | Playlist import route and UI | EX2 |
| EX7 | Packaging script, in-app download + install guide page (§10), tests, docs | all |

### EX0 detail

```
1. Read src/lib/video-platforms/*, video-metadata.ts, /api/external-playlist, /api/youtube-playlist for how URLs are
   fetched. If a user-supplied URL is fetched by the server, add assertPublicHttpUrl(url) (reject non-http(s), IP literals
   in private/loopback/link-local ranges, localhost, and resolve DNS before connecting if the runtime allows) and test it.
2. src/lib/server/personalVideoInsert.ts: addPersonalVideoServer(uid, playlistId, videoInput) using a transaction:
   read playlist, enforce a maximum of N videos per playlist (decide N, e.g. 500, to protect the sortOrder array), write the
   video doc, update sortOrder/videoCount/summaryStale atomically. Tests with a recording fake.
3. Do not change the client addPersonalVideo in this step.
```

### EX1 detail

Pure `src/lib/server/extTokens.ts` (`generateToken`, `hashToken`, `verifyToken`, `hasScope`), `withExtToken(handler,{scope,preset})` next to `withAuthedRoute`. Settings page lists tokens, creates with a label and scope checkboxes (default: all four), shows the token once with a copy button and the base URL. Tests: token format, hash compare, scope check, revoked and unknown ids, hourly `lastUsedAt` throttle.

## 8. Cost

Per extension request: 1 token read (cached 60 s) + the operation. Add video: playlist read + 2 writes (inside the transaction). Captures: 1 write. Inbox: ≤ 100 reads when opened.

## 9. Manual test checklist

1. Create a token, paste into the extension, "Test connection" shows your name.
2. On a YouTube video: Save → video appears in the chosen playlist; Save again → "Already in this playlist".
3. Revoke the token in the web app: the next extension action shows "Reconnect" (HTTP 401 mapped to a clear message), no raw error.
4. Select text on a page → context menu → capture appears in Inbox → "Make note" creates an **encrypted** note.
5. A `http://localhost` or `http://169.254.169.254` link is rejected by the server.
6. Popup in light and dark, 320–400 px wide, keyboard only.
7. Firefox and Edge load-unpacked **(verify MV3 support)**.

---

## 10. Distribution without a store, and the install guide (owner request 2026-12-18)

The owner has no browser-store account, so the app itself hosts the extension and teaches the student how to install it.

### 10.1 Packaging

- `npm run build:extension` (script in the repo root, not part of `next build`): builds `extension/`, writes `public/downloads/study-lamp-extension.zip` and `public/downloads/extension-version.json` = `{ "version": "1.0.0", "sha256": "...", "minAppVersion": "13.4", "builtAt": "..." }`.
- The built zip is **committed with each release** (small, about a few hundred KB **(measure)**), so both hosts (Vercel and Hostinger) serve it with no extra build step.
- The zip contains **only** the built extension (manifest, JS, CSS, icons, bundled font). It never contains `.env*`, source maps, `node_modules`, or any token. The token is never baked in.
- Zip layout: **one top-level folder** `study-lamp-extension/` that contains `manifest.json` (this stops the most common mistake, selecting the wrong folder). The install guide says to select that folder.
- `next.config.js`: `/downloads/*` served with `Content-Type: application/zip` (zip), `Content-Disposition: attachment`, and `Cache-Control: no-cache` for `extension-version.json`.

### 10.2 The page: Settings → Extension (new item in the Settings submenu)

Sections, top to bottom:

1. **Header card:** name, version, "Download extension (.zip)", size, the SHA-256 (copyable) and "Works in Chrome, Edge, Brave and other Chromium browsers. Firefox: temporary install only."
2. **Install guide** (tabs: *Chrome / Edge / Brave* · *Firefox* · *Phone*), numbered steps with a short screenshot each (add screenshots when implementing):
   - **Chrome / Edge / Brave**
     1. Click **Download**, then unzip the file (right-click → *Extract all*). Put the `study-lamp-extension` folder somewhere permanent, for example `Documents/`. **Do not delete or move it afterwards**, the browser reads the extension from that folder.
     2. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
     3. Turn on **Developer mode** (top right in Chrome, bottom left in Edge).
     4. Click **Load unpacked** and choose the `study-lamp-extension` folder (the one that contains `manifest.json`).
     5. Click the puzzle icon in the toolbar and **pin** Study Lamp.
     6. Come back to this page, press **Connect extension** (§10.3).
   - **Firefox:** `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → pick `manifest.json` inside the folder. Firefox removes temporary add-ons when it restarts, so this is for trying it out. A permanent install needs the add-on to be signed (an unlisted-signing account may be free: **verify**). MV3 support in the current Firefox: **verify**.
   - **Phone:** browser extensions are not available on most phone browsers. Use **Share → Study Lamp** once the PWA share target (v13.3 PW5) exists, or the in-app "Quick add" and "Add link" buttons.
3. **Connect extension:** button creates a token (label = browser name, scopes shown as checkboxes, default all) and shows a **connection string** `slx_…@https://<this host>` once, with a Copy button. In the extension's options page the student pastes that single string; it contains both the token and the base URL, so there is nothing else to type. "Test connection" confirms.
4. **Connected browsers:** the list of tokens (label, created, last used, **Revoke**).
5. **Update:** the extension checks `extension-version.json` weekly and shows "Update available" in the popup. To update: download again, **replace the files in the same folder**, then press the reload arrow on `chrome://extensions`. Settings → Extension shows "Latest: 1.2.0 · yours: 1.1.0" when the extension reports its version.
6. **Troubleshooting** table:

| Symptom | Likely cause | Fix |
|---|---|---|
| "Manifest file is missing or unreadable" | Chose the zip, or a parent folder | Unzip first and choose the folder that contains `manifest.json` |
| No **Load unpacked** button | Developer mode is off | Turn it on |
| Chrome says "Disable developer mode extensions" at start | Normal for unpacked extensions on some systems (**verify**) | Keep the extension enabled and dismiss the notice, or use a store build later |
| Extension disappeared after moving the folder | Chrome reads from the original path | Load unpacked again from the new location |
| "Reconnect" in the popup | Token revoked or wrong base URL | Create a new connection string |
| Save fails with a network error | Wrong host (Vercel vs Hostinger) | Use the connection string from the host you use |

### 10.3 Version and compatibility rules

- The extension sends `X-Extension-Version` with each request; routes under `/api/ext/*` return `426`-style `{ code: "update-required" }` when the version is older than `minExtensionVersion`, and the popup shows the update steps. Never break old versions silently.
- Semantic versions; `extension-version.json` is the only source for "latest".
- Security note shown on the page: install only the zip downloaded from your own Study Lamp site; compare the SHA-256 if in doubt.

### 10.4 Extra steps in the plan

| Step | Title |
|---|---|
| EX7a | `build:extension` script, zip layout, `extension-version.json`, headers for `/downloads/*` |
| EX7b | `/settings/extension` page with the guide, connection string, token list, update check |
| EX7c | `X-Extension-Version` check and `minExtensionVersion` handling |

Tests: pure `compareVersions`, connection-string parser (`slx_…@https://host`, rejects other schemes, trims spaces), token list view model, zip layout check script (fails if `manifest.json` is not inside the single top-level folder, or if any `.env*` file is present).

### 10.5 Manual test (installation)

1. On a clean Chrome profile follow the page exactly as written; every step is correct and the extension appears.
2. Paste the connection string; "Test connection" shows your name; save a video and a link.
3. Move the folder: the guide's troubleshooting row fixes it.
4. Bump the version, re-download, replace files, reload: the popup shows the new version.
5. Revoke the token in Settings → Extension: the popup shows "Reconnect".
