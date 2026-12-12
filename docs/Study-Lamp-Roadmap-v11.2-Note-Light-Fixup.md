# Study Lamp — Roadmap v11.2 (Note Light: Verification, Fix-up, Gaps)

Companion to **v11.1 (Note: the Light Version)**. v11.1 stays the product spec. This file says what the code in `src_4.zip` actually does, what is broken, what is missing, and exactly how to fix it. Decisions D41–D50 from v11.1 stay unless a new decision (D51+) below changes them.

## 0. How this was verified (and what was not)

**Run in a sandbox, on a copy of your zip. Your files were not changed.**

| Check | Result |
|---|---|
| `npm install` | Worked, with one substitution: the `xlsx` CDN tarball is not reachable from my sandbox, so I installed registry `xlsx@0.18.5` **only in my copy**. Your `package.json` is unchanged. |
| `tsc --noEmit` (TypeScript 5.9.3) | **0 errors** |
| `npm test` | **1346 pass, 0 fail** (includes `crypto`, `tree`, `templates` tests) |
| `eslint` on the Note files | no findings |
| Headless Tiptap probe (happy-dom, your exact extension list) | **crashes** (B3), two templates load empty (B4), duplicate `link` warning |
| Brace count of `firestore.rules` | **unbalanced by one `}`** (B1) |

**Not run:** `next build`, a browser, the Firestore emulator/rules tests, any Google call, any deploy. Everything marked **(verify)** needs your machine. The rules findings B1/B2 come from reading the file plus a brace count and Firestore's documented behaviour (`resource` is `null` on create); confirm them with the emulator in step F1.

**Why green tests did not catch these bugs:** the existing tests only cover pure helpers (crypto, tree, template data). Nothing tests the editor schema, the rules, the data layer, the store or the autosave.

---

## 1. Verdict against v11.1

| Step | Status | Short reason |
|---|---|---|
| L0 Preflight | **Partial** | Tiptap versions are mixed; `@tiptap/extension-link` and `@tiptap/pm` are used but not declared. |
| L1 Crypto + key service | **Mostly done, 2 defects** | Key creation race; no `Cache-Control: no-store`; `rewrapNoteKeys.ts` missing; key re-imported on every call. |
| L2 Data layer, rules, index, tree | **Partial, rules broken** | Rules file does not compile; first body save denied; `listPages` has no `limit`; no envelope module; tree logic incomplete (no cycle/orphan/trash inheritance). |
| L3 Sidebar, workspace, tree, trash | **Partial** | "Note" entry exists. Trashed pages still show in the tree; no Move to / rename / indent; no mobile drawer; no Empty trash. |
| L4 Editor + autosave + conflicts | **Partial, editor crashes** | No save controller, no conflict detection, load failure can overwrite a page. |
| L5 Big pages → Drive | **Partial** | Dialog exists. No planner module, boolean pref instead of ask/drive/keep, thresholds use raw JSON size. |
| L6 `/` menu, toolbar, blocks | **Partial** | Basic slash list, no callout, no "+" button, prompt() for URLs. |
| L7 Templates, favorites, recents, tags, archive, search | **Partial** | 7 templates (2 broken). No recents/favorites sections, no archive view, no tag filter, excerpt never written. |
| L8 Hardening, docs, deploy | **Not done** | No rules tests, docs not updated, no Note numbers in the budget doc. |

---

## 2. Findings

Severity: **B** = blocker (feature does not work or can lose data), **H** = high, **M** = medium, **L** = low.

### B — Blockers

| # | Finding | Evidence | Fix |
|---|---|---|---|
| **B1** | **`firestore.rules` does not compile.** The `match /users/{uid}` block is never closed, so the file ends one `}` short, and `roadmapTemplates`, `categorySuggestions`, `tags`, `videoTags` … would end up nested under `/users/{uid}/…`. | Brace count: depth is 1 at end of file; after `noteKeys` (line ~589) depth is still 3 (inside `users/{uid}`). | F1 |
| **B2** | **The first save of any page body is denied.** `notePageBodies` uses one `create, update` rule that reads `resource.data`. On create `resource` is `null`, so the rule errors and denies. | `!('rev' in resource.data) \|\| … resource.data.rev + 1` | F1 |
| **B3** | **The page editor throws on mount.** `PageEditor.tsx` imports `Details`, `DetailsContent` and `DetailsSummary` as three *default* imports of the same package, so the same `Details` extension is registered three times and the `detailsSummary`/`detailsContent` nodes never exist. | Probe: `SyntaxError: No node type or group 'detailsSummary' found`. With named imports the schema builds. | F2 |
| **B4** | **Two templates load as an empty page.** *Weekly Planner* and *Project Planner* contain empty text nodes (`text("")`, empty table cells), which ProseMirror rejects, so the editor falls back to an empty document. | Probe: `Invalid content … Empty text nodes are not allowed`; both documents shrink to 74 chars. `templates.ts:190` and the `table()` helper. | F8 |
| **B5** | **A failed page load can overwrite your real page.** `loadPageBody` catches every error and returns `null`; the editor then shows an empty document and autosave will happily write it over the real body. | `notesStore.tsx` `loadPageBody`, `PageEditor.tsx` load effect. | F6 |
| **B6** | **No conflict detection: last writer wins.** `saveBody` reads the current `rev` inside a transaction and writes `rev + 1`, so a stale tab or a second device always succeeds and silently overwrites. D47 is not met. | `data.ts` `saveBody` transaction. | F3, F6 |
| **B7** | **Possible permanent data loss on first use:** `getOrCreateUserDataKey` does `get()` then `set()` with no create-if-absent. Two simultaneous first requests (two tabs, or Vercel + Hostinger) create two different data keys; the later write wins; pages encrypted with the other key become unreadable. | `noteKeys.ts` | F3 |
| **B8** | **Every action re-reads the whole page collection** (up to 500 reads): create, rename-meta, move, delete, restore, favorite, archive, duplicate, apply template. Twenty favorite toggles can cost 10,000 reads of the 50,000/day free quota. `listPages` also has no `limit()` (D17). | `notesStore.tsx` (`await loadPages(userId)` after every action), `data.ts` `listPages`. | F4 |
| **B9** | **Trashed and archived pages stay in the tree; orphans are invisible; depth goes stale.** `PageTree` builds the forest from all pages; a "trashed" parent only marks itself (children stay "active"); a purged parent leaves children whose `parentId` points nowhere, so they never render but still count toward the 500 cap; `movePage` never updates the stored `depth` of the page or its descendants. | `PageTree.tsx`, `notesStore.tsx` `movePage`, `data.ts` `deletePage`. | F5 |
| **B10** | **The Note screen is unusable on a phone.** The page list is a fixed 288 px column (`w-72`) next to the editor at every width; v11.1 requires a drawer below `md`. | `NotesWorkspace.tsx` | F5 |

### H — High

| # | Finding | Fix |
|---|---|---|
| H1 | **Dragging a child page drags its parent.** The draggable wrapper contains the child list; `dragstart`/`dragover` bubble to the parent wrapper and overwrite the dragged id. HTML5 drag also does nothing on touch. v11.1 chose *Move to…* / Up / Down / Indent / Outdent instead. | F5 |
| H2 | Row actions are `opacity-0 group-hover:opacity-100`: invisible on touch, and invisible to keyboard focus. Buttons lack `cursor-pointer`; many toolbar buttons have only `title`, no `aria-label`. | F5, F9 |
| H3 | **Failures shown as success.** The store catches errors and never rethrows, so `TrashView` toasts "Page permanently deleted" even when the delete failed. The store's `error` is never displayed anywhere. | F4 |
| H4 | **Autosave is weaker than specified:** toast "Saved" every save; `dirtyRef` cleared *before* the write finishes; on unmount the pending 800 ms draft timer is cancelled (up to 0.8 s of typing is never stored if the cloud write then fails); no offline state; "Save now" only sets a flag; no Web Locks / second-tab guard. | F6 |
| H5 | **Plaintext drafts survive sign-out.** Drafts live in IndexedDB database `study-lamp-note-drafts`; `AuthProvider` clears note key and blob cache but never this database (searched: no code path clears it). On a shared computer the next person can read note text. | F10 |
| H6 | **Large-page logic:** the 20 KB trigger uses *raw JSON size*, not stored (gzip + encrypted) size, so a page that would be ~5 KB in Firestore still asks about Drive; the dialog re-opens every second if dismissed (interval re-checks); the preference is a boolean (v11.1: `ask \| drive \| keep`); Drive/template reads hard-code `comp: "gz"` (breaks if gzip was unavailable when saved). | F7 |
| H7 | **Mixed Tiptap versions** (rule 7 of the Global Rules block). `core`, `pm`, `react`, `starter-kit` resolve to 3.31.4 while seven extensions require 3.35.2; `npm ls` reports `invalid`. `@tiptap/extension-link` is imported but undeclared (and StarterKit already ships Link → "Duplicate extension names: link"). `@tiptap/pm` is undeclared. | F2 |
| H8 | **Search is wasteful and half-working:** every keystroke decrypts every page (key re-imported each time), no debounce, results can arrive out of order, a spinner replaces the list each time, and the excerpt is never written (always `""`), so body text is not searchable. | F9 |
| H9 | **Rules are looser than v11.1 §4.5:** no `keys().hasOnly(...)` on pages, bodies or templates, `createdAt` can be changed, template `content` cap is 5 MB with no per-template limit, and the TypeScript type `NoteTemplate.content: unknown` does not match the rules (`string`). | F1 |
| H10 | **Duplicate page is lossy:** copies no tags, uses default storage prefs (a page > 20 KB throws), `order + 500` collides on repeated duplicates, no "with subpages" option, store has `applyTemplate(pageId)` that **overwrites an existing page** (v11.1: a template always creates a new page). | F9 |

