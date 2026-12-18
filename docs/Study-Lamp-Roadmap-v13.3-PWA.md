# Study Lamp — Roadmap v13.3 (PWA: installable first, offline-shell second, push last)

Read from the repo (HEAD `9b48ad9`) and from the Next.js **16.5.1** docs shipped in the pinned package (`app/manifest`, PWA guide). Nothing was run. **(verify)** = needs a real device or browser.

---

## 1. Where the project stands

- No `manifest`, no `sw.js`, no PNG icons (`find` found none). `public/` holds only `wasm/`. The only icon is `src/app/icon.svg`.
- `src/app/layout.tsx` metadata has only `icons`; no `themeColor`, no `viewport`, no `appleWebApp`.
- `next.config.js`: CSP is **report-only** unless `CSP_MODE=enforce`; `worker-src 'self' blob:` is already allowed; `X-Frame-Options: SAMEORIGIN`.
- Firestore client is created with `initializeFirestore` and a local cache comment in `src/lib/firebase.ts` (which cache type: **verify**). That gives some offline reads without a service worker.
- Sign-in is `signInWithPopup` only (`AuthProvider.tsx` ~line 209).
- The app runs on **two hosts** (Vercel and Hostinger, same Firebase project). Each origin is installed separately.

## 2. What Next 16 documents (from the pinned tarball)

- Manifest: `app/manifest.ts` returning `MetadataRoute.Manifest` (name, short_name, start_url, `display: "standalone"`, colors, 192 and 512 PNG icons).
- Service worker: a plain file `public/sw.js`, registered on the client with `scope: "/"` and `updateViaCache: "none"`.
- Recommended headers for `/sw.js`: JavaScript content type, `Cache-Control: no-cache, no-store, must-revalidate`, and a strict CSP for the worker.
- Install prompts do not need offline support. Web Push on iOS works only for apps added to the home screen (iOS 16.4+).

## 3. Honest scope: what "offline" can mean here

| Works offline | Does not work offline |
|---|---|
| App shell (pages already visited), static assets, an "You are offline" page | Videos (external), Drive files and PDFs (signed URLs), AI features, notes (key comes from `/api/notes/key`), any `/api/*` call |
| Firestore data already cached by the SDK **(verify)** | New data from other devices |

So the PWA is mainly: **installable, fast to open, full-screen, safe when the network drops**. It is not an offline study app. Say so in the UI.

## 4. Decisions

- **PW-D1** Never cache: `/api/*`, Firebase endpoints, `*.googleapis.com`, Drive stream/thumbnail routes, YouTube, auth handler paths. Cache only `/_next/static/*`, icons, fonts and the offline page. HTML navigations are **network-first** with the offline page as fallback.
- **PW-D2** Hand-written service worker (about 80 lines), no Workbox, no `next-pwa` package (keeps the bundle and the supply chain small; `next-pwa` is also not built for Next 16 App Router **(verify)** if someone considers it).
- **PW-D3** One canonical install host. Tell the group which URL to install from; the other host works in a browser only.
- **PW-D4** Updates: new worker waits; the app shows "New version available · Reload" (never reloads silently while someone is typing a note).
- **PW-D5** Push notifications are a **later phase** (PW6), not part of the first release.
- **PW-D6** Do not widen CSP while it is report-only; add `manifest-src 'self'` and `worker-src` already exists.

## 5. Steps

| Step | Title | Risk |
|---|---|---|
| PW0 | Icons | none |
| PW1 | Manifest, viewport, theme colour | low |
| PW2 | Service worker, offline page, headers | medium |
| PW3 | Install UI and update prompt | low |
| PW4 | Sign-in inside the installed app | **medium-high** |
| PW5 | Share target and app shortcuts | low |
| PW6 | Web Push (optional, later) | high |
| PW7 | Tests and docs | low |

### PW0 — Icons

Create from `src/app/icon.svg` (tools: `sharp` or Inkscape; not run): `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (logo inside the central 80 % safe zone), `apple-touch-icon.png` (180 × 180, **no transparency**, iOS fills transparent areas black). Use the brass accent and pine primary colours from `globals.css` (`--primary: 160 45% 20%`, `--accent: 38 68% 55%`).

### PW1 — Manifest and metadata

```
Read first: node_modules/next/dist/docs/01-app/**/manifest* (AGENTS.md requires reading the Next docs before
touching config), src/app/layout.tsx, src/app/globals.css (tokens).
1. src/app/manifest.ts: name "Study Lamp", short_name "Study Lamp", description from the project,
   start_url "/dashboard", scope "/", display "standalone", background_color = light background,
   theme_color = pine primary, icons (192, 512, maskable 512), categories ["education"],
   shortcuts: Continue Learning (/learning), Goals (/goals), Library (/library).
2. layout.tsx: export const viewport = { themeColor: [{media:"(prefers-color-scheme: light)", color:...},
   {media:"(prefers-color-scheme: dark)", color:...}], width, initialScale, viewportFit:"cover" };
   metadata.appleWebApp = { capable: true, title: "Study Lamp", statusBarStyle: "default" };
   metadata.icons.apple = "/icons/apple-touch-icon.png".
