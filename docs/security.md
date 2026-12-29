# Security Operations

Keep secrets out of source control, logs, screenshots and shell history. Prefer `--env-file` or your host's secret manager over inline literals.

## 0. Google scopes and secret files

Study Lamp asks Google for exactly four scopes and never widens them:

| Scope | Why it is narrow |
|---|---|
| `https://www.googleapis.com/auth/drive.file` | Only files you pick in the Picker or that Study Lamp creates (including its "Study Lamp data" folder). Not `drive`, `drive.readonly` or `drive.appdata`. |
| `https://www.googleapis.com/auth/calendar.app.created` | Only calendars Study Lamp created itself. Your other calendars are invisible to it. |
| `https://www.googleapis.com/auth/tasks` | **The one wide scope.** Google has no "only what the app created" scope for Tasks, so this grants access to **all** of your task lists. The code limits itself: it only opens its own "Study Lamp" list, never lists or reads your others (a test enforces this), and writes only after you preview and confirm. |
| `https://www.googleapis.com/auth/userinfo.email` | Only to show which Google account is connected. |

If you are not comfortable with the Tasks scope, connect Drive and Calendar only.

**`.env.local` and `.env.local.old` must never be zipped, shared or committed.** It holds the Firebase Admin key, the encryption
key and every signing and OAuth secret. When you send the project to someone, exclude `.env.local` and
`node_modules` (for example `zip -r src.zip . -x ".env*" "node_modules/*" ".next/*"`, then add `.env.example` back if wanted).
If a zip with `.env.local` was shared anywhere, treat it as leaked and follow section 7.

## 1. Rotate `AI_CONNECTION_ENCRYPTION_KEY`

`AI_CONNECTION_ENCRYPTION_KEY` encrypts user/system AI API keys and Google Drive + Google Workspace refresh tokens. Do not replace it without keeping the old key until every stored credential has been re-encrypted.

1. Back up Firestore. Generate a new key: `openssl rand -base64 32`.
2. In the deployment environment set `AI_CONNECTION_ENCRYPTION_KEY` to the **new** key and `AI_CONNECTION_ENCRYPTION_KEY_PREVIOUS` to the **old** key. Redeploy so reads accept either key and new writes use the new one.
3. Run the **dry run** (this is the default; nothing is written):
   `npx tsx --env-file=.env.local scripts/reencrypt.ts`
   It prints found/ok/failed counts for `aiConnections`, `driveConnections`, `googleConnections` and `systemAiConnections`, and exits non-zero (writing nothing) if any credential cannot be decrypted.
4. When the dry run is clean, apply: `npx tsx --env-file=.env.local scripts/reencrypt.ts --apply`.
5. Verify an AI connection, a Drive connection and a Google Workspace connection in the app, then remove `AI_CONNECTION_ENCRYPTION_KEY_PREVIOUS` and redeploy.

Keep the old key in a temporary secure location until step 5 is done, then destroy it.

## 2. Rotate `DRIVE_URL_SIGNING_SECRET`

Signs the short-lived Drive stream/thumbnail/download URLs. Changing it **invalidates every outstanding signed URL**. The client requests fresh URLs automatically, so the effect is a brief reload of players and thumbnails. Do it off-peak.

1. Generate: `openssl rand -base64 32`.
2. Replace the variable and redeploy.
3. Open a Drive video and a PDF to confirm playback.

TTLs (`src/lib/server/driveSignedUrl.ts`): stream 6 h, download 10 min, thumbnail 24 h. A leaked URL works until it expires or the secret is rotated.

## 2b. `GOOGLE_SYNC_SIGNING_SECRET` (sync plan tokens)

Every Google write (Calendar, Tasks, Docs, Sheets) goes through preview -> confirm -> apply. The preview returns a **plan token**: an HMAC-signed, per-user, per-scope, one-time token that lists the exact items the user was shown. It is signed over the prefix `sync-plan.v1|`, so it cannot be confused with a Drive signed URL even if both use the same key.

