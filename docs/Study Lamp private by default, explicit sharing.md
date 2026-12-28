# Study Lamp: private by default, explicit sharing

Implementation prompt for a coding agent · based on the uploaded source, read but not run · 28 December 2026

Paste **Context and rules** once per session, then one step at a time (S0 to S6).

## Decisions to confirm before you start

These are my choices where your request did not say. Change any line you disagree with.

1. There is no public, unlisted or private setting. Every user video and playlist is owner-only unless a share exists.
2. Admins also lose access to users’ personal videos and playlists. Today the rules and the `?owner=` screens let them in.
3. Two ways to share, usable together: **specific people** (by email, sign-in required) and **anyone with the link** (no sign-in).
4. Accept / Decline stays, so the owner can see each person’s status.
5. Link expiry stays and applies to the link only.
6. “Firestore data is not necessary” means no migration: old `shares` documents are deleted.
7. Out of scope: notes sharing, Study Materials, and the admin Suggested library (its `shared` / `archived` field is a different thing).

## What the code does today

| Finding | Where | Effect |
| --- | --- | --- |
| A recipient’s update rule limits neither the changed fields nor revoked shares | `firestore.rules`, `match /shares` | **Security hole:** a recipient can un-revoke a share or rewrite its content |
| Sharing to a person first rewrites the link share as `private` | `handleSharePlaylistToUser` | The working link is silently turned off |
| Every write clears `revokedAt`, and opening the dialog writes | `createOrUpdatePlaylistShare` | A cancelled share can come back to life |
| Each person gets a separate copy that is never refreshed | `createDirectedShare` | Removed videos stay visible to them |
| Deleting a playlist or video leaves its shares | `personalPlaylists.ts` | Deleted content stays shared |
| An unregistered email gets `recipientUid: null` | `createDirectedShare` | That person can never open it |
| No page passes `onShare`, and `createOrUpdateVideoShare` has no caller | `VideoGrid`, `shares.ts` | A single video cannot be shared |
| The badge exists only on the playlist detail page | `playlists/[playlistId]/page.tsx` | Lists do not show what is shared |
| The share page reads cache first and has no error handling | `share/[type]/[token]/page.tsx` | Stale content after cancel, or an endless skeleton |

## Context and rules (paste once per session)

```
Project: Study Lamp. Next.js 14 App Router, Firebase Auth + Firestore on the free Spark plan, Tailwind,
Radix, sonner. Source in src/.

Goal: a user's videos and playlists are visible only to that user. The only way anyone else sees one is an
explicit share. A shared item is badged, the owner sees who it is shared with, and can cancel.

Rules:
1. Read every file under "Read first" before editing. Never invent paths or APIs.
2. Smallest change that does the task. No unrelated refactors.
3. Access is enforced in firestore.rules. Hiding a button is not security.
4. No client SDK in src/app/api or src/lib/server. No new `as any` or `catch (e: any)`.
5. Every list query has limit(). No per-card queries (no N+1).
6. A failed write is never shown as success.
7. Existing share data is disposable. Write no migration and no backward-compatibility branches.
8. Run npx tsc --noEmit, npm run lint, npm test. Report real output and what you could not check.
9. Finish with: files changed by folder path, manual test steps, read/write cost, open doubts.
```

## Target design

The rule: **a share document exists only while the item is shared.** Cancelling deletes it, so there is no `revokedAt`, `visibility` or `approvalStatus`.

```
shares/{token}                      one per shared item; token = 32 random characters
  ownerUid, ownerName
  entityType: 'video' | 'playlist'
  entityId, playlistId              playlistId = parent playlist of a video, or the playlist itself
  linkEnabled: boolean
  linkExpiresAt: timestamp | null
  peopleCount: 0..20
  title, description, thumbnailUrl, categoryName
  videoUrl, platform                video shares
  videos: [...]                     playlist shares, max 500
  createdAt, updatedAt

shares/{token}/recipients/{email}   email lowercased and used as the id
  email, ownerUid, token, entityType
  status: 'pending' | 'accepted' | 'declined'
  addedAt
```

Why this shape:

- Recipient emails live in a subcollection, so someone opening the link can never read who else has it.
- Access is by verified email, so inviting someone before they register works. `/api/find-user` is no longer needed, which also removes a way to probe who has an account.
- Viewers read a copy (snapshot), never the owner’s own path. The copy must be kept in sync (S3).
- A large playlist copy can exceed the project’s 20 KB per document target. Accept this as one documented exception, capped at 500 videos and under 1 MiB.