### M — Medium

| # | Finding | Fix |
|---|---|---|
| M1 | Images and links use `window.prompt` and accept any URL (`http:`, `data:`). v11.1: https URLs only; reuse `richTextUrls.ts`. | F8 |
| M2 | Slash menu: only at start of line, `allowSpaces: false` (so "/heading 1" cannot work), no groups/descriptions, no callout, hand-built DOM, no flip near the screen bottom, no mobile viewport handling, no "+" button. | F8 |
| M3 | The "FloatingMenu" is a selection toolbar (not the "+" menu); it has no text color, no alignment, no headings, no mobile variant. | F8 |
| M4 | **Template dates use UTC** (`toISOString().slice(0,10)`). For users east of UTC (e.g. Bangladesh, UTC+6) *Daily Journal* shows yesterday between 00:00 and 06:00. | F8 |
| M5 | `decryptMeta*` use the same AAD (`uid\|pageId\|m`) for title, tags and excerpt, so ciphertexts can be swapped between fields without detection. | F3 |
| M6 | `encodeBody` base64-encodes the gzip bytes, AES-GCM encrypts that *string*, then base64-encodes again: about **1.78×** the gzip size instead of 1.33×. | F3 (optional) |
| M7 | Hard delete order is page doc → body doc → Drive blob; if the last steps fail the content is orphaned. No cascade to subpages, no "Empty trash", no 30-day purge, native `confirm()`. | F9 |
| M8 | `getKey()` decodes and imports the key on every call (once per page per tree render). The server's `keyId` is ignored; the client hard-codes `k1`, so a future data-key rotation cannot work. | F3 |
| M9 | Collapsed sidebar (`w-16`) shows only a toggle; `ArrowLeft` and `ArrowRight` both toggle; `treeitem` contains buttons (invalid ARIA). | F5 |
| M10 | The context `value` object is rebuilt on every render and every callback depends on `state.pages`, so all consumers re-render on any change. The "must be used within a provider" guard is dead code (the context has a default). | F4 |
| M11 | Opening `/notes/[id]` for a page that does not exist (or is trashed) silently shows "Select a page", no message. | F5 |
| M12 | `LargePageDialog` "Keep in Firebase" is offered even when the text is too big for it (it then silently becomes local-only). | F7 |

### L — Low / hygiene

- Docs not updated: `docs/security.md` blob kinds list still lacks `page`; no Note threat model; `docs/deploy.md` has no `NOTES_ENCRYPTION_KEY` or deploy order; `docs/firestore-budget.md` has no Note rows; `docs/keyboard-shortcuts.md` has no Note shortcuts.
- Missing from v11.1: `scripts/rewrapNoteKeys.ts`, `src/lib/notes/envelope.ts`, `saveController.ts`, `pageStorage.ts`, `slashCommands.ts`, rules tests, store reducer tests.
- Unused indexes: `notePages (parentId, order)`, `(status, updatedAt)`, `(isFavorite, updatedAt)` are not used by any query; harmless but remove or use. The v11.1 Trash index is replaced by the in-memory filter (see F4).
- `PageEditor.tsx` imports unused icons; `PageTree.tsx` duplicates `getSubtreeIds`; `SearchResults.tsx` imports unused `toast`.
- Good: no `.env*` or `.zip` in the upload; `.env.example` lists both note keys; `.gitignore` covers env files and zips; sidebar label is "Note"; the video-notes collection is untouched.

---

## 3. New decisions

- **D51** Keep the Drive copy of a large page **encrypted** (current behaviour) instead of v11.1's plaintext JSON. Consequence: Drive search cannot read it and losing `NOTES_ENCRYPTION_KEY` loses the Drive copy too. Record it in `docs/security.md`.
- **D52** Page depth is **computed from the tree**, never trusted from the stored field. The stored `depth` stays only because the rules require it on create.
- **D53** Trash/archive are filtered in memory from one bounded query (`limit(550)`); no extra index. Trash retention purge runs when `/notes` opens (≤ 20 pages).
- **D54** `notesLargeBodies` becomes `"ask" | "drive" | "keep"` (default `"ask"`); legacy `true` maps to `"drive"`, `false` to `"ask"`.
- **D55** Storage thresholds apply to **stored bytes** (gzip + encrypted), as v11.1 D46 says, not to raw JSON.
- **D56** Every `@tiptap/*` package is pinned to one exact version (3.35.2).

---

## 4. Steps at a glance

| Step | Title | Fixes | Risk | Depends on |
|---|---|---|---|---|
| F0 | Baseline and backups | – | none | none |
| F1 | Firestore rules: compile, create/update split, `hasOnly` | B1 B2 H9 | **high (deploy)** | F0 |
| F2 | Editor imports and Tiptap versions | B3 H7 | low | F0 |
| F3 | Data layer: rev-based save, key race, AAD, load errors | B6 B7 M5 M6 M8 | medium | F1 |
| F4 | Store rewrite: reducer, optimistic updates, errors shown | B8 H3 M10 | medium | F3 |
| F5 | Tree logic + page tree UI + mobile drawer | B9 B10 H1 H2 M9 M11 | medium | F4 |
| F6 | Save controller, load safety, conflict banner | B5 B6 H4 | **high** | F3 F4 |
| F7 | Large-page planner and dialog | H6 M12 | medium | F6 |
| F8 | Templates, slash menu, URL safety | B4 M1–M4 | low | F2 |
| F9 | Search, excerpt, favorites, recents, archive, trash, duplicate | H8 H10 M7 | medium | F4 F5 |
| F10 | Privacy cleanup (drafts on sign-out) | H5 | low | none |
| F11 | Tests, rules emulator, docs | L | low | all |
| F12 | Deploy order and smoke test | – | – | all |

**Recommended order:** F0 → F1 → F2 → F3 → F10 → F4 → F5 → F6 → F7 → F8 → F9 → F11 → F12. Do **F1 and F2 first**: without them the feature cannot be saved or opened.

---

## 5. Global Rules block

Use the v11.1 block, plus:

```
13. Every function that writes to Firestore or Drive returns or throws; it never swallows an error. The UI shows success only after the promise resolved.
14. No Firestore list without limit(). No action may re-read a collection that is already in memory.
15. Never open an editor with empty content when the real content failed to load. A load error disables editing and shows Retry.
16. Pin all @tiptap/* packages to ONE exact version. No default import of a package that exports named nodes.
```

---

## STEP F0 — Baseline

1. `git status` clean; commit current work on a branch `note-light-fixup`.
2. `npm run typecheck && npm run lint && npm test` and save the output (mine: 0 TS errors, 1346 tests pass).
3. In the Firebase console open **Firestore → Rules** and note which version is live. Because the local file cannot compile (B1), the live rules are probably an older version **without** Note rules, which means every Note read/write is denied today. **(verify)**

---

## STEP F1 — Firestore rules

**Fixes:** B1, B2, H9. **Cost:** none. **Risk:** a bad rules file blocks the whole app, so test in the emulator first.

### F1.1 Close `users/{uid}`

After the `noteKeys` block, add the missing closing brace so the following top-level matches are siblings of `users/{uid}` again:

```
      match /noteKeys/{keyId} {
        allow read, write: if false;
      }
    }   // <-- closes match /users/{uid}   (this line is missing today)

    match /roadmapTemplates/{templateId} {
```

Check: this script must print `0`.

```bash
python3 - <<'E'
import re
d=0
for l in open('firestore.rules'):
    l=re.sub(r'//.*','',l); d+=l.count('{')-l.count('}')
print(d)
E
```

### F1.2 Replace the three note blocks

Add helpers next to `optionalTimestamp`:

```
    function notePageKeys() {
      return ['parentId', 'order', 'depth', 'titleCiphertext', 'tagsCiphertext', 'excerptCiphertext',
              'status', 'isFavorite', 'isTemplate', 'templateId', 'createdAt', 'updatedAt', 'deletedAt', 'bodyRef'];
    }

    function noteBodyShape(d) {
      return d.keys().hasOnly(['kind', 'content', 'comp', 'bytes', 'rev', 'key', 'version'])
        && d.rev is int && d.rev >= 1
        && (
          (d.kind == 'inline' && d.content is string && d.content.size() <= 60000
            && d.comp in ['gz', 'none'] && d.bytes is number && d.bytes <= 60000)
          ||
          (d.kind == 'drive' && d.key is string && d.key.size() <= 100
            && d.version is string && d.bytes is number && d.bytes <= 5000000)
        );
    }
```

