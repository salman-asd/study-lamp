# Study Lamp v16: Notes offline safety, speed, toolbar, sharing

Based on `salman-asd/study-lamp`, branch `dev`, commit `b80ef28` (2026-12-21).

**What was checked**
- I read the code for notes, offline, PWA, sharing and the Saved page.
- Tests in a scratch copy: 1706 of 1709 pass. The 3 failing files, and the type errors, come from the `xlsx` package, which I left out because its download host is blocked here.
- The header flicker was reproduced in Chromium on a small mock of the editor layout, using your `headerCollapse` logic.
- **Not done:** running the real app, Firebase, a phone, or the Firestore emulator. Items marked **(verify)** need one of these.

I read "pwd" as **PWA**.

---

## 1. Order of work

| Step | What | Why this order | Size |
|---|---|---|---|
| N1 | Never lose offline edits; send them automatically | Data loss | L |
| N2 | Stop the toolbar flicker | Daily annoyance, small change | S |
| N3 | Page colour on active menu items; remove video moments from Saved | Quick wins | S |
| N4 | Faster note loading | Felt on every visit | M |
| N5 | Offline choice and PWA polish | Builds on N1 | M |
| N6 | Movable and docked toolbar | Needs real phone testing | M |
| N7 | Share notes with users and non-users | New feature, needs new rules | L |

---

## 2. Your offline questions: what happens today

**Is title and hierarchy loaded first?** Yes, already. One query loads every page's encrypted title, tags, excerpt, parent and order. The note body loads only when you open the note.

**Who decides which notes work offline?** Both the app and you:
- Automatically: the 30 most recently saved or loaded notes are kept, encrypted, on the device.
- Per note: "Keep on this device".
- All notes: "Make all notes available offline" in Settings.
- Exception: in shared-device mode the Firestore cache is memory only, so the note list does not survive a restart.

**Internet drops while writing: can you continue?** Yes. A draft is written to encrypted device storage about 0.6 s after you stop typing. The status shows offline and retries every 5 s.

**Is it saved to Firestore when the connection returns?** **Only if that note is still open.** If you switched notes or closed the app, the draft stays on the device and is sent only when you open that note again. It can also be lost:

| # | Problem (from reading the code) | Result | Where |
|---|---|---|---|
| 1 | On reopen, a draft is used only if it is newer than the page's `updatedAt`. Rename, tag, favourite or move also change `updatedAt`. | Type offline, then rename the note: the typed text is discarded on reopen. | `PageEditor.tsx` (`draftFresh`), `data.ts` |
| 2 | No background sender for drafts | Edits sit on one device, other devices never see them | only `PageEditor` calls `loadDraft` |
| 3 | Drafts older than 30 days are deleted, sent or not | Long offline edits disappear | `clearStaleDraft` |
| 4 | Unsynced markers are cleared when Firestore has no queued writes, but drafts are not Firestore writes | The app can say synced while text is unsent | `offlineWrite.ts`, `syncIds.ts` |
| 5 | On weak Wi-Fi (browser says online), the body save waits with no time limit | Status can stay on "Saving…" and block later saves | `saveBody`, called without `queueOffline` |

---

## STEP N1: Never lose offline edits

1. **Store the base revision in the draft:** `{ pageId, content, baseRev, savedAt }`. Decide "is this draft unsent?" by revision and content, never by `updatedAt`.
2. **New `src/lib/notes/draftSync.ts`:** run on app start, on reconnect (the existing connectivity state, not only `navigator.onLine`) and when the app becomes visible. For each draft, under a Web Lock per page:
   - server `rev` equals `baseRev`: save, then delete the draft;
   - server `rev` is higher and content differs: create "Title (offline copy)", delete the draft only after the copy is saved, and tell the user;
   - page is trashed or gone: keep the draft and offer "Restore as new note";
   - large note stored in Drive and Drive unreachable: keep and retry.
3. **Delete a draft only after the server confirms.** Remove the 30-day deletion for unsent drafts.
4. **Time limit on saves:** after 5 s, treat the save as not confirmed, keep the draft, show "Saved on this device".
5. **Honest status**, three states only: `Saved` / `Saved on this device, will sync` / `Needs your attention`. The sync chip counts unsent drafts.

**Tests:** pure decision function `decideDraft(baseRev, serverRev, same, pageStatus)`; a rename after an offline edit keeps the text; a draft 40 days old is kept; a save that never resolves ends as "on this device".

**Done when:** offline, edit note A, switch to B, rename A, close the app, go online, open the app without opening A. A's text is on a second device.

---

## STEP N2: Toolbar flicker