| Who | Can read the share when |
| --- | --- |
| Owner | always |
| Invited person, verified email | their recipient document exists |
| Anyone, signed in or not | `linkEnabled` is true and the link has not expired |
| Everyone else, admins included | never |

## S0: Clear old data (manual)

Delete the `shares` collection in the Firebase console just before deploying the new rules. Old `visibility` fields on playlists can stay; nothing will read them. Leave `noteShares` alone.

## S1: Remove public/private and admin access

```
Read first: types/index.ts, lib/firestore/personalPlaylists.ts, lib/server/driveImport.ts,
components/video/QuickAddVideoDialog.tsx, QuickAddPlaylistDialog.tsx, app/playlists/**,
app/admin/users/[userId]/page.tsx, app/admin/dashboard/page.tsx, firestore.rules.

1. Delete PersonalPlaylistVisibility, the visibility field, and the visibility parameter of
   createPersonalPlaylist and renamePersonalPlaylist. Update every caller, including driveImport.ts.
2. Rules: under users/{uid}/personalPlaylists (and videos, quiz) use isSelf(uid) only. Remove isAdmin().
3. Remove the ?owner= browsing mode (playlists list, detail, watch page, PlaylistSidebar,
   PlaylistStackCard ownerQuery) and the personal-playlist section of the admin user page. Search for any
   other admin read of personalPlaylists and remove it.
4. Check that server routes using the Admin SDK never accept another user's id for personal content.
   api/ai/quiz/generate already rejects ownerId !== uid; keep that.
5. Remove wording such as "Only you and app admins can see these".
Done when: searching for PersonalPlaylistVisibility and "?owner=" finds nothing, and an admin account
gets permission-denied on another user's playlist.
```

## S2: New share model and rules

```
Read first: lib/sharing.ts, lib/firestore/shares.ts, lib/shareSummary.ts and tests, lib/shareAccess.test.ts,
firestore.rules (match /shares, and match /noteShares for the verified-email check), firestore.indexes.json.

1. Replace the share types and data layer. API:
     getMyShare(uid, type, entityId)
     enableLink(item) / disableLink(share) / setLinkExpiry(share, option)
     addPerson(item, email) / removePerson(share, email)
     cancelShare(share)
     listMyShares(uid)                       where ownerUid == uid, limit 200
     listSharedWithMe(email)                 collectionGroup('recipients') where email == mine, limit 50
     respond(share, 'accepted' | 'declined')
2. Invariants:
   - At most one share per (owner, type, entityId). Reuse the existing one.
   - enableLink and addPerson never change each other's state.
   - No link and no people left: delete the share.
   - disableLink while people remain: in one batch, move the share and recipients to a NEW token, keeping
     their status, so the old link stays dead even if a link is enabled again later.
   - cancelShare deletes recipients and share in one batch (Firestore does not cascade).
   - Validate the email, lowercase it, refuse the owner's own, max 20 people.
3. Rules:
   - shares get: owner, or link live, or exists(recipients/<my verified email, lowercased>).
   - shares list: owner only.
   - shares create: signed-in active user, ownerUid == auth.uid, the playlist (and video) exists under
     that user, videos.size() <= 500, peopleCount 0..20.
   - shares update: owner only; ownerUid, entityType and entityId unchanged.
   - recipients create: owner of the parent (use getAfter for batches).
   - recipients update: only that verified email, and affectedKeys() hasOnly(['status']).
   - recipients read and delete: the owner; read also by that email.
   - collection group: match /{path=**}/recipients/{id}, read if resource.data.email == my verified email.
4. Add the collection-group index for recipients.email.
5. Delete revokedAt/visibility helpers, ShareVisibility, SHARE_VISIBILITIES, PlaylistShare and
   api/find-user (confirm it has no other caller first).
6. Tests: every row of the access table; a recipient cannot change content, emails or another person's
   status; a removed person and a cancelled or expired link are denied. Use the Firestore emulator for
   rules if it can run; otherwise say the rules are untested.
```

## S3: Keep shared copies in step