Replace the three blocks inside `users/{uid}`:

```
      // NOTE LIGHT: owner-only, encrypted content, no admin access
      match /notePages/{pageId} {
        allow read: if isSelf(uid);
        allow create: if isSelf(uid) &&
          request.resource.data.keys().hasOnly(notePageKeys()) &&
          optionalNullableString(request.resource.data, 'parentId', 100) &&
          request.resource.data.order is number &&
          request.resource.data.order >= 0 && request.resource.data.order <= 1000000 &&
          request.resource.data.depth is int &&
          request.resource.data.depth >= 1 && request.resource.data.depth <= 8 &&
          request.resource.data.titleCiphertext is string && request.resource.data.titleCiphertext.size() <= 5000 &&
          request.resource.data.tagsCiphertext is string && request.resource.data.tagsCiphertext.size() <= 10000 &&
          request.resource.data.excerptCiphertext is string && request.resource.data.excerptCiphertext.size() <= 5000 &&
          request.resource.data.status in ['active', 'archived', 'trashed'] &&
          request.resource.data.isFavorite is bool &&
          request.resource.data.isTemplate is bool &&
          optionalString(request.resource.data, 'templateId', 100) &&
          request.resource.data.createdAt is timestamp &&
          request.resource.data.updatedAt is timestamp &&
          optionalTimestamp(request.resource.data, 'deletedAt');
        allow update: if isSelf(uid) &&
          request.resource.data.keys().hasOnly(notePageKeys()) &&
          request.resource.data.createdAt == resource.data.createdAt &&
          optionalNullableString(request.resource.data, 'parentId', 100) &&
          optionalNumberInRange(request.resource.data, 'order', 0, 1000000) &&
          optionalIntInRange(request.resource.data, 'depth', 1, 8) &&
          optionalString(request.resource.data, 'titleCiphertext', 5000) &&
          optionalString(request.resource.data, 'tagsCiphertext', 10000) &&
          optionalString(request.resource.data, 'excerptCiphertext', 5000) &&
          optionalEnum(request.resource.data, 'status', ['active', 'archived', 'trashed']) &&
          optionalBool(request.resource.data, 'isFavorite') &&
          optionalBool(request.resource.data, 'isTemplate') &&
          optionalString(request.resource.data, 'templateId', 100) &&
          optionalTimestamp(request.resource.data, 'deletedAt') &&
          request.resource.data.updatedAt is timestamp;
        allow delete: if isSelf(uid);
      }

      match /notePageBodies/{pageId} {
        allow read: if isSelf(uid);
        // On create `resource` is null, so create and update must be separate rules.
        allow create: if isSelf(uid) &&
          noteBodyShape(request.resource.data) &&
          request.resource.data.rev == 1;
        allow update: if isSelf(uid) &&
          noteBodyShape(request.resource.data) &&
          request.resource.data.rev == resource.data.rev + 1;   // stale tab/device is rejected here
        allow delete: if isSelf(uid);
      }

      match /noteTemplates/{templateId} {
        allow read: if isSelf(uid);
        allow create: if isSelf(uid) &&
          request.resource.data.keys().hasOnly(['name', 'content', 'createdAt', 'updatedAt']) &&
          request.resource.data.name is string && request.resource.data.name.size() <= 120 &&
          request.resource.data.content is string && request.resource.data.content.size() <= 30000 &&
          request.resource.data.createdAt is timestamp &&
          request.resource.data.updatedAt is timestamp;
        allow update: if isSelf(uid) &&
          request.resource.data.keys().hasOnly(['name', 'content', 'createdAt', 'updatedAt']) &&
          request.resource.data.name.size() <= 120 &&
          request.resource.data.content.size() <= 30000 &&
          request.resource.data.updatedAt is timestamp;
        allow delete: if isSelf(uid);
      }
```

`rev == 1` on create plus `rev == old + 1` on update is what turns the client's stored `rev` into real conflict detection. The 30-template cap cannot be enforced in rules; the client checks it.

### F1.3 Types

`src/types/index.ts`: change `NoteTemplate.content` to `string` (ciphertext) and add `loadedContent?: unknown` only in client code that decrypts it. Change `NotePageBody` inline variant `content: string`.

### F1.4 Remove unused indexes

In `firestore.indexes.json` delete the three `notePages` composite indexes (none is used; single-field `order` needs no composite). Keep the `noteTemplates (updatedAt desc)` index only if `listTemplates` still orders by it; otherwise order in memory (templates ≤ 30) and delete it.

### Tests (F1, with F11 emulator setup)

Owner create body `rev 1` allowed; create with `rev 2` denied; update with `rev == old + 1` allowed; stale `rev` denied; extra field denied; another user denied; admin denied; `noteKeys` denied; existing `users/{uid}/notes` (video notes) unchanged; `roadmapTemplates` readable again by a signed-in user.

---

## STEP F2 — Editor imports and Tiptap versions

**Fixes:** B3, H7.

### F2.1 Pin one version

```bash
npm i --save-exact \
  @tiptap/core@3.35.2 @tiptap/pm@3.35.2 @tiptap/react@3.35.2 @tiptap/starter-kit@3.35.2 \
  @tiptap/extensions@3.35.2 @tiptap/suggestion@3.35.2 @tiptap/extension-image@3.35.2 \
  @tiptap/extension-code-block-lowlight@3.35.2 @tiptap/extension-details@3.35.2 \
  @tiptap/extension-highlight@3.35.2 @tiptap/extension-table@3.35.2 @tiptap/extension-task-item@3.35.2 \
  @tiptap/extension-task-list@3.35.2 @tiptap/extension-text-align@3.35.2 @tiptap/extension-text-style@3.35.2
npm ls @tiptap/core @tiptap/pm prosemirror-view     # one copy of each, no "invalid"
npm test                                              # the existing RichTextEditor tests must still pass
```

All of these versions exist on the registry (checked). Remove the `^` from every `@tiptap/*` line. Do not add `@tiptap/extension-link`: StarterKit 3 already includes Link and Underline.

### F2.2 Fix `PageEditor.tsx` imports

```ts
// remove
import Link from "@tiptap/extension-link";
import Details from "@tiptap/extension-details";
import DetailsContent from "@tiptap/extension-details";
import DetailsSummary from "@tiptap/extension-details";

// add
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
```

```ts
const extensions = [
  StarterKit.configure({
    codeBlock: false,
    link: {
      openOnClick: false,
      autolink: true,
      protocols: ["http", "https", "mailto"],
      HTMLAttributes: { class: "text-primary underline", rel: "noopener noreferrer", target: "_blank" },
    },
  }),
  Placeholder.configure({ placeholder: "Start writing…" }),
  Image.configure({ HTMLAttributes: { class: "rounded-lg max-w-full h-auto" } }),
  Table.configure({ resizable: true }), TableRow, TableCell, TableHeader,
  TaskList, TaskItem.configure({ nested: true }),
  CodeBlockLowlight.configure({ lowlight }),
  Details.configure({ persist: true }), DetailsContent, DetailsSummary,
  TextStyle, Highlight.configure({ multicolor: true }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  SlashCommand,
];
```

Move `extensions` into `src/lib/notes/editorExtensions.ts` (a function `createNoteExtensions()`), so the unit test in F11 can build the same schema.

### F2.3 Test (the one that would have caught B3)

Add `happy-dom` as a dev dependency and `src/lib/notes/editorSchema.test.ts`:

- build an `Editor` with `createNoteExtensions()` without throwing;
- `schema.nodes` contains `details`, `detailsSummary`, `detailsContent`, `taskItem`, `table`;
- every template (`NOTE_TEMPLATES`) loads without the "Invalid content" warning, i.e. `editor.getJSON()` is not empty and contains the same headings.

---

## STEP F3 — Data layer: rev-based save, key race, AAD, load errors

**Fixes:** B6, B7, M5, M6, M8. **Read cost per save after this step:** 0 reads, 1 write (the old code did 1 read + 2 writes).

### F3.1 Key creation without a race (`src/lib/server/noteKeys.ts`)

Replace the "create" tail of `getOrCreateUserDataKey`:

```ts
function isAlreadyExists(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === 6 || code === "already-exists";
}

// ... inside getOrCreateUserDataKey, when the document does not exist:
const dataKey = crypto.getRandomValues(new Uint8Array(32));
const keyId = `k${Date.now().toString(36)}`;
const wrapped = await wrapDataKey(dataKey, kek);
try {
  await ref.create({ wrappedKey: wrapped, keyId, createdAt: Date.now() });   // fails if someone else created it first
  return { keyId, key: dataKey };
} catch (err) {
  if (!isAlreadyExists(err)) throw err;
  const winner = await ref.get();                                            // use the key that won
  return unwrapStored(winner.data(), kek, previousKek, ref);
}
```

