# Study Lamp: fluid bottom nav transition prompt

Paste everything below into your coding agent · 31 December 2026

## Task and context

In the phone bottom bar, the active filled circle jumps from one icon to another. Make it glide and stretch like liquid from the old icon to the new one, start the moment the user taps, and never flash or restart when the page loads.

Stack, from package.json: Next 16.5.1 (App Router), React 19.2, Tailwind 4.3.5. Do not add an animation library.

Read first: `src/components/layout/BottomNav.tsx`, `AppShell.tsx`, `AppChromeContext.tsx`, `CreateSheet.tsx`, `useAutoHideChrome.ts`, `Sidebar.tsx`, `src/app/layout.tsx`, `src/app/globals.css`, `src/lib/navigation/navConfig.ts`, `src/components/auth/RequireAuth.tsx`, `src/components/notes/NotesRoute.tsx`.

## Root cause (fix this first)

Every page renders its own `<AppShell>`, and AppShell renders `<BottomNav>`. A route change therefore destroys the bar and builds a new one. The new active link is born already filled, so the existing `transition-[background-color]` has nothing to animate from. A sliding indicator added inside the current component would fail the same way.

## Step 1: keep one bar mounted across routes

- Split `BottomNav.tsx`. The `<nav>` pill moves to a new `PersistentBottomNav`, rendered once in the root layout inside the existing providers. The + button stays in AppShell with its CreateSheet logic and both `close()` effects.
- Add `src/lib/navigation/bottomNavStore.ts`, a small external store read with `useSyncExternalStore`. It holds `visible`, `hidden`, `menuAttention`, `openMenu` and `navElement`.
- AppShell publishes to the store in a layout effect. The bar publishes its DOM node back, so `useAutoHideChrome` still drives `--chrome-progress` on it.
- Each publisher uses an owner token, so the old page’s cleanup cannot hide the bar the new page just showed.
- When no AppShell is publishing (a Suspense fallback or skeleton), keep the last state for 300 ms before hiding. Hide at once on signed-out and public routes.
- The bar becomes `fixed`, with `bottom: calc(10px + env(safe-area-inset-bottom))`. Keep `md:hidden`, `print:hidden`, `data-chrome-bar="nav"` and all `data-tour` ids.
- Check stacking: the drawer (z-40), + menu dim (z-40), + button (z-45) and dialogs must stay above the bar.

## Step 2: one indicator, two edges

- Wrap the `<ul>` in a `relative w-max min-w-full` div. Put one `aria-hidden` span in it, behind the icons, so it scrolls with them.
- Measure the target link’s left and right edges relative to that wrapper. Set them as `--sl-ind-l` and `--sl-ind-r`.
- Remove `bg-primary/12` from the active link once the indicator is ready. Until the first measurement, keep it as a fallback so there is no empty frame.

```css
@property --sl-ind-l { syntax: "<length>"; inherits: false; initial-value: 0px; }
@property --sl-ind-r { syntax: "<length>"; inherits: false; initial-value: 0px; }

.sl-nav-indicator {
  position: absolute;
  top: 50%;
  height: 3rem;
  translate: 0 -50%;
  left: var(--sl-ind-l);
  width: calc(var(--sl-ind-r) - var(--sl-ind-l));
  border-radius: 999px;
  background: hsl(var(--primary) / 0.14);
  pointer-events: none;
}
.sl-nav-indicator[data-animate="true"][data-direction="right"] {
  transition:
    --sl-ind-r 260ms cubic-bezier(0.22, 1, 0.36, 1),
    --sl-ind-l 420ms cubic-bezier(0.34, 1.2, 0.64, 1),
    opacity 160ms ease-out;
}
.sl-nav-indicator[data-animate="true"][data-direction="left"] {
  transition:
    --sl-ind-l 260ms cubic-bezier(0.22, 1, 0.36, 1),
    --sl-ind-r 420ms cubic-bezier(0.34, 1.2, 0.64, 1),
    opacity 160ms ease-out;
}
```

The leading edge arrives first and the trailing edge follows, which gives the stretch. A second tap mid-flight continues from the current position.

## Step 3: react on tap

- On a plain left click, set `pendingHref`. The visual index is `pendingHref` if set, else the route’s active item.
- Ignore Ctrl, Cmd, Shift and middle clicks, and taps on the current route.
- Clear `pendingHref` when `pathname` changes, or after 8 s if navigation never finishes.
- `aria-current` keeps following the real `pathname`. Only the visuals are optimistic.

## Step 4: icon and press feedback

- Icon colour changes over 220 ms, matching the visual index.
- The newly active icon does one small pop: scale 1 → 1.12 → 1 over 320 ms.
- While pressed, the icon scales to 0.9.
- Stroke width still goes 1.8 → 2.4.

## Step 5: edge cases

| Case | Behaviour |
| --- | --- |
| First load | Indicator appears in place, no slide |
| Route outside the bar (Settings, Goals, a video page) | Indicator fades out where it is |
| Returning from such a route | Appears at the target without sliding, then animation is on again |
| Resize, rotation, font load | Re-measure with `ResizeObserver`, no animation |
| 320–360 px, bar scrolls | Scroll the visual target into view, smoothly unless reduced motion is on |
| Bar auto-hidden or keyboard open | Position stays correct when it returns |
| Menu button | Opens the drawer; the indicator does not move to it |
| Browser Back and Forward | Indicator glides to the new route |
| Reduced motion | Moves instantly, no pop or stretch |
| Browser without `@property` | Jumps to the right place and still works |

## Step 6: related polish

- Page content: keep the existing opacity-only `.page-enter` fade. A sliding page transform can break fixed and sticky children.
- Do not animate the drawer links or the desktop sidebar in this task. The sidebar also remounts per page, so it needs its own change.
- Keep the light and dark contrast of the active icon against the indicator.

## Tests and report

- Pure unit tests (`node:test`) for: visual index (pending, actual, not in bar), direction (left, right, none), whether to animate, and the store’s owner-token cleanup.
- Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. Report the real output.
- Check in a browser at 320, 360, 390, 430 and 767 px, light and dark, on a slow network: all six tabs, rapid taps, Back, scroll-hide, drawer, + menu, page tour, Notes editor.
- List the files changed and say what you could not check.

## Done when

1. The bar’s DOM node is the same before and after switching tabs (verify in DevTools).
2. The indicator starts moving within one frame of a tap and lands without a flash.
3. Auto-hide, the + button, the drawer and the tours work as before.
4. Desktop layout is unchanged.