- **Use a dedicated secret.** Set `GOOGLE_SYNC_SIGNING_SECRET` (`openssl rand -base64 32`), different from `DRIVE_URL_SIGNING_SECRET`. Plan tokens use it when set.
- **Fallback.** If it is not set, plan tokens are signed with `DRIVE_URL_SIGNING_SECRET`. This works, but then one leaked secret (for example from a Drive URL signing incident) could also be used to forge plan tokens, so treat the fallback as temporary.
- **Rotation.** Plan tokens live 15 minutes. Changing the secret only invalidates previews that are open right now; users just press "Check for changes" again. Nothing stored is affected.
- **Switching from the fallback.** Add the new variable and redeploy. No migration is needed.

## 3. Other secrets

| Secret | How to rotate |
|---|---|
| `GOOGLE_OAUTH_STATE_SECRET` | One secret for every Google connect flow (the old `GOOGLE_WORKSPACE_OAUTH_STATE_SECRET` is read when it is unset). Generate a new random value, redeploy. Only connect flows in progress (10 minutes) fail. |
| Firebase Admin key (`FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_EMAIL`) | Google Cloud Console → IAM → Service accounts → create a new key → update the env vars → redeploy → confirm API routes work → **delete the old key**. |
| Google OAuth client secret (`GOOGLE_CLIENT_SECRET`) | The one "Study Lamp Google Client" serves Drive, Calendar and Tasks. Cloud Console → Credentials → OAuth client → add a new secret → update env → redeploy → disable the old secret. Existing refresh tokens keep working. If you still use the legacy names (`GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_WORKSPACE_CLIENT_SECRET`), update every one that holds the old value. |
| Facebook app secret | The current code does not read `FACEBOOK_APP_SECRET`. If it is in your env files, remove it. If you ever use it, reset it in Meta for Developers → App settings → Basic. |
| `FACEBOOK_PAGE_ACCESS_TOKEN` | Generate a new Page token in Meta for Developers, update env, redeploy, revoke the old token. |
| `YOUTUBE_API_KEY` (server) | Create a new key, restrict it to **YouTube Data API v3**, update env, redeploy, delete the old key. |
| `NEXT_PUBLIC_GOOGLE_PICKER_API_KEY` (public) | Public by design, so restrict it: HTTP referrers = your production/preview domains, API restriction = **Google Picker API** (and Drive API if required). |
| `NEXT_PUBLIC_FIREBASE_API_KEY` (public) | Not a secret, but restrict by HTTP referrer in Cloud Console. Security comes from `firestore.rules`. |

## 4. Google OAuth nonce cookie

`sl_google_nonce` is set by `/api/google/auth/state`: `httpOnly`, `secure`, `SameSite=Lax`, path `/api/google/auth`, 10-minute lifetime. The callback (`/api/google/auth/callback`, used for Drive, Calendar and Tasks) must receive the same nonce that is embedded in the signed `state`; this prevents a stolen or replayed `state` from linking someone else's Google account. The `state` is signed with `GOOGLE_OAUTH_STATE_SECRET` (HMAC-SHA256, `workspace.v1|` prefix, 10-minute expiry). The old `sl_drive_nonce` cookie and `/api/drive/auth/*` routes were removed in G7.

## 5. Rate limiting caveat

`checkRateLimit` (`src/lib/server/rateLimit.ts`) stores counters in each serverless instance's memory. The effective limit is roughly `limit × running instances`, and counters reset on cold start. It stops casual abuse, not a determined attacker. Use a shared store (for example Upstash Redis) if you need a hard global limit.

## 6. Content-Security-Policy

`next.config.js` sends the CSP as **Report-Only** until `CSP_MODE=enforce` is set at build time. See `docs/deploy.md` for the switch-over checklist.

## 6b. PWA service worker

`public/sw.js` loads its single source of truth routing rules from `public/sw-routing.js` (unit-tested in `src/lib/swRouting.test.ts`). Cache names are automatically versioned per build (`sl-<buildId>-static`, `sl-<buildId>-shell`, `sl-<buildId>-rsc`, `sl-wasm-<buildId>`), with two unversioned buckets (`sl-img` capped at 300 entries, and `sl-pin-v1` for user-pinned/recent Study Material files).