Move the existing "unwrap with current key, else previous key and re-wrap" block into `unwrapStored(data, kek, previousKek, ref)` so both paths share it. Also validate `data.wrappedKey` and `data.keyId` are strings (today they are cast with `as`).

`src/app/api/notes/key/route.ts`: return `NextResponse.json({ keyId, key }, { headers: { "Cache-Control": "no-store" } })`.

Add `scripts/rewrapNoteKeys.ts` (v11.1 L1.6): iterate `collectionGroup("noteKeys")`, unwrap with the previous master key, re-wrap with the current one, dry-run unless `--write`.

### F3.2 Cache the imported key (`keyCache.ts` + `data.ts`)

```ts
// keyCache.ts
let cryptoKey: CryptoKey | null = null;
export async function getNoteCryptoKey(uid: string): Promise<CryptoKey> {
  if (cryptoKey && cachedUid === uid) return cryptoKey;
  const base64 = await getNoteKey(uid);
  cryptoKey = await importDataKey(base64);   // from crypto.ts: non-extractable AES-GCM
  return cryptoKey;
}
// clearNoteKey(): also set cryptoKey = null
```

In `data.ts` delete the local `getKey` (which re-decodes and re-imports on every call) and use `getNoteCryptoKey`. Also keep the returned `keyId`: `encryptString(key, text, aad, keyId)` writes `n1.<keyId>…` and `decryptString` accepts any key id that matches the cached one (so a rotated key id fails with a clear error, not "Unsupported key version k1").

### F3.3 AAD per field (M5)

`buildAAD(uid, pageId, field)` field becomes `"m:title" | "m:tags" | "m:excerpt" | "b" | "tpl"`. Reads try the new AAD first and fall back to the legacy `"m"` AAD, so pages already written still open; the next edit re-encrypts with the new AAD.

```ts
async function decryptMetaField(key: CryptoKey, text: string, uid: string, pageId: string, field: "title" | "tags" | "excerpt") {
  try { return await decryptString(key, text, buildAAD(uid, pageId, `m:${field}`)); }
  catch { return decryptString(key, text, buildAAD(uid, pageId, "m")); }   // legacy
}
```

### F3.4 `saveBody` with an expected revision

```ts
import { FirebaseError } from "firebase/app";

export class NoteConflictError extends Error { constructor() { super("Page changed elsewhere"); this.name = "NoteConflictError"; } }
export class NoteLoadError extends Error {
  constructor(public reason: "decrypt" | "drive" | "network", message: string) { super(message); this.name = "NoteLoadError"; }
}

const isPermissionDenied = (e: unknown) => e instanceof FirebaseError && e.code === "permission-denied";

export interface SaveResult { rev: number; store: "inline" | "drive"; storedBytes: number }

export async function saveBody(
  uid: string, pageId: string, content: unknown,
  opts: { expectedRev: number; store: "inline" | "drive" },
): Promise<SaveResult> {
  const key = await getNoteCryptoKey(uid);
  const { b, comp } = await encodeBody(content);
  const envelope = await encryptString(key, b, buildAAD(uid, pageId, "b"));
  const storedBytes = new TextEncoder().encode(envelope).length;
  const bodyRef = doc(db, "users", uid, BODIES_COLLECTION, pageId);
  const rev = opts.expectedRev + 1;

  try {
    if (opts.store === "drive") {
      // (a) Drive first, (b) pointer second, never remove the inline copy before both succeeded (v11.1 L5.3)
      const client = getBlobClient(uid);
      await client.write("page", pageId, { v: envelope, c: comp, s: 1 });
      await client.flush("page", pageId);
      await setDoc(bodyRef, { kind: "drive", key: pageId, version: String(rev), bytes: storedBytes, rev });
    } else {
      await setDoc(bodyRef, { kind: "inline", content: envelope, comp, bytes: storedBytes, rev });
    }
  } catch (err) {
    if (isPermissionDenied(err)) {
      // The rules reject a wrong rev. Tell a real conflict from a genuine denial.
      const current = await getDoc(bodyRef);
      const currentRev = current.exists() ? (current.data().rev as number) : 0;
      if (currentRev !== opts.expectedRev) throw new NoteConflictError();
    }
    throw err;
  }
  return { rev, store: opts.store, storedBytes };
}
```

Metadata ("last edited", excerpt, `bodyRef`) is written separately by `touchPage` (at most once per 2 minutes and on flush), not inside every body save.

### F3.5 `loadBody` that never lies

```ts
export interface LoadedBody { content: unknown | null; rev: number; store: "inline" | "drive" }

export async function loadBody(uid: string, pageId: string): Promise<LoadedBody> {
  const snap = await getDoc(doc(db, "users", uid, BODIES_COLLECTION, pageId));
  if (!snap.exists()) return { content: null, rev: 0, store: "inline" };       // a brand-new page: empty is correct
  const body = snap.data() as NotePageBody;
  const key = await getNoteCryptoKey(uid);
  const aad = buildAAD(uid, pageId, "b");
  try {
    if (body.kind === "inline") {
      const plain = await decryptString(key, body.content, aad);
      return { content: await decodeBody({ b: plain, comp: body.comp }), rev: body.rev, store: "inline" };
    }
  } catch { throw new NoteLoadError("decrypt", "This page could not be decrypted."); }

  const result = await getBlobClient(uid).readThrough("page", body.key);
  if (result.source === "none" || result.source === "error" || !result.json) {
    throw new NoteLoadError("drive", "Couldn't load this page from Google Drive.");
  }
  const blob = result.json as { v?: unknown; c?: "gz" | "none" };
  if (typeof blob.v !== "string") throw new NoteLoadError("drive", "Drive copy is not a valid page.");
  try {
    const plain = await decryptString(key, blob.v, aad);
    return { content: await decodeBody({ b: plain, comp: blob.c ?? "gz" }), rev: body.rev, store: "drive" };
  } catch { throw new NoteLoadError("decrypt", "This page could not be decrypted."); }
}
```

The same `comp` fix applies to `loadTemplateBody` / `createTemplate` (store `comp` in the template document or always force gzip-or-fail; do not hard-code).

### F3.6 Optional: binary envelope `n2` (M6)

Encrypt the gzip **bytes** directly (`n2.<keyId>.<iv>.<ct>`, plaintext = gzip bytes) and keep reading `n1`. Saves about 25 % of stored size. Worth doing only if you expect pages near the 20 KB stored limit; otherwise skip.

### F3.7 List query with a bound

```ts
export async function listPages(uid: string): Promise<NotePageMeta[]> {
  return cachedRead(`notes:${uid}:pages`, 10 * 60_000, async () => {
    const q = query(collection(db, "users", uid, PAGES_COLLECTION), orderBy("order"), limit(MAX_PAGES + 50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as NotePageMeta);
  });
}
```

`cachedRead`/`invalidate` already exist in `src/lib/readCache.ts`. Call `invalidate(\`notes:${uid}:\`)` after writes that the store does not mirror locally (F4 mirrors them, so normally never).

### Tests

Round trip with `expectedRev` (fake Firestore): save rev 0→1→2; stale rev → `NoteConflictError`; real denial → original error; `loadBody` of a missing doc returns `{content:null, rev:0}`; decrypt failure throws `NoteLoadError` (never returns null); concurrent key creation returns one key (use a fake Admin ref whose `create` rejects with code 6 the second time); legacy AAD fallback.

---

## STEP F4 — Store rewrite (reducer, optimistic updates, errors shown)

**Fixes:** B8, H3, M10. **Read cost:** one `listPages` per session (cached 10 min). Every action afterwards costs 0 reads.

### F4.1 Pure reducer — `src/lib/notes/pagesState.ts`

```ts
export type PagesAction =
  | { type: "set"; pages: NotePageMeta[] }
  | { type: "add"; page: NotePageMeta }
  | { type: "patch"; id: string; patch: Partial<NotePageMeta> }
  | { type: "patchMany"; patches: Array<{ id: string; patch: Partial<NotePageMeta> }> }
  | { type: "remove"; ids: string[] };

export function pagesReducer(pages: NotePageMeta[], a: PagesAction): NotePageMeta[] {
  switch (a.type) {
    case "set": return a.pages;
    case "add": return pages.some((p) => p.id === a.page.id) ? pages : [...pages, a.page];
    case "patch": return pages.map((p) => (p.id === a.id ? { ...p, ...a.patch } : p));
    case "patchMany": {
      const by = new Map(a.patches.map((x) => [x.id, x.patch]));
      return pages.map((p) => (by.has(p.id) ? { ...p, ...by.get(p.id) } : p));
    }
    case "remove": { const gone = new Set(a.ids); return pages.filter((p) => !gone.has(p.id)); }
  }
}
```

### F4.2 Provider shape

