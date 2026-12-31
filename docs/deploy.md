# Deploying Study Lamp

## Regions

- Vercel functions: `bom1` (Mumbai), set in `vercel.json`.
- Firestore: `asia-south2` (Delhi), set in `firebase.json`.

Keep them close; each Firestore round trip from a distant region adds latency to every API route.

## Node.js version

Study Lamp requires **Node 24.12 or newer** (`package.json` `engines.node` and `.nvmrc`). The installed Firebase packages (`@firebase/app`, `@firebase/util`, `@firebase/database-compat` and others pulled in by `firebase-admin`) declare `node >=24.12.0`; older Node versions only warn with `EBADENGINE` but are unsupported.

Set the runtime on **both** hosts:

- **Vercel:** Project Settings → General → Node.js Version → **24.x** (24.12 or newer), for Production and Preview.
- **Hostinger:** Node app settings → Node.js version → **24.x** (24.12 or newer), then restart.

Before deploying, run `npm ci`, `npm run typecheck`, `npm test`, `npm run build` locally on Node 24.12+. Deploy a preview first and test sign-in, Firestore reads, Drive import, AI summary and Note encryption on both hosts.

## Environment variables

Set these in Vercel (Production and Preview) and in the Hostinger Node app. Server values must match on both hosts (`NOTES_ENCRYPTION_KEY` in particular). `NEXT_PUBLIC_*` values are embedded in the browser bundle at **build** time.

| Name | Scope | Required |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | public | yes |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | public | yes (also used to build the CSP `frame-src`) |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | public | yes |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | public | yes |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | public | yes |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | public | yes |
| `NEXT_PUBLIC_SEED_ADMIN_EMAILS` | public | yes (keep in sync with `firestore.rules`) |
| `NEXT_PUBLIC_FACEBOOK_APP_ID` | public | optional (Facebook embeds) |
| `NEXT_PUBLIC_GOOGLE_PICKER_API_KEY` | public | yes for Drive |
| `FIREBASE_PROJECT_ID` | server | optional (falls back to the public project ID) |
| `FIREBASE_CLIENT_EMAIL` | server | yes in production |
| `FIREBASE_PRIVATE_KEY` | server | yes in production (keep `\n` escapes) |
| `AI_CONNECTION_ENCRYPTION_KEY` | server | yes |
| `AI_CONNECTION_ENCRYPTION_KEY_PREVIOUS` | server | only during key rotation |
| `NOTES_ENCRYPTION_KEY` | server | yes for Note (base64 32 bytes; **same value on Vercel and Hostinger**) |
| `NOTES_ENCRYPTION_KEY_PREVIOUS` | server | only during Note key rotation (same old value on both hosts) |
| `GOOGLE_CLIENT_ID` | server | recommended: one OAuth client for Drive, Calendar and Tasks |
| `GOOGLE_CLIENT_SECRET` | server | recommended: same client |
| `GOOGLE_OAUTH_STATE_SECRET` | server | yes (one secret for the Google connect flow) |
| `GOOGLE_WORKSPACE_CLIENT_ID` | server | legacy, only read when `GOOGLE_CLIENT_ID` is not set |
| `GOOGLE_WORKSPACE_CLIENT_SECRET` | server | legacy, only read when `GOOGLE_CLIENT_SECRET` is not set |
| `GOOGLE_WORKSPACE_OAUTH_STATE_SECRET` | server | old name, only read when `GOOGLE_OAUTH_STATE_SECRET` is not set |
| `DRIVE_URL_SIGNING_SECRET` | server | yes for Drive playback |
| `GOOGLE_SYNC_SIGNING_SECRET` | server | recommended for Calendar/Tasks/Docs/Sheets sync. Signs plan tokens. If unset, plan tokens fall back to `DRIVE_URL_SIGNING_SECRET` (see `docs/security.md` section 2b) |
| `YOUTUBE_API_KEY` | server | optional |
| `FACEBOOK_PAGE_ACCESS_TOKEN` | server | optional |
| `QUOTA_TIMEZONE` | server | optional (default `Asia/Dhaka`) |
| `DRIVE_TIMING` | server | optional (`1` logs Drive timings) |
| `CSP_MODE` | build-time | optional (`enforce` sends an enforcing CSP) |

## Note encryption and deploy order (v11.2 F12)

Note text is encrypted in the browser (D45/D51; see `docs/security.md` section 2d). The server needs `NOTES_ENCRYPTION_KEY` to unwrap each user's data key; without it `/api/notes/key` fails and Note cannot open pages. Study Lamp runs on **both Vercel and Hostinger against the same Firebase project**, so the key must be byte-for-byte identical on both hosts. Generate one with `openssl rand -base64 32` (or `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`) and keep an offline copy.

Deploy in this order:

```bash
# 1. Rules and indexes first (test them in the emulator before this).
firebase use <your-project-id>
firebase deploy --only firestore:rules,firestore:indexes

# 2. Set NOTES_ENCRYPTION_KEY (same value) on BOTH hosts:
#    Vercel: Production + Preview -> redeploy.
#    Hostinger: Node app environment -> restart.

# 3. Deploy the app, then run the Note smoke test from the roadmap.
```

**Rotating the Note key.** Put the new value in `NOTES_ENCRYPTION_KEY` and the old one in `NOTES_ENCRYPTION_KEY_PREVIOUS` on both hosts, then redeploy/restart. Reads accept either key and re-wrap on first use. Finish the rotation with:

```bash
npx tsx --env-file=.env.local scripts/rewrapNoteKeys.ts          # dry run, counts only
npx tsx --env-file=.env.local scripts/rewrapNoteKeys.ts --write   # re-wrap every noteKeys/main
```

When the dry run reports zero failures and the write completes, remove `NOTES_ENCRYPTION_KEY_PREVIOUS` from both hosts and redeploy/restart. The data key and note ciphertexts do not change; losing both keys makes the encrypted copies unrecoverable.

## Google OAuth redirect URIs

One OAuth client ("Study Lamp Google Client") serves Drive, Calendar and Tasks. Its **Authorised redirect URIs**
must contain exactly this path for each origin you use (localhost and production; Vercel preview domains
cannot be listed):

- `/api/google/auth/callback`

For example `http://localhost:3000/api/google/auth/callback` and `https://studylamp.vercel.app/api/google/auth/callback`.
(The separate Drive callback route was removed in G7; delete its two URIs from the client.)
`src/lib/docsRedirectUris.test.ts` fails if a callback route exists in the code but is missing from this list.
See `docs/google-workspace.md` for the full client setup.

## Function duration (`maxDuration`)

Heavy routes declare `export const maxDuration = 60;`:

- AI generation: `ai/summary`, `ai/quiz/generate`, `ai/roadmap/*`, `ai/goals/suggest`, `ai/suggest-category-name`, `documents/[id]/summary|quiz|explain`.
- Drive: `drive/import/file`, `drive/import/files`, `drive/import/folder`, `drive/thumbnails/backfill`, `drive/backup`, `drive/backup/restore`, `drive/stream/[fileId]`.

Vercel caps this by plan, and the cap can change. Check the current limits in the Vercel docs and your plan. If your plan allows less than 60 s, lower the value in each file, or large imports and AI calls will be cut off.

## PWA releases

The app uses a hand-written `public/sw.js` (with shared routing rules in `public/sw-routing.js`) and does not cache API or Firebase traffic. Cache versioning is automatic via `NEXT_PUBLIC_BUILD_ID` (`VERCEL_GIT_COMMIT_SHA` or build timestamp in `next.config.js`), registered as `/sw.js?v=<NEXT_PUBLIC_BUILD_ID>`. Pinned offline files live in the unversioned `sl-pin-v1` cache and survive app updates.

1. Confirm `/sw.js` and `/sw-routing.js` are served with `no-cache, no-store, must-revalidate`.
2. Confirm PNG icons exist under `public/icons/` (`icon-192.v2.png`, `icon-512.v2.png`, `icon-maskable-512.v2.png` with opaque background, `apple-touch-icon.v2.png` opaque, and `icon-monochrome-512.v2.png` transparent white glyph) via `node scripts/checkIcons.mjs` (or `npm test`).
3. Keep Vercel and Hostinger on the same Firebase auth configuration. Install from one canonical origin (the app is installed separately per origin).
4. **Production-build test routine** (the service worker only registers in production): run `npm run build && npm start`, open DevTools → Application → Manifest & Service Workers, visit main routes (or click **Prepare now** in Settings → General → Offline until modules show Ready), switch Network to Offline, reload visited routes and dynamic shell routes (`/notes/<id>`, `/study-materials/<id>`, `/video/<id>`, `/playlists/<id>`) to verify they render in-page offline states rather than `chrome://error`, and test an unvisited non-shell route to verify `/offline` renders.

Firestore also uses a persistent, multi-tab IndexedDB cache on web clients (disabled when **Shared-device mode** is enabled in Settings → General → Offline). Previously loaded notes and saved items are available on that device while offline, and queued writes sync when reconnected. Note drafts and note bodies are encrypted in the app's local IndexedDB vault.

When a new worker waits, open tabs receive a `BroadcastChannel("sl-sw")` update notice and show a reload action instead of restarting silently. Do not trigger `SKIP_WAITING` automatically on first install or while a user is editing.

### Changing the icon