| Request class | Pattern | Strategy | Notes |
|---|---|---|---|
| `static` | `/_next/static/*`, `/icons/*`, `/fonts/*`, font files | Cache-first | Versioned cache `sl-<v>-static` |
| `wasm` | `/wasm/*` | Cache-first | Versioned cache `sl-wasm-<v>` |
| `image` | `/_next/image?...` | Stale-while-revalidate | `sl-img`, capped at 300, status 200 only |
| `rsc` | `GET` with `RSC: 1` or `?_rsc=` | Network-first (3 s) → cache | `sl-<v>-rsc`, capped at 80 |
| `navigation` | `mode === "navigate"` | Network-first (4 s, raced with `preloadResponse`) → cache → dynamic shell → `/offline` | `sl-<v>-shell`, capped at 80; static-section ignore-search matching, protected sidebar + `__shell` keys never trimmed, dynamic section routing only (`/notes`, `/study-materials/__shell`, `/video/__shell`, `/playlists/__shell`, never cross `[id]`) |
| `null` | `/api/*`, `/__/auth*`, Firebase, Google, non-GET, cross-origin | Untouched | Never cached or intercepted |

Responses that are opaque, non-200, or include `Set-Cookie` are never cached. Signed Drive URLs are never written to IndexedDB or Cache Storage (pinned files are keyed by `https://<origin>/__pin/<docId>/<rev>`).

**Device storage and wipe policy.** On sign-out (unless "Keep offline data after sign-out" is enabled in Settings → General → Offline, and always guarded when unsynced local writes exist in Firestore/outbox/localBlobs/drafts) or whenever a different account signs in on the same browser, `wipeDeviceData()` clears the outbox (`study-lamp-outbox`), note key cache, local blobs (`study-lamp-blobs`), encrypted note drafts DB (`study-lamp-note-drafts`, including `deviceKeys` and `offlineSecrets`), pinned files (`sl-pin-v1` + `study-lamp-pins`), shell/RSC/image SW caches, cached profile/UI keys (`sl.unsyncedIds`, `sl.aiLanguage.*`), and Firestore IndexedDB persistence. Cross-tab notifications use `BroadcastChannel("sl-state")` with ID/flag-only events (zero plaintext content or tokens). Offline Notes search (`filterActiveNotesForSearch`) filters locally decrypted titles/tags on cached copies without network requests. **Shared-device mode** switches Firestore to `memoryLocalCache()` at boot and disables persistent outbox and pins.

PWA sign-in uses popup in normal browser tabs and redirect in a detected standalone window; `getRedirectResult(auth)` surfaces redirect errors consistently. Cached profiles (`sl.profile.<uid>`) omit email and never grant admin access.

## 6c. Google preview viewer (viewer choice)

The optional Drive / Docs / Sheets preview shows a file inside the person's **own browser session** (an iframe of `drive.google.com` or `docs.google.com`). Study Lamp never sends a signed Study Lamp URL to any Google viewer service and never uses `docs.google.com/viewer?url=`; the preview URLs are built only from a validated Drive file id (a test enforces this). Only `drive.google.com` and `docs.google.com` are in the CSP `frame-src`.

## 7. If secrets leaked

1. **Rotate first**, in this order: Firebase Admin key, `AI_CONNECTION_ENCRYPTION_KEY` (section 1), `NOTES_ENCRYPTION_KEY` (section 2d; keep `_PREVIOUS` until `scripts/rewrapNoteKeys.ts --write` has run), `DRIVE_URL_SIGNING_SECRET`, `GOOGLE_SYNC_SIGNING_SECRET`, `GOOGLE_DRIVE_OAUTH_STATE_SECRET`, `GOOGLE_WORKSPACE_OAUTH_STATE_SECRET`, Google OAuth client secrets, API keys/tokens (YouTube, Facebook).
2. If encrypted credentials or the encryption key could have leaked: ask users to remove and re-add AI keys, and revoke Drive access at https://myaccount.google.com/permissions (delete the app's `driveConnections` and `googleConnections` docs if needed).
3. Review Firestore usage (Console → Usage) and Cloud Audit Logs for unusual reads or writes; check AI provider dashboards for unexpected spend.
4. Remove the leaked file from git **history** (for example `git filter-repo`), not just the latest commit. Rotating is still required, because the old values stay valid until you change them.
5. Confirm `.gitignore` covers `.env*` (except `.env.example`).