- Replace `useState<NotesState>` with `useReducer(pagesReducer)` for pages plus separate small `useState`s for `view`, `selectedPageId`, `expanded`, `sidebarOpen`, `loadError`.
- Provide actions through `useMemo` so the context value is stable; use a ref (`pagesRef.current = pages`) inside callbacks instead of listing `state.pages` in dependency arrays.
- Throw if used outside the provider: use `createContext<NotesState | null>(null)`.
- One helper wraps every write:

```ts
async function optimistic<T>(apply: PagesAction[], undo: PagesAction[], op: () => Promise<T>): Promise<T> {
  apply.forEach(dispatch);
  try { return await op(); }
  catch (err) { undo.forEach(dispatch); toast.error(messageOf(err)); throw err; }   // rethrow: callers must not show success
}
```

- Show `loadError` in `NotesWorkspace` with a Retry button; show write errors as toasts (already in `optimistic`).
- `createNewPage` computes the new `NotePageMeta` locally (the Timestamp comes from `Timestamp.now()`), dispatches `add`, then writes. No reload.
- `toggleFavorite`, `toggleArchive`, `rename` (meta) and `move` use `patch` + one `updateDoc`.
- `softDelete(id)`: one write on that page (`status: "trashed"`, `deletedAt`). Descendants are hidden by `isEffectivelyDeleted` (F5), so no cascade write.
- `restore(id)`: one write. If the parent is trashed, restore to root (`parentId: null`) and tell the user.
- `applyTemplate(existingPageId)` is **removed**; templates only create new pages (`createPageWithContent`).

### F4.3 Fix `updatePageMeta`

Stop setting `updatedAt` on structural changes (move, favorite, archive). `updatedAt` means "last edited text". Only the save controller touches it.

### Tests

Reducer: add/patch/remove/set, idempotent `add`; `optimistic` applies then undoes on failure and rethrows; no `listPages` call after an action (counting fake).

---

## STEP F5 — Tree logic, page tree UI, mobile drawer

**Fixes:** B9, B10, H1, H2, M9, M11.

### F5.1 Pure tree logic — extend `src/lib/notes/tree.ts`

```ts
export interface PageNode { id: string; parentId: string | null; order: number; status: "active" | "archived" | "trashed" }

export const indexById = <T extends { id: string }>(pages: T[]) => new Map(pages.map((p) => [p.id, p]));

/** Parent that really exists and does not create a loop; otherwise the page is shown as a root. */
export function effectiveParents(pages: PageNode[]): Map<string, string | null> {
  const byId = indexById(pages);
  const out = new Map<string, string | null>();
  for (const p of pages) {
    let parent = p.parentId && byId.has(p.parentId) ? p.parentId : null;
    // loop check
    const seen = new Set<string>([p.id]);
    let cur = parent;
    while (cur) {
      if (seen.has(cur)) { parent = null; break; }       // cycle: this page becomes a root
      seen.add(cur);
      cur = byId.get(cur)?.parentId ?? null;
      if (cur && !byId.has(cur)) break;
    }
    out.set(p.id, parent);
  }
  return out;
}

export function depthOf(pages: PageNode[], id: string): number {
  const parents = effectiveParents(pages);
  let d = 1, cur = parents.get(id) ?? null;
  while (cur && d <= MAX_DEPTH + 1) { d += 1; cur = parents.get(cur) ?? null; }
  return d;
}

export function subtreeHeight(pages: PageNode[], id: string): number {
  const kids = new Map<string, string[]>();
  const parents = effectiveParents(pages);
  for (const [child, parent] of parents) if (parent) (kids.get(parent) ?? kids.set(parent, []).get(parent)!).push(child);
  const walk = (n: string, depth: number): number =>
    depth > MAX_DEPTH + 1 ? depth : Math.max(depth, ...(kids.get(n) ?? []).map((c) => walk(c, depth + 1)));
  return walk(id, 1);
}

export function isEffectivelyHidden(pages: PageNode[], id: string, statuses = ["trashed"] as PageNode["status"][]): boolean {
  const byId = indexById(pages); const parents = effectiveParents(pages);
  for (let cur: string | null = id, guard = 0; cur && guard < 20; cur = parents.get(cur) ?? null, guard++) {
    const p = byId.get(cur); if (p && statuses.includes(p.status)) return true;
  }
  return false;
}

export type MoveCheck = { ok: true } | { ok: false; reason: "self" | "cycle" | "depth" | "missing" };
export function canMove(pages: PageNode[], id: string, newParentId: string | null): MoveCheck {
  if (newParentId === id) return { ok: false, reason: "self" };
  if (newParentId && !pages.some((p) => p.id === newParentId)) return { ok: false, reason: "missing" };
  if (newParentId) {
    // cycle: is newParent inside the subtree of id?
    const parents = effectiveParents(pages);
    for (let cur: string | null = newParentId, guard = 0; cur && guard < 50; cur = parents.get(cur) ?? null, guard++) {
      if (cur === id) return { ok: false, reason: "cycle" };
    }
  }
  const parentDepth = newParentId ? depthOf(pages, newParentId) : 0;
  if (parentDepth + subtreeHeight(pages, id) > MAX_DEPTH) return { ok: false, reason: "depth" };
  return { ok: true };
}

export function orderBetween(prev: number | null, next: number | null): number {
  if (prev === null && next === null) return 1000;
  if (prev === null) return next! / 2;
  if (next === null) return prev + 1000;
  return (prev + next) / 2;
}
export const needsRebalance = (orders: number[]) => orders.some((v, i) => i > 0 && v - orders[i - 1] < 1e-6);
export const rebalance = (ids: string[]) => ids.map((id, i) => ({ id, order: (i + 1) * 1000 }));

/** Indent: become the last child of the previous sibling. Outdent: become the next sibling of the parent. */
export function indentTarget(siblings: PageNode[], id: string): { parentId: string; order: number } | null { /* previous sibling + last child order + 1000 */ }
export function outdentTarget(pages: PageNode[], id: string): { parentId: string | null; order: number } | null { /* parent's next sibling gap */ }
```

(`indentTarget`/`outdentTarget` are small: take siblings sorted by `order`, find the index, compute `orderBetween`.) Rendering uses `effectiveParents`, so orphaned and looped pages show as roots, and `isEffectivelyHidden` removes trashed subtrees from the tree without writing to every descendant. Stored `depth` is no longer read anywhere (D52); `createPage` writes `depthOf(...) ` so the rules still pass.

### F5.2 Row menu instead of hover icons and drag and drop

In `PageTree.tsx`:

- remove the HTML5 drag handlers and the `GripVertical` (fixes H1 and the touch problem);
- each row has one always-visible `⋯` button (40 px target on touch) that opens the existing `DropdownMenu`: **New subpage, Rename, Favorite, Move to…, Move up, Move down, Indent, Outdent, Duplicate, Archive, Move to Trash**; every item calls a store action that already exists;
- **Rename** is inline (input in the row, Enter saves, Escape cancels) and calls `savePageText`;
- **Move to…** is a `Dialog` with a search box listing every page except the page and its subtree, with a "Top level" choice; it uses `canMove` and shows the reason when refused ("Can't move a page into its own subpage", "Too deeply nested");
- Up/Down swap `order` with the neighbour via `orderBetween`; if `needsRebalance` is true, write the rebalanced orders in one batch (≤ siblings);
- keyboard: `ArrowUp/Down` move focus, `ArrowRight` expands or goes to the first child, `ArrowLeft` collapses or goes to the parent, `Enter` opens, `Alt+ArrowUp/Down` moves, `F2` rename. Use `role="tree"`, `role="treeitem"` on the **row element only** and keep the `⋯` button a sibling element, not a child of the treeitem.
- decrypted titles: keep a `Map<pageId, {cipher, title, tags, excerpt}>` in the provider (F9.1) so the tree does not decrypt everything again on every change.

### F5.3 Filter the visible tree

```ts
const visible = pages.filter((p) => p.status === "active" && !isEffectivelyHidden(pages, p.id, ["trashed", "archived"]));
```

Archived pages get their own "Archive" view (F9). Trashed pages appear only in Trash, and a trashed page's children appear in Trash as "inside <title>" (they are listed once, under the trashed root).

### F5.4 Mobile drawer (B10)

`NotesWorkspace.tsx`:

```tsx
<aside className={cn(
  "z-40 flex w-72 flex-col border-r border-border bg-card transition-transform duration-200",
  "fixed inset-y-0 left-0 md:static md:translate-x-0",
  sidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
)}>…</aside>
{sidebarOpen && <button aria-label="Close page list" className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setSidebarOpen(false)} />}
```

Put a `Menu` button in the editor header with `className="md:hidden"` that opens the drawer, and close the drawer after selecting a page. On `md+` keep the collapse toggle but make the collapsed state a 0-width rail with just the expand button (the current 64 px empty column goes away). Offer "Hide app sidebar" through `AppShell` focus mode on narrow desktops (v11.1 L3.4).

### F5.5 Missing page (M11)

If `selectedPageId` is not in `pages` (or is effectively hidden) after the first load, show "This page was moved to Trash or doesn't exist" with buttons *Open Trash* and *Go to Note*, and set the URL to `/notes`.