3. Safe areas: header and bottom sheets use env(safe-area-inset-*) (viewportFit cover needs it) - verify on iOS.
4. Is start_url "/dashboard" behind login? It redirects to sign-in when signed out; confirm no redirect loop.
```

### PW2 — Service worker

```
Files: public/sw.js, src/app/offline/page.tsx (static), next.config.js headers.
sw.js rules:
- const VERSION = "sl-1"; precache ["/offline", icons]; on activate delete caches with another prefix version.
- fetch handler:
  * non-GET or cross-origin -> do nothing (browser default).
  * path startsWith /api/ or /__/auth or contains "firebase" -> do nothing.
  * /_next/static/ and /icons/ -> cache-first (immutable).
  * navigation requests (request.mode === "navigate") -> network-first; on failure return caches.match("/offline").
  * everything else -> do nothing.
- No skipWaiting by default; listen for message {type:"SKIP_WAITING"} from the app (PW-D4).
next.config.js headers for /sw.js: Content-Type application/javascript; charset=utf-8,
Cache-Control no-cache, no-store, must-revalidate, Content-Security-Policy "default-src 'self'; script-src 'self'".
Registration: a small client component <ServiceWorkerRegister/> mounted in the root layout; only in production
(process.env.NODE_ENV === "production"), with { scope: "/", updateViaCache: "none" }.
```
Danger to test: a cached HTML shell that points to old `_next/static` hashes. Network-first for navigations avoids it; keep the cache version bump in the release checklist.

### PW3 — Install and update UI

- `useInstallPrompt` hook: captures `beforeinstallprompt` (Chromium), exposes `canInstall`, `promptInstall()`, `isStandalone` (`matchMedia('(display-mode: standalone)')`, plus `navigator.standalone` on iOS).
- Settings → General gets an **App** card: "Install Study Lamp" button (Chromium), iOS hint "Share → Add to Home Screen", status "Installed".
- Optional dismissible banner on the dashboard after the 3rd visit; remembers dismissal in `localStorage` (try/catch).
- Update toast via `registration.waiting` + `SKIP_WAITING` + `controllerchange` reload.
- Offline indicator: small header pill when `navigator.onLine === false`; disable AI and upload buttons with a tooltip.

### PW4 — Sign-in in the installed app (highest risk)

`signInWithPopup` inside an installed iOS PWA is known to be unreliable **(verify on a real iPhone)**. Plan:

1. Test first on Android Chrome (installed), iOS Safari (installed), desktop Chrome (installed).
2. If popup fails in standalone mode, use `signInWithRedirect` when `isStandalone` is true. Redirect flow with `authDomain` different from the app domain can break on browsers that block third-party storage; Firebase documents hosting the auth handler on the app's own domain as the fix **(verify current guidance before changing)**. With two hosts, this needs `authDomain` per host and both authorized in Firebase Auth settings.
3. Keep popup for normal browser tabs (no regression).

### PW5 — Share target and shortcuts (Android Chrome, **verify** support)

- Manifest `share_target`: `action: "/capture"`, `method: "GET"`, params `title`, `text`, `url`. The `/capture` page (signed-in) shows a dialog: "Add video to playlist…", "Save link to Saved", "Make a note" and uses the same code paths as the extension (v13.4).
- iOS has no Web Share Target; the extension and the in-app "Quick add" remain the path there.

### PW6 — Web Push (optional, later)

Use cases that fit the project: goal behind pace (already computed by `findGoalsBehindPace`), daily "continue learning" nudge. Needs: VAPID keys (new secrets), `PushSubscription` store `users/{uid}/pushSubs/{id}` (endpoint hash as id, ≤ 5 devices), a sender, and a **scheduler**: Spark has no scheduled functions; Vercel cron or Hostinger cron could call a protected route daily **(verify free-plan limits and keep one sender host only so users are not notified twice)**. Ask for permission only after a click, never on load. Respect "quiet hours". Treat as a separate project after PW0–PW5 are stable.

### PW7 — Tests and docs

- Pure helpers: `shouldHandleRequest(url, method, mode)` extracted into `src/lib/swRouting.ts` and imported by a test (the worker file keeps a copy or is built from it **(decide when implementing)**), install-state detection, update-state machine.
- Docs: `docs/deploy.md` (icons, canonical host, SW cache version bump on release, `bom1` vs `sin1` region mismatch with `vercel.json`), `docs/security.md` (what the SW never caches).
- Lighthouse PWA audit and Chrome DevTools → Application → Manifest check **(not run)**.

## 6. Cost

No Firestore change for PW0–PW5. PW6 adds ≤ 5 small docs per user and one read per send.

## 7. Manual test checklist

1. Chrome desktop and Android: install prompt appears; app opens standalone with pine theme colour.
2. iPhone: Add to Home Screen; icon is not black-cornered; sign-in works (PW4).
3. Turn network off: shell pages load or the offline page appears; no API error spam; no stale login state shown as success.
4. Release a new build: update toast appears, reload gets new assets, no white screen.
5. Open `/api/...` in DevTools Network: never served from the service worker.
6. Light and dark theme-colour, safe-area padding on a notched phone.