```
Read first: lib/firestore/personalPlaylists.ts (all write functions), lib/server/driveImport.ts,
recomputePlaylistSummary and its caller in the playlist page.

1. One function, syncShare(ownerUid, playlistId): rebuilds the copy for the playlist share and for any
   shared video in that playlist. It writes only when the content changed.
2. Call it from the data layer, not from pages, after add, bulk add, edit, rename, reorder, sort, move,
   remove and bulk remove. Progress, favorite, watch-later and priority are personal: never copy them.
3. Deleting a playlist cancels its share and the shares of its videos. Removing a video cancels its share.
4. Moving a video creates a new document id: move its share to the new entityId and playlistId.
5. Writes that happen on the server (Drive import) are caught by running syncShare when the owner next
   opens the playlist.
6. A failed sync shows "Shared copy not updated" with Retry. It never fails silently, because a removed
   video would stay visible.
Cost: no extra reads for unshared playlists beyond the already loaded share list.
```

## S4: Share dialog, badges and cancel

```
Read first: components/share/ShareDialog.tsx, components/playlist/PlaylistStackCard.tsx,
components/video/VideoCard.tsx, VideoGrid.tsx, PlaylistVideoRow.tsx, VideoActionsBar.tsx,
app/playlists/page.tsx, app/playlists/[playlistId]/page.tsx, its [videoId] page, app/library/page.tsx,
app/dashboard/page.tsx.

1. A useMyShares() provider: one listMyShares query per session, updated after every share action,
   looked up by type:id. No query per card.
2. One <SharedBadge/> with a Share2 icon and text, never colour alone: "Link", "3 people", "Link + 3",
   each prefixed "Shared". Show it on playlist cards (grid and list), playlist header, video rows and
   cards, and both watch pages of your own items. A video inside a shared playlist shows
   "In shared playlist". An expired link with no people is not "Shared".
3. Clicking the badge opens the dialog. The click must not also open the card.
4. Add Share to video rows, video cards and the watch page, for your own videos only.
5. Move all share logic out of the playlist page into one self-contained ShareDialog that takes the item.
   Opening it writes NOTHING.
   - People with access: email, Pending / Accepted / Declined, Remove. Add by email.
   - Anyone with the link: switch (off by default), Copy, Expiry. State: "We can't show who opens a link."
   - Stop sharing (all): confirmation that names how many people and whether a link is on.
   - Removing a person while the link is on warns: "They can still open it with the link." Offer to turn
     the link off too.
   - Say that copies someone already added to their own playlists stay with them.
   - After adding a person: "No email is sent. They'll see it under Shared."
6. Drive-file videos: warn that recipients also need access to the file in Google Drive. Never change
   Drive permissions.
7. Works at 360 px, by keyboard and with a screen reader; busy and error states on each action.
```

## S5: Shared page, share viewer, library

```
Read first: app/shared/page.tsx, app/share/[type]/[token]/page.tsx, app/library/page.tsx.

1. Shared page tabs: Shared by me (one card per item, badge, Manage, Stop sharing), Shared with me
   (accepted), Needs approval, Notes (unchanged). Remove the "All" tab, "Shared N times" and visibility text.
2. Share viewer: read from the server, not cache first. Handle permission-denied and network errors
   separately; no endless skeleton. No Public/Private badge. A signed-out visitor to a people-only share
   sees "Sign in to open" and returns to the same URL after sign-in.
3. Declining hides the item from your lists. Library shows accepted items only, and a cancelled item
   disappears on the next load, including from the offline cache.
```

## S6: Tests and docs

```
Update docs/security.md and docs/firestore-budget.md. Remove dead code and tests for the old model.
Run tsc, lint, tests and report real output.
```

## Acceptance test

Use three accounts: owner A, person B, admin C, plus a signed-out window.

1. A creates a playlist. B, C and the signed-out window cannot open it by any URL.
2. A invites B. A sees “Shared · 1 person” and Pending. B accepts; A sees Accepted.
3. A turns the link on. The signed-out window can open it and sees no email addresses.
4. A removes a video. It disappears for B and for the link.
5. A turns the link off. The old URL fails when signed out; B still has access.
6. A shares a single video, then deletes it. The share is gone.
7. A presses Stop sharing. The badge goes and B loses access after a reload.
8. A invites an email with no account, then registers it and verifies. The item appears under Needs approval.
9. From the browser console, B tries to edit the share document. It is denied.