1. Update the SVG sources under `public/icons/` (`source-any.svg`, `source-maskable.svg`, `source-apple.svg`, `source-monochrome.svg`) and `src/app/icon.svg`. Keep stroke weights at `2` inside the 24x24 glyph group so scaling does not swallow the logo.
2. Rebuild the PNGs with `node scripts/generateIcons.mjs` and verify them with `node scripts/checkIcons.mjs` (also run automatically by `npm test`).
3. Bump the version suffix in the icon filenames (for example `.v2.png` → `.v3.png`) and update `src/app/manifest.ts`, `src/app/layout.tsx` (`metadata.icons.apple`), and `PRECACHE` in `public/sw.js`. Keep the previous version's PNGs for one release so already-open clients do not 404, then delete them.
4. Refresh existing installs per platform:
   - **Android Chrome:** WebAPK icons update automatically within a few days; for immediate update, uninstall and reinstall the app.
   - **iPhone / iPad (Safari):** Remove the home-screen icon and use Share → **Add to Home Screen** again (iOS does not refresh home-screen icons automatically).
   - **Desktop Chrome / Edge:** Uninstall the app (`chrome://apps` or app menu → Uninstall) and install again.

## Content-Security-Policy

`next.config.js` ships `Content-Security-Policy-Report-Only`: violations appear in the browser console (DevTools → Console, "Content Security Policy" messages) and nothing is blocked. No report endpoint is configured.

Before enforcing, test each of these with the console open and fix or allow any violation (edit the lists in `next.config.js`):

1. Login (Google popup), logout.
2. Dashboard, playlists, favorites, watch-later.
3. YouTube, Facebook and Vimeo playback.
4. Drive connect, Picker, import, Drive video playback and seek.
5. PDF, Word and Excel readers (PDFium worker and wasm, docx iframe).
6. Roadmap, onboarding, settings, AI generation.

After a clean week: set `CSP_MODE=enforce` in Vercel, redeploy, and recheck the same list. To roll back, remove the variable and redeploy.

## PDFium wasm

`public/wasm/pdfium.wasm` is self-hosted. `scripts/syncPdfiumWasm.cjs` runs before `npm run dev` and `npm run build` and copies the file from the installed `@embedpdf/pdfium` package, so it can never drift from the library (a mismatch makes the viewer fail silently). `PdfReader` loads it through an **absolute** URL with `?v=<engine version>`; a relative URL does not work because EmbedPDF's engine runs in a `blob:` worker. The file is served as `application/wasm` with a one-year immutable cache, which is safe because the version is in the URL. Keep `@embedpdf/react-pdf-viewer` pinned to an exact version.

## Thumbnail backfill

`POST /api/drive/thumbnails/backfill` (Bearer Firebase ID token, signed-in user only) processes one batch for the **calling user** and returns `{ processed, remaining }`. Repeat the call until `remaining` is 0. The easiest way is the thumbnail refresh action in **Settings → Google → Google Drive card** (`src/components/google/DriveCard.tsx`), which loops over batches for you. Each user runs it for their own library.

## Rate limiting

`checkRateLimit` (src/lib/server/rateLimit.ts) keeps its counters in each serverless instance's memory, so the real limit is roughly the configured limit × the number of running instances, and it resets on a cold start; use Upstash Redis (or another shared store) as the upgrade path when you need a hard, global limit.

## The `xlsx` dependency (restricted networks)

`package.json` installs SheetJS from a tarball URL, not from the npm registry:
`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`. A build machine that can only reach the npm registry
will fail at `npm install` with a fetch error for `cdn.sheetjs.com`. Options:

1. Allow `cdn.sheetjs.com` on the build network, or
2. Download the tarball once, commit it (for example `vendor/xlsx-0.20.3.tgz`) and change the dependency to
   `"xlsx": "file:vendor/xlsx-0.20.3.tgz"`, or
3. Point your registry mirror at the tarball and keep the URL unchanged.

Type errors such as "Cannot find module 'xlsx'" and "Parameter 'name' implicitly has an 'any' type" in
`documentText.ts` / `documentViewerUtils.ts` are a symptom of this missing install, not of a code problem.


## Google APIs to enable (Calendar, Tasks, Docs, Sheets)

In the Google Cloud project: **APIs & Services -> Library** and enable **Google Calendar API**, **Google Tasks API**,
**Google Docs API** and **Google Sheets API** (plus Drive API for Drive). Calendar, Tasks and Drive all use the same OAuth
client; Docs and Sheets write-back uses the Drive connection (`drive.file`). See `docs/google-workspace.md`.

## Sign-in in the installed app (same-host auth helper)

For **each** host, set `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` to that host at build time, then:

1. Firebase console, Authentication, Settings, Authorized domains: add the host.
2. Google Cloud console, the OAuth client Firebase Auth uses: add redirect URI `https://<host>/__/auth/handler`.
3. Deploy, then test Google sign-in in a browser and in the installed app.

Do step 2 **before** changing the variable, or Google sign-in fails with `redirect_uri_mismatch`.
While the variable points elsewhere, the app uses popup sign-in. Keep preview deployments that way.