### Tests

`tree.test.ts` additions: self-parent; cycle becomes roots; orphan becomes root; `depthOf` with 8 levels; `canMove` self/cycle/depth (moving a page with a 3-level subtree under a depth-6 parent is refused); trash inheritance; `orderBetween` at both ends; rebalance trigger; 500 pages build under 50 ms; indent/outdent targets.

---

## STEP F6 — Save controller, load safety, conflict banner

**Fixes:** B5, B6, H4. **Cost:** ≤ 6 body writes per minute while typing, 0 reads.

### F6.1 Pure controller — `src/lib/notes/saveController.ts`

```ts
export type SaveStatus = "saved" | "dirty" | "saving" | "offline" | "conflict" | "error" | "local-only";

export interface SaveDeps<T> {
  write(value: T, expectedRev: number): Promise<{ rev: number }>;   // throws NoteConflictError on conflict
  saveDraft(value: T): Promise<void>;
  clearDraft(): Promise<void>;
  isOnline(): boolean;
  onStatus(s: SaveStatus): void;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
  idleMs?: number;        // default 2000
  minIntervalMs?: number; // default 10000
  draftMs?: number;       // default 600
}

export function createSaveController<T>(deps: SaveDeps<T>, initial: { value: T; rev: number }) {
  const idle = deps.idleMs ?? 2000, gap = deps.minIntervalMs ?? 10000, draftGap = deps.draftMs ?? 600;
  let rev = initial.rev, saved = initial.value, latest = initial.value;
  let saveTimer: unknown, draftTimer: unknown, lastWrite = -Infinity;
  let busy: Promise<void> | null = null, conflict = false, failures = 0, disposed = false, localOnly = false;
  const same = (a: T, b: T) => JSON.stringify(a) === JSON.stringify(b);
  const dirty = () => !same(saved, latest);
  const stop = (h: unknown) => { if (h !== undefined) deps.clearTimer(h); };

  function schedule(ms: number) { stop(saveTimer); saveTimer = deps.setTimer(() => { saveTimer = undefined; void flush(); }, ms); }

  function change(value: T) {
    if (disposed) return;
    latest = value;
    stop(draftTimer);
    draftTimer = deps.setTimer(() => { draftTimer = undefined; void deps.saveDraft(latest); }, draftGap);
    if (conflict || localOnly) return;
    if (!dirty()) { deps.onStatus("saved"); return; }
    deps.onStatus("dirty");
    schedule(Math.max(idle, lastWrite + gap - deps.now()));
  }

  async function flush(): Promise<void> {
    stop(saveTimer); saveTimer = undefined;
    if (busy) await busy;
    if (conflict || localOnly || !dirty()) return;
    if (!deps.isOnline()) { deps.onStatus("offline"); if (!disposed) schedule(5000); return; }
    const value = latest;
    busy = (async () => {
      deps.onStatus("saving");
      try {
        const r = await deps.write(value, rev);
        rev = r.rev; saved = value; lastWrite = deps.now(); failures = 0;
        if (dirty()) { deps.onStatus("dirty"); if (!disposed) schedule(gap); }
        else { await deps.clearDraft(); deps.onStatus("saved"); }
      } catch (e) {
        if (e instanceof Error && e.name === "NoteConflictError") { conflict = true; deps.onStatus("conflict"); }
        else { failures += 1; deps.onStatus("error"); if (!disposed) schedule(Math.min(60_000, 2000 * 2 ** failures)); }
      } finally { busy = null; }
    })();
    await busy;
  }

  return {
    change, flush,
    hasUnsaved: dirty,
    rev: () => rev,
    setLocalOnly(v: boolean) { localOnly = v; deps.onStatus(v ? "local-only" : dirty() ? "dirty" : "saved"); if (!v && dirty()) schedule(0); },
    /** After the user chose "Load newer version" or "Save mine as a copy". */
    reset(next: { value: T; rev: number }) { conflict = false; rev = next.rev; saved = next.value; latest = next.value; deps.onStatus("saved"); },
    /** Call on unmount / pagehide: draft first (synchronous intent), then one flush. */
    async dispose() { disposed = true; stop(draftTimer); if (dirty()) await deps.saveDraft(latest).catch(() => {}); await flush(); stop(saveTimer); },
  };
}
```

This is a reference implementation: make it pass the tests below with a fake clock before wiring it in.

### F6.2 Wire into `PageEditor.tsx`

Remove `createPersister`, `pendingRef`, `dirtyRef`, the 1-second interval, `toast.success("Saved")` and the 800 ms draft timer. The editor's `onUpdate` calls `controller.change(editor.getJSON())`. Status chip text: Saved / Saving… / Unsaved / Offline / Conflict / Couldn't save (will retry) / Not saved to the cloud. Flush on `blur`, `visibilitychange` (hidden), `pagehide`, route change (unmount). `beforeunload` warns only when `controller.hasUnsaved()`. "Save now" calls `controller.flush()`.

### F6.3 Load safety (B5)

```ts
type LoadState = { kind: "loading" } | { kind: "ready"; rev: number; store: "inline" | "drive" } | { kind: "error"; message: string };
```

- `loadPageBody` rethrows; the editor sets `editable: false` while `loading` or `error`, shows the message and a **Retry** button, and **never** creates the controller until the state is `ready`.
- Draft recovery rule: use the local draft only if it is **newer than the last known save** (`draft.savedAt > page.updatedAt`) **and** differs from the cloud body; show a banner "Recovered unsaved text from this device — Keep / Discard" instead of silently replacing the cloud copy.

### F6.4 Conflict banner

When status is `conflict`: sticky banner "This page was changed in another tab or device." with **Load newer version** (reload body, keep the local text as a draft first, `controller.reset`) and **Save mine as a copy** (create a sibling page "<title> (conflict copy)" with the local JSON through `createPageWithContent`, then load the newer version). Nothing is overwritten silently.

### F6.5 Second tab guard

`navigator.locks?.request(\`note-page:${uid}:${pageId}\`, { ifAvailable: true }, …)`: if the lock is not granted, open the page read-only with "Open in another tab" and a *Take over* button. Fallback: `BroadcastChannel`. **(verify in Safari.)**

### F6.6 Metadata touch

`touchPage(uid, pageId, { excerptCiphertext?, bodyRef? })` runs at most every 2 minutes and on flush, and only when the excerpt changed (F9.2 computes it).

### Tests (fake clock/network)

Debounce and max rate (≤ 6 writes in 60 s); no write when unchanged; flush paths; backoff schedule; offline → online; conflict → no more writes until `reset`; failed write keeps the draft; two quick changes during an in-flight write produce a second write; `dispose` saves the draft even when the 600 ms timer had not fired; load error never starts the controller.

---

## STEP F7 — Large-page planner and dialog

**Fixes:** H6, M12 (and D54, D55).

### F7.1 `src/lib/notes/pageStorage.ts`

```ts
export type DriveStatus = "connected" | "needs_reconnect" | "none";
export type LargePref = "ask" | "drive" | "keep";
export type StoragePlan = "inline" | "hint" | "ask" | "drive" | "fallback-inline" | "local-only" | "too-large";

export const KB = 1024;
export const LIMITS = { inline: 16 * KB, hint: 20 * KB, firebaseChars: 60_000, firebaseStored: 50_000, hard: 5 * 1024 * KB } as const;

export function planPageStorage(i: {
  storedBytes: number; chars: number; driveStatus: DriveStatus; pref: LargePref; current: "inline" | "drive";
}): StoragePlan {
  if (i.storedBytes > LIMITS.hard) return "too-large";
  if (i.current === "drive") return i.driveStatus === "connected" ? "drive" : "local-only"; // never flip-flop back to Firebase silently
  if (i.storedBytes <= LIMITS.inline) return "inline";
  if (i.storedBytes <= LIMITS.hint) return "hint";
  const fits = i.chars <= LIMITS.firebaseChars && i.storedBytes <= LIMITS.firebaseStored;
  if (i.pref === "drive" && i.driveStatus === "connected") return "drive";
  if (i.pref === "keep") return fits ? "fallback-inline" : i.driveStatus === "connected" ? "ask" : "local-only";
  return "ask";
}
```

`storedBytes` is the real stored size (output of `encodeBody` + encryption), computed once per save, not the raw JSON size. If you would rather ask earlier (for example at 20 KB of *text*), change `LIMITS` in this one file.

### F7.2 Use it in the controller's `write`

`write(value, expectedRev)` encodes, calls `planPageStorage`, then: `inline`/`hint`/`fallback-inline` → `saveBody({store:"inline"})`; `drive` → `saveBody({store:"drive"})`; `ask` → set `askRequired` state **once per page per session** and return without writing (status `local-only`, draft kept); `local-only` → status `local-only` with the banner "Not saved to the cloud. Connect Google Drive."; `too-large` → toast "This page is too large; split it". Typing is never blocked and nothing is dropped.

### F7.3 Dialog

