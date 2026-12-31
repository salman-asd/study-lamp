# Study Lamp v19: UI polish and security remediation plan

Branch analysed: `dev` at `92ca383`, dated Dec 31, 2026. **No repository files were changed.** The lockfile fix was tried on a copy only.

## 0. Read this first

- **No findings were pasted** (`[PASTE THE VULNERABILITY FINDINGS HERE]`), so the findings below come from my own `npm audit`. If your scanner reports something else, add it to step S1 before starting.
- **The "see image" screenshot was not attached.** The export panel problem (step U3) is diagnosed from code.
- The app is on **Next.js 16.5.1 / React 19**, not Next 14 as older roadmaps say.
- The pasted Roadmap v10.1 is treated as background and is not re-planned here.

## 1. Order of work

| # | Step | Risk | Why this position |
|---|---|---|---|
| S0 | Baseline | none | Know what already fails |
| S1 | Vulnerable dependencies (lockfile only) | low | Isolated commit, easy to revert |
| S2 | Node version alignment | medium | Deployment change, keep separate |
| U1 | Stuck tooltips | low | Shared component, later steps rely on it |
| U2 | Auto-hiding scrollbars | low | Global CSS |
| U3 | Note header on phones and `...` menu | medium | Same file region, do together |
| U4 | Reading bar | low | Uses the U3 export sheet |
| U5 | Sidebar collapse button | low | Independent |
| U6 | Shortcut for the note page list | low | Must exist before U7 lists it |
| U7 | Search in Keyboard shortcuts | low | Lists U6 |
| V | Verification and report | none | Last |

One commit per step.

---

## S0. Baseline

Results from my sandbox (Node 22.24):

| Check | Result |
|---|---|
| `npm run typecheck` | passes |
| `npm test` | 1947 passed, 0 failed |
| `npm run lint` | **fails already**: 98 errors, 9 warnings (mostly 69 `set-state-in-effect`, 23 `refs`) |
| `npm run build` | passes **only with Google Fonts stubbed** (no network access to them) |
| `npm run test:rules` | not run (needs Firebase emulators) |

In these runs `xlsx` was temporarily swapped for registry `0.18.5`, because the sandbox cannot reach `cdn.sheetjs.com`. Run everything again on your machine with the real lockfile.

Action: run the same five commands locally and save the output. Lint debt is out of scope here; the rule for every step is **no new lint errors**.

---

## S1. Vulnerable dependencies

### Findings

All three are **moderate**, all **transitive**, all **dev-only** (lint tooling). `npm audit --omit=dev` reports **0**.

| Package | Where | Current | Minimum fixed | Planned | Problem |
|---|---|---|---|---|---|
| `minimatch` | under `@typescript-eslint/typescript-estree` | 11.0.12 | 11.0.25 | 11.0.27 | CPU and memory denial of service (3 advisories: GHSA-p9q2-3w37-w9wr, GHSA-69rp-mmxg-f33g, GHSA-x3pc-7mcg-p4r2) |
| `@isaacs/nonrecursive-glob-match` | dependency of that minimatch | 1.1.0 | 1.1.11 | 1.1.13 | Flagged under GHSA-69rp-mmxg-f33g |
| `semver` | under `eslint-plugin-import`, `eslint-plugin-react`, `node-exports-info` | 6.3.1 | 6.3.2 | 6.3.2 | ReDoS in range parsing (GHSA-rfgr-cjwv-66j6) |

`brace-expansion` also moves from 5.1.4 to 5.1.6 along with `minimatch`.

### Commands

```bash
npm update @isaacs/nonrecursive-glob-match minimatch semver brace-expansion \
  --before=2026-12-27 --package-lock-only
npm ci
npm audit
npm ls minimatch semver @isaacs/nonrecursive-glob-match --all
npm run typecheck && npm run lint && npm test && npm run build
```

`--before` avoids releases from the last few days (plain `npm audit fix` picks `minimatch` 11.0.31, published Dec 29). The planned `minimatch` and glob-match versions are still under two weeks old. Because this is lint-only exposure, waiting until about Jan 10 is a reasonable choice.

### Trial result on a copy