## 2c. Plan tokens, one-time use and server-only data (Google sync)

- **Signing.** A plan token is `base64url(payload).HMAC`, signed over the prefix `sync-plan.v1|` with
  `GOOGLE_SYNC_SIGNING_SECRET` (fallback `DRIVE_URL_SIGNING_SECRET`). The payload holds the user id, a scope
  (`calendar`, `tasks`, `docs_append`, `sheets_append`, `remove`), the item ids with fingerprints, an expiry (15 min)
  and a random `jti`. A token for one user or scope is rejected for another.
- **One-time.** Apply claims the `jti` in a Firestore transaction (`googleUsedTokens/{jti}`) before any write; a second
  use returns 409. Spent docs are pruned after they expire.
- **Re-check at apply.** Apply re-reads current data, recomputes the plan and compares each item's fingerprint; a
  changed item is reported as stale and not written. Content sent to Google is built on the server.
- **Removal** additionally needs the exact `confirmCount`; a mismatch returns 409 with the fresh count and writes nothing.
  Only ids from the user's own mapping docs, for one connection and its stored calendar/list, can be deleted.
- **Server-only collections** (client read/write denied): `googleConnections`, `googleSync`, `googleSyncLog`,
  `googleIgnored`, `googleUsedTokens`.

## 2d. Note encryption (`NOTES_ENCRYPTION_KEY`, D45/D51)

Note is defense in depth, not zero-knowledge. The browser encrypts note text before it reaches Firebase, and the server that holds the master key can unwrap the per-user data key. Whoever controls the deployment environment can read notes; a database dump alone cannot.

**What is encrypted (AES-256-GCM, WebCrypto, in the browser):**

| Data | Firestore location | Envelope |
|---|---|---|
| Title, tags, excerpt | `users/{uid}/notePages/{pageId}` (`titleCiphertext`, `tagsCiphertext`, `excerptCiphertext`) | `n1.<keyId>.<iv>.<ct>` |
| Body (Tiptap JSON, gzip first) | `users/{uid}/notePageBodies/{pageId}` inline, or the encrypted Drive blob | `n1.<keyId>.<iv>.<ct>` |
| Template name and content | `users/{uid}/noteTemplates/{id}` | `n1.<keyId>.<iv>.<ct>` |

AAD binds each value to its owner, page and field: `${uid}|${pageId}|${field}`, where field is `m:title`, `m:tags`, `m:excerpt`, `b` or `tpl` (`m` is the legacy shared metadata AAD and is still read). Moving a ciphertext to another page or field fails authentication.

**What stays plaintext (structure only):** page ids, `parentId`, `order`, `depth`, status (`active`/`archived`/`trashed`), `rev`, `createdAt`/`updatedAt`/`deletedAt`, `isFavorite`, body pointer/`bodyRef`, byte sizes, key ids and the fact that a page exists. Firestore rules are owner-only (admins cannot read Note). Nothing logs titles, text or keys.

**Key handling.** `users/{uid}/noteKeys/main` stores a random 32-byte data key wrapped with an HKDF-SHA256 KEK derived from `NOTES_ENCRYPTION_KEY` (info `notes-kek-v1`, fixed zero salt). `GET /api/notes/key` returns the unwrapped key only to its signed-in owner, with `Cache-Control: no-store`; the browser keeps the imported CryptoKey in memory and drops it on sign-out. For offline use, the data key is additionally wrapped with a per-device, non-extractable WebCrypto key kept in IndexedDB. The first server request uses Firestore `create()`, so two tabs or two hosts cannot create two different data keys.

**Rotation.** Set the new value in `NOTES_ENCRYPTION_KEY` and the old one in `NOTES_ENCRYPTION_KEY_PREVIOUS` on **both** Vercel and Hostinger (same pair), redeploy/restart, then run:

```bash
npx tsx --env-file=.env.local scripts/rewrapNoteKeys.ts          # dry run: counts only
npx tsx --env-file=.env.local scripts/rewrapNoteKeys.ts --write  # re-wrap the data keys
```