- Open it from the `ask` state, **not** from an interval. Closing the dialog with Escape sets "decide later" (status `local-only`, banner with a *Choose where to save* button); it does not re-open by itself.
- Hide **Keep in Firebase** when the page does not fit (`chars > 60000` or stored > 50,000); say why.
- Add a **Remember my choice** checkbox that writes `notesLargeBodies` as `"drive"` or `"keep"`.
- Switching to Drive follows the v11.1 order (Drive write → pointer write → then local state); a failure keeps the inline copy and the draft.
- Page menu shows "Stored in: Firebase (encrypted) / Google Drive" and **Move back to Firebase** when the page fits.

### F7.4 Preference migration

`src/lib/generalPrefs.ts`: `notesLargeBodies: "ask" | "drive" | "keep"`, default `"ask"`. In the normaliser accept the legacy booleans (`true` → `"drive"`, `false` → `"ask"`) so stored maps keep working; update the server whitelist and the General settings page (a select with the three options under *Study Materials / Notes*). The editor must read the pref, not write `true` the first time the user picks Drive.

### Tests

Planner table: every threshold edge × pref × drive status × current; hysteresis (already-Drive stays Drive); `ask` raised once; failed Drive write leaves the inline copy and the draft; remembered choice; reconnect path.

---

## STEP F8 — Templates, slash menu, URL safety

**Fixes:** B4, M1–M4.

### F8.1 Templates (`templates.ts`)

```ts
const text = (value: string, marks?: JsonNode[]): JsonNode | null =>
  value === "" ? null : { type: "text", text: value, ...(marks ? { marks } : {}) };
const paragraph = (...content: Array<JsonNode | null>): JsonNode => {
  const nodes = content.filter((n): n is JsonNode => n !== null);
  return nodes.length ? { type: "paragraph", content: nodes } : { type: "paragraph" };
};
```

The `table()` helper then builds `paragraph(text(cell))` and an empty cell becomes an empty paragraph. Replace `iso()`:

```ts
import { format } from "date-fns";
const iso = (date: Date) => format(date, "yyyy-MM-dd");   // local date, not UTC
```

`build(now)` must take the local `now` (`new Date()` in the browser). Add tests: no node of `type: "text"` with empty `text` anywhere (walk the JSON); `iso(new Date(2026, 4, 4, 1, 0))` is `2026-05-04` in any time zone (run with `TZ=Asia/Dhaka node --test`); every template has ≤ 20 KB; building twice returns independent objects.

### F8.2 Slash commands — `src/lib/notes/slashCommands.ts`

Pure data and filter, so it is testable without a DOM:

```ts
export interface SlashCommandDef { id: string; title: string; description: string; keywords: string[]; group: "Basic" | "Lists" | "Insert"; icon: string }

export const SLASH_COMMANDS: SlashCommandDef[] = [
  { id: "text", title: "Text", description: "Plain paragraph", keywords: ["paragraph", "p"], group: "Basic", icon: "¶" },
  { id: "h1", title: "Heading 1", description: "Large section title", keywords: ["h1", "title"], group: "Basic", icon: "H1" },
  /* h2, h3, quote, divider, code, callout … */
  { id: "bullet", title: "Bulleted list", description: "Simple list", keywords: ["ul", "bullets"], group: "Lists", icon: "•" },
  { id: "numbered", title: "Numbered list", description: "Ordered list", keywords: ["ol", "numbers"], group: "Lists", icon: "1." },
  { id: "todo", title: "To-do list", description: "Checklist with tick boxes", keywords: ["task", "checklist"], group: "Lists", icon: "☑" },
  { id: "table", title: "Table", description: "3 × 3 table", keywords: ["grid"], group: "Insert", icon: "▦" },
  { id: "toggle", title: "Toggle", description: "Collapsible section", keywords: ["details", "accordion"], group: "Insert", icon: "▸" },
  { id: "image", title: "Image (URL)", description: "Insert an https image", keywords: ["img", "picture"], group: "Insert", icon: "🖼" },
];

export function filterCommands(query: string): SlashCommandDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_COMMANDS;
  const words = q.split(/\s+/);
  const score = (c: SlashCommandDef) => {
    const t = c.title.toLowerCase();
    let s = 0;
    for (const w of words) {
      if (t.startsWith(w)) s += 3; else if (t.includes(w)) s += 2;
      else if (c.keywords.some((k) => k.startsWith(w))) s += 2;
      else if (c.description.toLowerCase().includes(w)) s += 1;
      else return 0;                       // every word must match something
    }
    return s;
  };
  return SLASH_COMMANDS.map((c) => ({ c, s: score(c) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.c);
}
```

Suggestion options: `startOfLine: false`, `allowSpaces: true`, and

```ts
allow: ({ state, range }) => {
  const $from = state.doc.resolve(range.from);
  const prev = range.from > $from.start() ? state.doc.textBetween(range.from - 1, range.from) : " ";
  return !$from.parent.type.name.includes("codeBlock") && /\s/.test(prev);   // empty block start or after a space
},
```

Keep the existing DOM-built list only if you do not have time for a React renderer; either way add: group headings, description line, `aria-activedescendant`, `max-height` with scroll, flip above when there is not enough room below (compare `rect.bottom + menuHeight` with `window.visualViewport?.height ?? innerHeight`), and a **"+" button** shown on an empty line that opens the same list so nobody has to memorise `/`. Rename `FloatingMenu.tsx` to `SelectionToolbar.tsx` (what it is) and add headings, text colour and alignment from the toolbar above the editor into it.

### F8.3 Callout block

```ts
import { Node, mergeAttributes } from "@tiptap/core";
export const Callout = Node.create({
  name: "callout", group: "block", content: "block+", defining: true,
  addAttributes() { return { emoji: { default: "💡" }, tone: { default: "info" } }; },
  parseHTML() { return [{ tag: "div[data-callout]" }]; },
  renderHTML({ HTMLAttributes }) { return ["div", mergeAttributes(HTMLAttributes, { "data-callout": "", class: "callout rounded-md border p-3" }), 0]; },
  addCommands() { return { setCallout: (attrs) => ({ commands }) => commands.wrapIn(this.name, attrs) }; },
});
```