- Audit of the real dependency list: **0 vulnerabilities**.
- Typecheck passed, 1947 tests passed, build passed (fonts stubbed), lint unchanged at 98 errors.
- `package.json` needs no change. No major upgrades. No new overrides.
- Do **not** replace the SheetJS CDN `xlsx` 0.20.3 with the npm registry package. The registry's 0.18.5 has a high-severity finding.

### Code review for these packages

- No file in `src/` or `scripts/` imports `minimatch`, `semver`, `brace-expansion` or `@isaacs/*`. **No application code change is needed.**
- Only `.env.example` is tracked among env files. A pattern search of tracked files found no Google, private key or `sk-` secrets. Older git history was not scanned.

---

## S2. Node version alignment (not an audit finding)

`package.json` says `node >=20.9.0`, but the lockfile holds Firebase packages that require **Node >=24.12.0** (for example `@firebase/app` 0.16.8, `@firebase/util` 1.15.4, `@firebase/database-compat` 2.1.9). The last one is also pulled in by `firebase-admin`, so the server is affected. On Node 22 it only warned (`EBADENGINE`), and tests and build still passed, but it is unsupported.

**Recommended: move to Node 24.**

1. Check the Node version on **both** hosts: Vercel project settings and the Hostinger Node app.
2. Set both to Node 24 (24.12 or newer).
3. In `package.json` set `"engines": { "node": ">=24.12.0" }`, add `.nvmrc` with `24`, set `@types/node` to `^24`.
4. Update `docs/deploy.md`.
5. Deploy a preview first. Test sign-in, Firestore reads, Drive import, AI summary and Note encryption.

**Fallback** if a host cannot run Node 24: go back to `firebase@^12` and hold `@firebase/database-compat` at 2.1.7 with an override. This is a major downgrade and needs its own full test.

---

## U1. Stuck tooltips on small screens

**Cause (from code and Radix behaviour).** A tooltip opens when its button receives focus. After a menu or dialog closes, focus returns to the button, so its tooltip appears and stays.

**Files:** `components/ui/tooltip.tsx`, `components/layout/Sidebar.tsx` (`RailTip`).

**Change**

1. Export a wrapped `TooltipTrigger` that ignores non-keyboard focus. `AppTooltip` and all direct users then get the fix.
```tsx
onFocus={(e) => {
  onFocus?.(e);
  if (!e.currentTarget.matches(":focus-visible")) e.preventDefault();
}}
```
2. In `TooltipContent`, hide on touch-only devices: `[@media(hover:none)]:hidden`.
3. Add an opt-in `touch` prop that keeps the tooltip on touch, for real information: the truncated note breadcrumb, disabled-button reasons, the badge in `UnifiedSettingsView`.
4. Make `RailTip` use the shared components.
5. Check that every icon-only button still has an `aria-label`.

**Test:** on a phone, open the note `...` menu, tap outside, then tap other buttons: no tooltip stays. On desktop, hover and Tab still show tooltips.

---

## U2. Scrollbars visible only while scrolling

**Cause.** The auto-hide system already exists (`ScrollbarHover.tsx` plus `globals.css`). Two things defeat it:

- On touch, a tap fires `pointerover`, so the area counts as "hovered" until you tap elsewhere.
- `note-editor.css` forces the code block thumb to be **always visible** under `(max-width: 767.98px), (pointer: coarse)`.

**Change**

1. `ScrollbarHover.tsx`: in `onOver`, return early when `event.pointerType === "touch"`. Scrolling still reveals the bar, and it fades after 900 ms.
2. `note-editor.css`: delete that always-visible mobile rule for `.sl-codeblock pre`.
3. `globals.css`: thinner bar on phones.
```css
@media (max-width: 767.98px), (pointer: coarse) {
  ::-webkit-scrollbar { width: 3px; height: 3px; }
}
```
4. Set `.note-scroll-thumb-pill` (now 4px) to 3px in the same media query. Keep its touch target.
5. Optional: add a soft right-edge fade on code blocks that overflow, so sideways scrolling stays discoverable.

**Limit:** iOS Safari and Firefox mostly draw their own overlay scrollbars, so width cannot be fully controlled there.

**Test:** page, sidebar, dialog, dropdown, table, code block (both directions) on desktop Chrome, Firefox, Android and iPhone.

---

## U3. Note header on phones and the `...` menu