**Likely cause.** The header collapses while you scroll (`compactHeader`). It sits above the toolbar, outside the scroll area. Collapsing it moves the toolbar and makes the scroll area taller, which changes the scroll position, which opens the header again.

In the mock, **one scroll to the bottom toggled the header 4 times**. The bottom of the note is where you usually type.

**Fix**
- Put the header **inside** the scroll container, above the toolbar. It then scrolls away naturally.
- Keep the toolbar `sticky top-0` in the same container.
- Delete `compactHeader`, `nextCompactState` and its test. No JavaScript is needed.

**Done when:** scrolling and typing at the end of short and long notes causes no jump, on desktop and phone **(verify)**. If any flicker remains, record a short video; it is then a second cause.

---

## STEP N3: Two quick changes

### Active menu items use the page colour
Both active states follow the note page colour: the selected note in the Notes page list **and** the active item in the main app menu. The colour is one global preference (`prefs.noteBg`), so the main menu uses it on **every page**, not only in Notes.

**Shared CSS**
- In `note-editor.css`, define `--note-bg` on `[data-note-bg="..."]` (all 7 colours, including `paper`, light and dark), so it works outside `.note-surface` too.
- Add one class, for example `.nav-active`: `background: hsl(var(--note-bg))`, normal text colour (`text-foreground`), medium weight, and a 3 px primary bar on the left.

**Main menu (`Sidebar.tsx`)**
- Set `data-note-bg={prefs.noteBg}` on the sidebar root, for both the desktop sidebar and the mobile drawer.
- Replace `bg-primary text-primary-foreground` with `.nav-active` in all three places: `SidebarLink`, and the two Settings buttons (collapsed and expanded).
- Colour the active icon `text-primary`.

**Notes page list (`PageTree.tsx`)**
- Set the same attribute on the Notes workspace root.
- Replace `bg-primary/20 text-primary` on the selected row with `.nav-active`.

**Visibility**
- The paper colours are very close to the sidebar background (white in light mode, 2 points of lightness apart from Paper in dark mode). Give both menus a slightly muted background (`bg-muted/40`); the left bar keeps the active item clear even with Plain.
- Check all 7 colours in light and dark, with the sidebar open, collapsed and in the mobile drawer.
- Changing the colour in Appearance must update both menus at once.

### Remove video moments from Saved
- `src/app/saved/page.tsx`: remove the tabs, the moments query and `useAllVideos`. The page shows Links only. Update the description text.
- Delete `src/components/saved/VideoMomentsTab.tsx`.
- **Keep** `components/video/VideoMomentsTab.tsx`, the hook and the data. Moments stay on the watch pages.
- Trade-off: there is no longer one list of all your moments across videos.

---

## STEP N4: Faster note loading

Nothing was measured, so first add `performance.mark` for: list received, key ready, titles shown, body shown. Test on a slow 4G profile.

| Change | Reason |
|---|---|
| **Use the device-cached note key first**, refresh it in the background. Refetch if a decrypt fails. | Today, when online, titles wait for `/api/notes/key` before they can be decrypted. This is likely the biggest delay, especially on a cold server. |
| Load `PageEditor` with a dynamic import | It is imported statically, so the editor code loads before the list can appear. |
| Skeleton rows in the list, skeleton text in the editor | Better than a spinner. |
| Decrypt visible rows first (top level and expanded), the rest when idle | Matters with hundreds of pages (limit is 500). |
| Prefetch the body on hover or touch-down | The note opens almost at once. |

Do not add paging of the page list yet. The tree needs all parents, and 500 small documents is manageable.

**Target:** repeat visit shows titles in under 1 s and a cached note opens in under 0.3 s **(verify)**.

---

## STEP N5: Offline choice and PWA

**Offline choice**
- A small icon in the list: on this device / not yet.
- "Keep on this device" applies to subpages too (ask once).
- Pinning while offline: show "Will download when online", and do it.
- "Make all notes available" should **stay** on: refresh changed notes in the background. Today it skips any note already cached, so a note edited elsewhere stays old offline until opened.
- Show the space used and a "Remove offline copies" button that never removes unsent drafts.

**PWA.** The main items from your v15 plan now appear in the code (offline route handling, caching of JS chunks, preload timeout, durable pending state, the New Note shortcut). What is left:
- Add `screenshots` to the manifest for a richer install dialog.
- An "Install app" entry in Settings, with iPhone steps.
- Real-device pass **(verify)**: install, airplane mode, cold start, open an unvisited pinned note, edit, reconnect, app update while editing.

---

## STEP N6: Toolbar you can move