The script unwraps each `noteKeys/main` with the previous KEK and re-wraps it with the current one; the data key and every note ciphertext stay unchanged. Reads also auto-rewrap on first use while `_PREVIOUS` is set. After every key is re-wrapped, remove `_PREVIOUS` and redeploy/restart. Losing both the current and previous master keys makes the encrypted cloud copies unrecoverable; keep an offline copy of the current key.

**D45 size limits (stored bytes, i.e. gzip + encrypted, per D55):** ≤ 16 KB stays inline; 16–20 KB stays inline with a hint; above 20 KB follows the user's choice (ask, Drive, or keep in Firebase while ≤ 50,000 stored bytes and ≤ 60,000 JSON characters); above 5 MB the page is refused and the user is told to split it. See `src/lib/notes/pageStorage.ts`.

**D51 large pages in Google Drive.** The body written to the `page` blob is the same encrypted envelope as the inline copy, in the user's own "Study Lamp data" folder. It is **not** plaintext JSON: Google Drive search cannot read it, and losing the master key loses the Drive copy too. The Firestore body document keeps only a pointer (`kind: "drive"`, key, version, bytes, rev). If Drive is disconnected, an existing Drive page opens read-only/local-only until it is reconnected; it never silently falls back to an unencrypted copy.

**Encrypted offline copies.** Unsaved drafts and cached note bodies are AES-GCM encrypted with the per-device key before being stored in IndexedDB. The device key and wrapped note key are also in that browser's local IndexedDB; this protects stored records from casual inspection but is not a defense against a compromised browser profile or app origin. Firestore's persistent cache stores encrypted note fields and bodies, while bookmark fields are plaintext in the local browser cache. Offline data is per device, is not a backup, and may be removed by clearing site data or browser storage eviction. A device must load notes and bookmarks online before they are available offline.

**Reading mode, appearance and colour sanitization (v11.3–v11.4).** Reading mode, the on-page outline, the reading font scale and the
word/character counts are view state only: nothing is written to Firestore. The last reading choice for a
device is `localStorage["sl:note-reading"]` and never leaves the browser. Note background, text width and
body font are cross-device UI preferences in `users/{uid}.generalPrefs`; they contain only palette/font
keys, never note text. Text colours, highlights, table/cell borders and cell backgrounds use CSS token
values (`var(--note-c-*)`, `var(--note-h-*)`) or validated `#rgb`/`#rrggbb`/`rgb()`/`rgba()` values: every
colour passes `sanitizeNoteColor` (`src/lib/notes/noteColors.ts`), an allow-list enforced on paste, load
and render so no unvalidated user string ever reaches an inline `style` attribute (named colours such as
`red` and `hsl(...)` are dropped on paste). Recent custom colours (`sl:note-recent-colors:text` and
`sl:note-recent-colors:highlight`) are stored only in `localStorage` in this browser and are never sent
to Firebase. New note content is still encrypted exactly as above; reading mode does not change the
encryption path.

## 2e. Personal videos, playlists and explicit sharing

A personal video or playlist under `users/{uid}/personalPlaylists/**` is **owner-only**. This is not a visibility setting: there is no public, unlisted or private flag, and even an admin account is denied another user's personal subtree by `firestore.rules`. Serving a personal item to anyone else requires an explicit share. Notes sharing (`noteShares`) and Study Materials are separate systems and are not covered by this model; the admin Suggested library's `playlists.visibility` (`shared` / `archived`) is also unrelated.

**Share documents.** There is at most one share per `(ownerUid, entityType, entityId)` at `shares/{token}` (32-character random token). A share exists only while the item is shared: cancelling deletes the share and its recipients; there is no `revokedAt`, `visibility` or `approvalStatus`.

- `shares/{token}` stores the owner, entity identity and a snapshot of the shared content (`title`, `description`, `thumbnailUrl`, `categoryName`, and for a video `videoUrl`/`platform`, or for a playlist `videos` up to 500 entries). It also stores `linkEnabled`, `linkExpiresAt`, `peopleCount` (0–20) and timestamps. Recipient emails are not stored on this document.
- `shares/{token}/recipients/{email}` uses the lowercased email as the document id and stores `email`, `ownerUid`, `token`, `entityType`, `status` (`pending` / `accepted` / `declined`) and `addedAt`. This is why inviting someone before they register works and why `/api/find-user` (an account-probing lookup) was removed.
- A playlist share's video snapshot may exceed the usual 20 KB per-document target. This is the one documented exception: the array is capped at 500 entries by rules and by the client, and the whole document must stay under Firestore's 1 MiB limit.