(Declare the `setCallout` command in the module's `Commands` interface so TypeScript accepts it; add three tone styles to `globals.css` for light and dark.)

### F8.4 URL safety

Use the existing `src/lib/richTextUrls.ts` (read its exports first) for both Link and Image. Replace every `window.prompt` with a small `Popover` containing an input, an **Apply** button and the validation message ("Use an https:// address"). Images accept only `https:`; links accept `http`, `https`, `mailto`. Add the same validator to paste/drop handling so a pasted `<img src="data:…">` is dropped (copy the choices from `RichTextEditor.tsx`).

### Tests

`filterCommands` ranking ("head" → headings first, "heading 1" → Heading 1, no match → empty); each command's `run()` through the headless editor (happy-dom): output node types; callout JSON round trip; URL validator table.

---

## STEP F9 — Search, excerpt, favorites, recents, archive, trash, duplicate

**Fixes:** H8, H10, M7. **Cost:** 0 extra reads.

### F9.1 Decrypted metadata cache

In the provider keep `meta: Map<string, { cipher: string; title: string; tags: string[]; excerpt: string }>`. When `pages` changes, decrypt **only pages whose `titleCiphertext + tagsCiphertext + excerptCiphertext` key is new**, in one `Promise.all` using the cached `CryptoKey`. Everything else (tree, trash, favorites, recents, search) reads this map. Undecryptable pages get `title: "Can't decrypt this page"` and a warning icon; they never throw into the UI.

### F9.2 Excerpt and plain text

```ts
export function plainTextOf(node: unknown, maxChars = 1000): string {
  const out: string[] = []; let len = 0;
  const walk = (n: any) => {   // JSON from editor.getJSON(); keep `any` local to this pure helper, or type a minimal interface
    if (len >= maxChars || !n) return;
    if (typeof n.text === "string") { out.push(n.text); len += n.text.length; }
    for (const c of n.content ?? []) { walk(c); if (len >= maxChars) break; }
    if (["paragraph", "heading", "listItem", "taskItem", "tableCell", "tableHeader"].includes(n.type)) { out.push(" "); len += 1; }
  };
  walk(node);
  return out.join("").replace(/\s+/g, " ").trim().slice(0, maxChars);
}
```

(Replace `any` with a small `JsonNode` interface to respect the "no `as any`" rule.) `touchPage` writes the encrypted excerpt (≤ 1,000 chars, rules allow 5,000 ciphertext chars) at most every 2 minutes and on flush, only when it changed.

### F9.3 Search

- Debounce 150 ms, ignore stale results with a request counter, no spinner swap (keep the previous list while computing).
- Score: title match 3, tag match 2, excerpt match 1; results show title, breadcrumb (`Parent / Child`), a snippet around the match, and keyboard navigation (Up/Down/Enter/Escape).
- Optional (v11.1 L7.6b/c): on-device index of opened pages in IndexedDB, cleared on sign-out together with drafts (F10); "Index all pages" shows "This reads N pages once" and asks to confirm.

### F9.4 Favorites, Recent, Archive, tag filter

Derived from the in-memory list, **no queries**: *Favorites* (status active, `isFavorite`), *Recent* (top 10 by `updatedAt`), *Archive* view with **Restore**, and tag chips with a filter in the sidebar. Add the missing page header items from v11.1 L4.3: emoji icon from a small built-in list, breadcrumb, "Last edited <time>".

### F9.5 Trash

- Show the trashed *roots* only (a page whose ancestor is trashed is listed under it).
- Buttons: **Restore**, **Delete permanently** (confirm `Dialog`, states the page count including subpages), **Empty trash** (confirm, count). Replace `confirm()`.
- Purge order per page: Drive blob → body doc → page doc, in chunks of ≤ 400 per batch, **including all descendants**; a failure aborts and keeps the page (it is retried, nothing orphaned).
- Retention: when `/notes` opens, purge at most 20 pages trashed more than 30 days ago.

### F9.6 Duplicate

`duplicatePage(id, { withSubpages })`: decrypt meta and body, create the copy with `orderBetween(page.order, nextSibling.order)`, copy tags, title `"<title> (copy)"`, save the body through the same `planPageStorage` path (a Drive-backed page is copied through the blob client), cap 50 pages when `withSubpages`, re-encrypt with the new page id (the AAD includes the id).

### F9.7 Templates UI

*Templates* dialog gets a second tab **My templates** (list from `listTemplates`, limit 30, order in memory), **Save as template** in the page menu (encrypted, ≤ 20 KB, clear message otherwise), rename and delete. Using a template always creates a new page.

### Tests

Search scoring and stale-result handling; `plainTextOf` (nested lists, tables, long text); trash purge selection (expired only, max 20, includes descendants); duplicate id remap and re-encryption; tag filter.

---

## STEP F10 — Privacy cleanup

**Fixes:** H5.

`src/lib/notes/drafts.ts`:

```ts
export async function clearAllDrafts(): Promise<void> {
  try { const db = await openDb(); db?.close(); } catch { /* ignore */ }
  dbPromise = null;
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
```

Call it in `AuthProvider` next to `clearNoteKey()` and `clearLocalBlobs()` (line ~226), and also `clearDraft` after a **successful** save only (already the case). Drafts older than 30 days are deleted when the editor opens. Mention plaintext drafts in `docs/security.md` (threat model: device-local, removed on sign-out).

Test: after `clearAllDrafts`, `loadDraft` returns `null`.

---

## STEP F11 — Tests, rules emulator, docs

1. **Rules tests** (`@firebase/rules-unit-testing`, `firebase emulators:exec --only firestore "npm run test:rules"`, needs Java **(verify)**): the F1 case list plus: stale `rev` denied; `createdAt` change denied; oversize `content` denied; template `hasOnly`.
2. **New unit tests** listed in F2–F10.
3. **Regression:** video notes (`src/lib/firestore/notes.ts`, `users/{uid}/notes`) behave as before; `RichTextEditor` tests pass after the Tiptap pin.
4. **Performance numbers to report:** 500-page tree build; a 200 KB document; the editor chunk loads lazily (the main bundle does not grow); `lowlight` only when the editor opens.
5. **Docs:**
   - `docs/security.md`: threat model (what is encrypted, what is plaintext: structure fields, timestamps, sizes, drafts on the device), key handling, **D45** limits, **D51** (encrypted Drive copy), add `page` to the blob kinds list and the file-name pattern.
   - `docs/deploy.md`: `NOTES_ENCRYPTION_KEY` (and `_PREVIOUS`) on **both** Vercel and Hostinger with the same value, deploy order from F12, how to rotate.
   - `docs/firestore-budget.md`: Note rows from `window.__fsUsage()` on a real session (numbers, not guesses): open `/notes`, open a page, 10 minutes of typing, rename, move, favorite.
   - `docs/keyboard-shortcuts.md`: tree and editor shortcuts from F5/F8.
6. `grep -rn "as any\|: any" src/components/notes src/lib/notes src/lib/server/noteKeys.ts` must be empty in the touched files.
7. `npm run typecheck && npm run lint && npm test && npm run build`, real output.

---

## STEP F12 — Deploy order and smoke test

```bash
# 1. Rules first (they must compile, test in the emulator before this)
firebase use <your-project-id>
firebase deploy --only firestore:rules,firestore:indexes

# 2. NOTES_ENCRYPTION_KEY on BOTH hosts, same value (Vercel: Production + Preview, redeploy; Hostinger: Node app env, restart)

# 3. Deploy the app, then smoke-test
```

Smoke test (**verify**, on your real account): sign in → Note → new page → type → reload (text is back) → Firestore console shows ciphertext only → open the page in a second tab and edit both (conflict banner appears, nothing is lost) → paste a very large text (dialog appears once) → favorite a page and confirm in the Usage tab that **no** collection re-read happened → trash a parent with children (all leave the tree) → restore.

**Existing data:** pages and bodies created by the current code keep working: field names are unchanged, the legacy AAD fallback reads them, and stored `depth` is ignored. If a page was saved while `rev` was missing, the first save writes `rev: 1`; if the rules reject that, delete that one body document in the console (the page itself stays) and retype, or run a one-off script that sets `rev: 1`.

**Rollback:** redeploy the previous app; data stays encrypted and owner-only. Keep the old rules file from F0 in case the new rules need to be reverted.

---

## 6. Gap table against v11.1 (what is still missing after F1–F12)

| v11.1 item | After this roadmap |
|---|---|
| Page icon, breadcrumb, "Last edited" | **Done** (F9.4) |
| Selection toolbar, undo/redo buttons, text colour | **Done** (F8.2) |
| Table toolbar (add/remove row/column, header row, delete table) | **Gap**: only insert is available; add a small contextual toolbar when the cursor is in a table |
| Code block language picker + copy button | **Gap**: highlighting works, no picker/copy button |
| Block moves (`Alt+Shift+Up/Down`), duplicate block, "Turn into…" | **Gap**: not implemented; implement `moveBlock`/`convertBlock` helpers if wanted |
| Paste from Sheets/Excel into a table | **Gap (verify)** |
| "Index all pages" / on-device body search | **Optional** (F9.3) |
| Tree virtualisation above 100 visible rows | **Gap**: add `@tanstack/react-virtual` (already in the project) when a tree exceeds ~100 rows |
| `rewrapNoteKeys.ts` | **Done** (F3.1) |
| Drag and drop (L9) | **Intentionally deferred**; the HTML5 version is removed (H1) |

## 7. Manual test checklist

1. Fresh account: Note → create page → type → reload → text is back; Firestore shows ciphertext; no console errors from Tiptap.
2. Toggle (collapsible) block, table, task list, code block and callout all insert and survive reload.
3. All seven templates create a page with their content (check *Weekly Planner* and *Project Planner*).
4. Create 5 nested pages, move, rename, indent/outdent, up/down, Move to… (refuse a cycle and a depth-9 move).
5. Trash a parent: the whole subtree leaves the tree; restore; delete permanently (children go too).
6. Two tabs on one page: conflict banner, no lost text. Cut the network while typing, reconnect: saved.
7. Break the load on purpose (turn off the network, then open a page): error with Retry, editor disabled, nothing saved.
8. Large paste: dialog once; Drive / Keep / Connect behave as described; closing it does not re-open it.
9. Phone width (360 px): page list is a drawer, editor usable, `/` menu and "+" work with the keyboard open.
10. Sign out and open DevTools → Application → IndexedDB: no `study-lamp-note-drafts` database.
11. Firestore Usage tab during favorites/moves/renames: reads do not jump.
12. Video notes, summaries, study materials: unchanged.

## 8. Definition of done (every step)

1. `npm run typecheck` zero errors, `npm test` green, `npm run lint` runs, `npm run build` succeeds (**build not verified by me**).
2. The step's tests pass, including the new ones; nothing existing regressed.
3. No scope widened; no secret, key or note text logged or committed; no second editor; no new state library.
4. The report lists files changed (by folder structure), read/write cost, real command output and anything uncertain.

## 9. Quick summary

- **It type-checks and the 1346 existing tests pass, but the Note feature cannot work as shipped.** The rules file is missing a brace and denies the first body write; the editor crashes on mount (wrong `Details` imports); two templates open empty.
- **Data-safety risks:** a failed load can overwrite a page; no conflict detection; a first-use key race can create two data keys; plaintext drafts stay after sign-out.
- **Free-tier risk:** every tree action re-reads up to 500 pages; fix with a reducer and optimistic updates (0 reads per action).
- **UX gaps:** no phone layout, trashed pages stay in the tree, drag and drop moves the wrong page, no Move to / rename / indent, silent errors.
- **Fix order:** F1 rules and F2 editor first, then data layer, store, tree, autosave, storage planner, then polish and docs.
- **Not verified by me:** `next build`, browser behaviour, emulator, live Google, deploy.