**Files:** `components/notes/PageEditor.tsx`, `NoteExportMenu.tsx`, new `NoteExportSheet.tsx`.

### U3.1 Remove the duplicate Read button
The phone bottom bar (`NoteBottomBar`, `md:hidden`) already has Read. Add `max-md:hidden` to the header Read button.
Note: the bottom bar hides while the keyboard is open, so Read returns after the keyboard is closed.

### U3.2 Move print and export into `...` on phones
Hide the header `NoteExportMenu` button with `max-md:hidden`.

### U3.3 Fix the export panel opening off screen
**Cause:** `NoteExportSubMenu` is a side submenu. A phone has no room beside the menu, so it flips left and is cut off.
**Fix:** replace it on phones with one item, **Export & print…**, that opens a bottom sheet (full width, scrollable, safe-area padding).

- Sheet items: Print / Save as PDF, Markdown, Web page, Word, Plain text, JSON, Copy as Markdown.
- Open it after the menu closes (the file already uses `setTimeout(…, 0)` for this).
- **Close the sheet before `window.print()`**, or the sheet prints too.
- Reuse `useNoteExportActions` so there is no duplicated logic.

### U3.4 Re-organised `...` menu

| Group | Items |
|---|---|
| Page | Favorite, Available offline, Duplicate with subpages |
| Look and share | Appearance…, Share…, Copy whole note, Export & print… (phone only) |
| Templates | Insert template, Save as template |
| Manage | Move back to Firebase (when shown), Archive |

This removes the second "Copy whole note". On desktop, export stays on its header button.

**Test:** 360 and 390 px wide: header shows title, Tags, Save, `...`; nothing is off screen; printing shows only the note. Desktop export unchanged.

---

## U4. Reading bar

**File:** `components/notes/ReadingBar.tsx`.

1. **Zoom buttons like Search:** give `−` and `+` the Search button classes (`h-8 w-8`, same border, colour and hover; icon `h-4 w-4`).
2. **Exit control:** replace "Edit mode" with an **X** icon button (32px, same style, far right), `aria-label` and tooltip "Exit reading (Esc)".
   - I recommend **X**. A back arrow reads as "go to the page list", and the Focus icon (`Minimize2`) reads as window size.
3. **Equal top and bottom space:** in code the row is already symmetric (`py-2`), so I could **not** find the cause of the extra top space by reading it.
   - First measure it in DevTools on the device where you see it. Check the wrapper's `top` (`--app-header-offset`, expected 0 on Note) and `body` safe-area padding (installed PWA).
   - Then make the row a fixed `h-12 items-center` with no `py`, and position the 2px progress line absolutely at the bottom edge so it does not change the balance.
   - If the gap comes from the safe area or header offset, fix that value instead.
4. Since the header is hidden while reading, add **Export & print…** to the reading bar menu (same sheet as U3).

**Test:** phone, tablet, desktop; browser and installed PWA; Esc and `Alt+R` still work.

---

## U5. Sidebar collapse button in the title row

**File:** `components/layout/Sidebar.tsx`.