**Who can read a share.**

| Viewer | Allowed when |
| --- | --- |
| Owner (`auth.uid == ownerUid`) | Always, including while editing or after the link expires. |
| Anyone signed in or signed out | `linkEnabled == true` and `linkExpiresAt` is null or in the future. |
| Invited person | Signed in with a verified email and `shares/{token}/recipients/{lowercased email}` exists. |
| Everyone else, admins included | Never. |

`firestore.rules` enforces this directly: `shares` reads require ownership, a live link, or a recipient document for the verified email; `shares` lists are owner-only (`ownerUid == uid`); creates require an active user, `ownerUid == auth.uid`, an existing target under that user's own personal tree, a valid field shape, `videos.size() <= 500` and `peopleCount` 0–20; updates are owner-only and keep `ownerUid`, `entityType` and `entityId` immutable; deletes are owner-only. Recipients can read their own document, can update only their own `status`, cannot read the list of other recipients, and can be created/deleted only by the share owner. The collection-group query on `recipients` is readable only for rows whose `email` equals the caller's verified, lowercased email.

**Link and recipient lifecycle.** Turning the link off while people remain does **not** edit the existing share in place: in one batch it copies the share and its recipients to a new token with `linkEnabled: false`, keeping statuses, and deletes the old documents, so the old link stays dead even if a link is turned on later. Removing the last person when the link is off, or turning the link off with no people, deletes the share. Removing a person while a live link remains warns the owner ("They can still open it with the link.") and offers to turn the link off as well. Stopping sharing deletes every recipient and the share in one batch. Link expiry applies to the link only; listed people keep access after the link expires. Copies a recipient already added to their own playlists are their own documents and stay with them. Viewers read the share snapshot, never the owner's personal path.

**Keeping copies current.** Content mutations (add, bulk add, edit, rename, reorder, sort mode, move, remove, bulk remove, thumbnail refresh, duration backfill) call `syncShare` from the data layer after committing. `syncShare` rebuilds the playlist and shared-video snapshots and writes only changed documents; personal progress, favorite, watch-later and priority are never copied. Deleting a playlist cancels its share and its videos' shares; deleting a video cancels that video's share; moving a video creates a new share/recipient copy for the new video id and deletes the old one. Server-side writes (Drive import) are caught when the owner next opens the playlist. If a content write committed but the shared copy failed to update, the UI shows "Shared copy not updated" with Retry rather than reporting success silently.

**Viewer and privacy notes.** The share viewer reads from the server (not cache-first) with a timeout and distinguishes permission-denied from network errors; a signed-out visitor to a people-only share sees "Sign in to open" and returns to the same URL after signing in. The share document contains no email addresses; only the owner's recipient list does. Copies added from a shared playlist are copied into the recipient's own private playlist. Sharing a Google Drive video never changes Drive permissions: recipients also need access to the file in Google Drive, and the dialog warns about this. `firestore.indexes.json` must deploy the `recipients` collection-group index on `email`; old `shares` documents were deleted manually before the new rules deployed (no migration).

## Blob-store allowlist (D15, updated by roadmap P5/P6 and v11.2)

- Kinds: `annotations`, `doctext`, `transcript`, `backup`, `summary`, `note`, `page`. File names must match `^(annotations|doctext|transcript|backup|summary|note|page)-[A-Za-z0-9_-]{1,80}\.json$`, parent = the stored "Study Lamp data" folder id, size caps per kind (summary/note 1 MB, `page` 5 MB).
- `summary`/`note` were added in P5 so text over 20 KB can leave Firestore; `page` was added for encrypted Note bodies (D51). The allowlist is otherwise unchanged.
- Cleanup (P6) runs only through `/api/storage/*`, requires `confirm: true`, deletes at most 400 documents per call and never touches Drive files.