**The problem on phones.** The selection toolbar floats just above the selected text, which is where Android and iOS draw copy/paste. A web app cannot reliably turn that system menu off, so the toolbar must move out of its way.

**Recommendation: dock on phones, drag on desktop.** Dragging a bar with a finger while selecting text is awkward.

| Device | Behaviour |
|---|---|
| Phone / tablet (`pointer: coarse`) | No floating bar. One toolbar **docked above the keyboard**; when text is selected it shows bold, italic, highlight, colour, link. Scrolls sideways. |
| Desktop | Floating bar as today, plus a grip to drag it and a pin to keep the position. Double-click the grip to reset. |
| Both | Setting "Toolbar position": Auto (default) / Top / Bottom / Floating. Stored per device. |

**Technical notes**
- Place the docked bar with `window.visualViewport` (height and offsetTop) so it follows the keyboard.
- Respect `env(safe-area-inset-bottom)`.
- Keep `preventDefault` on pointer down so the selection is not lost.
- Keep the dragged position inside the screen after rotation or resize.
- Check the block toolbar, the plus button and the table handles do not cover the dock.

**Done when:** on Android Chrome and iPhone Safari, select a word: the system menu and your toolbar are both fully usable **(verify)**.

---

## STEP N7: Share notes

### Design choices

| Question | Choice for version 1 | Why |
|---|---|---|
| Live or snapshot? | Snapshot with an **Update shared copy** button and a "changes not published" badge | You control what others see |
| Can others edit? | No. Read, and "Save a copy" for app users | Real co-editing needs conflict merging (for example Yjs); a separate project |
| Non-users? | Secret link, no account needed | What you asked |
| App users? | Add by email; appears in **Shared** | Reuses your Shared page |
| Encryption | A new random key **per share**. Never share your note key. | One shared note cannot open the others |

**Link:** `/share/note/{id}#k={key}`. The part after `#` is not sent to the server.

**Email shares:** the key is kept in a sub-document that only you and the listed verified emails can read. Someone who has no account yet sees it after signing up with that email. Firebase administrators could read such a key; your notes today are similar, because the server holds the key material.

### Data

```
noteShares/{shareId}
  ownerUid, titleCipher, bodyCipher, comp, bytes
  linkEnabled, recipientEmails[] (max 20, lower case)
  createdAt, updatedAt, expiresAt, revokedAt
noteShares/{shareId}/private/key     -> key   (owner + listed emails)
noteShares/{shareId}/private/owner   -> key, sourcePageId   (owner only)
```

### Rules
- `get`: owner; or not revoked, not expired, and (link enabled, or verified email is listed).
- `list`: only your own shares, or shares listing your email. **Never** a public list.
- Validate field names, types and sizes. Only the owner writes.

### Screens
- Note menu → **Share**: add people, turn link on or off, expiry (reuse your options), copy link, device share sheet, "Email it" (opens your mail app, no mail server needed), update, stop sharing.
- Public page: title and read-only note, no app sidebar, works signed out, `noindex`, no referrer.
- Signed-in viewer: "Save a copy to my notes".

### Limits and safety
- Stop sharing sets `revokedAt` and deletes the ciphertext. It cannot remove copies people already saved.
- Very large notes (over about 700 KB encoded) cannot be shared in version 1. Say so in the dialog.
- Render with the same editor schema; allow only safe link types.
- Subpages are not included. Say so in the dialog.
- Exclude share pages from the service worker cache.

**Tests:** emulator rules tests (stranger cannot list; revoked and expired are denied; wrong email denied); key round trip; signed-out phone opens a link.

### Check your existing video and playlist shares first (verify)
In `firestore.rules`, `/shares` uses `allow read`, which covers both opening one link **and listing**. A query for `visibility == "unlisted"` may return other people's "anyone with link" shares, even signed out. Test it in the emulator. If it works, split the rule into `get` and `list`, and allow `list` only to the owner or recipient.

---

## 3. Rules for implementing

```
1. Read AGENTS.md first: check node_modules/next/dist/docs/ before route changes.
2. One step per pull request, in the order above.
3. No new dependency for N1 to N7.
4. Never delete unsent user text. When unsure, keep both copies.
5. Run npx tsc --noEmit, npm run lint, npm test, npm run build. Report real output.
6. UI: check 360, 768, 1024, 1280 px, light and dark, one Android phone and one iPhone.
```

## 4. Decisions you can change

1. Offline conflict: make a copy (default), or ask each time.
2. Shared note: update by button (default), or automatically after each save.
3. Phone toolbar: docked (default), or draggable there too.
4. Shared page with subpages: later (default).