1. Move the button into the "Study Lamp" row, after the link, at the far right. Icon only (`PanelLeftClose`), 32px.
2. Delete the separate "Collapse" row and its text.
3. Collapsed (56px rail): there is no room beside the logo, so show the `PanelLeftOpen` icon centred directly under it.
4. Keep `aria-label`, `aria-expanded`, the `Ctrl+\` tooltip, and keep it hidden in the phone drawer.

**Test:** expand, collapse, reload (state is remembered), keyboard focus order.

---

## U6. Shortcut for the note page list

**Proposed key:** `Ctrl+Shift+\` (`⌘+Shift+\` on Mac). It pairs with `Ctrl+\` for the app sidebar and does not clash with it, because that handler rejects Shift.

**Files:** `NotesWorkspace.tsx`, `notesStore.tsx`, `lib/shortcuts.ts`, `docs/keyboard-shortcuts.md`.

1. Listen only while Note is open and the width is `md` or more. Match `event.code === "Backslash"` (with Shift, `event.key` becomes `|`).
2. It should work while typing in the editor. Do nothing in focus mode, where the list is not rendered.
3. `sidebarCollapsed` currently resets on reload. Save it in `localStorage` (`sl:notes-list-collapsed`), matching the app sidebar.
4. Show the key in the Collapse and Expand tooltips.
5. Verify that no browser extension you use already takes this key.

---

## U7. Search in Keyboard shortcuts

**Files:** `lib/shortcuts.ts`, `ShortcutsHelpDialog.tsx`, `shortcuts.test.ts`.

**Also a gap:** the dialog lists only global shortcuts. `Ctrl+\` and all Note keys are in the docs but not in the dialog.

1. Add display-only rows for **Layout** (including U6) and **Note**. They must not be picked up by the key handler.
2. Add a pure `filterShortcutRows(rows, query)` matching action name, group and key names (`ctrl`, `shift`, `g d`), case-insensitive.
3. Add a search box at the top, focused on desktop only (so phones do not open the keyboard), cleared on close.
4. Hide empty groups, show "No shortcuts match", let the list scroll under a fixed search box.
5. Tests: match by label, by key, by group, no match, and that display-only rows never resolve as global keys.

---

## V. Final verification

```bash
npm ci
npm audit            # expect 0
npm audit --omit=dev # expect 0
npm ls minimatch semver @isaacs/nonrecursive-glob-match --all
npm run typecheck
npm test
npm run lint         # no more errors than the S0 baseline
npm run build        # with real fonts and environment
npm run test:rules
```

Do not call the vulnerabilities fixed until the real build and audit pass. Do not report lint as passing while the old errors remain.

Manual pass at 360, 768, 1024 and 1440 px, light and dark, on Vercel and Hostinger previews.

---

## Report template (fill in after implementation)

| Item | Current status |
|---|---|
| Vulnerabilities addressed | 3 moderate dev-only transitive findings fixed; `npm audit` and `npm audit --omit=dev` both report 0 |
| Old and new versions | `minimatch` 11.0.12 → 11.0.27; `@isaacs/nonrecursive-glob-match` 1.1.0 → 1.1.13; `semver` 6.3.1 → 6.3.2; `brace-expansion` 5.1.4 → 5.1.6 |
| Files changed | S1: `package-lock.json`. S2: `package.json`, `.nvmrc`, `docs/deploy.md`, `package-lock.json`. U1: `tooltip.tsx`, `Sidebar.tsx`, `PageEditor.tsx`, `NotesWorkspace.tsx`, `TrashView.tsx`, `UnifiedSettingsView.tsx`. U2: `ScrollbarHover.tsx`, `note-editor.css`, `globals.css`. U3: `NoteExportSheet.tsx` (new), `NoteExportMenu.tsx`, `PageEditor.tsx`. U4: `ReadingBar.tsx`, `PageEditor.tsx`. U5: `Sidebar.tsx`. U6: `NotesWorkspace.tsx`, `notesStore.tsx`, `docs/keyboard-shortcuts.md`. U7: `shortcuts.ts`, `shortcuts.test.ts`, `ShortcutsHelpDialog.tsx`, `ShortcutsProvider.tsx` |
| Commands completed | `npm ci` completed on Node 22.17 (EBADENGINE warnings expected until host/local Node 24); both audits 0; `npm ls` confirms fixed versions; typecheck passed; tests 1954 passed / 0 failed (run via `node --import tsx --test "src/**/*.test.ts"` because `npm test` hits the Windows command-line length limit); lint 98 errors / 9 warnings (unchanged from S0); `npm run build` passed with real fonts and environment (Next.js 16.5.1, 63 static pages generated) |
| Remaining vulnerabilities | None from `npm audit` or `npm audit --omit=dev` |
| Remaining non-audit issues | Lint debt unchanged (98 errors / 9 warnings, out of scope); host Node settings still need updating; manual device pass at 360/768/1024/1440 px and Vercel/Hostinger previews not done here; `npm run test:rules` not run (Java not available for Firebase emulators); `npm test` script still exceeds Windows command-line limit |
| Manual environment changes | Pending: Node 24 (24.12+) on Vercel and Hostinger (S2). No environment variable, route, API or database schema changes |

## Decisions for you

1. Node 24 (recommended) or downgrade Firebase?
2. Apply the lockfile fix now, or wait until the new releases are two weeks old?
3. Exit reading icon: X (recommended) or back arrow?
4. Note list shortcut `Ctrl+Shift+\`: OK?
