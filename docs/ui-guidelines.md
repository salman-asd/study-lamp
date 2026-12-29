# UI guidelines

## Layout
- Pages use `<Page width="narrow | form | content | full">` with one `<PageHeader>`. Never centre a page with `mx-auto`; titles must start at the same x.
- Titles have no icon and no subtitle line. Put the description in `info`, small status in `badge`, buttons in `actions`.
- There is no top header. Account, notifications, sync and theme live in `components/layout/SidebarFooter.tsx`.
- On phones (under 768 px), `BottomNav.tsx` overlays the bottom of `<main>` with Home, Playlists, a centre Create button, Study Materials and Note. The drawer omits those five navigation destinations while the bar is present; at 768 px and up the bar is hidden and the sidebar/rail takes over. Use `useHideBottomNav` or `<HideBottomNav />` on focused readers, note editors and selection modes.
- Create actions open through `CreateSheet.tsx`. Contextual actions are listed first, offline actions are disabled, and Android Back closes the sheet before navigation.
- Reserve the bar using `--bottom-nav-space` (already added to `<main>` padding and fixed hints). On phones the title bar reserves `--app-header-space` when present, while sticky elements inside `<main>` follow `--app-header-offset` (3rem while the title bar is shown, 0 while it is hidden). Both bars overlay `<main>` and translate out on downward scroll without changing padding; the bottom bar also hides while the on-screen keyboard is open.
- A page without a `PageHeader` must render `<MobileMenuButton />`, or phones cannot open the menu.

## Sizes
- Control height and text come from `--control-h` and `--control-text` (28px / 13px with a mouse, 40px / 14px on touch). Do not set `h-7` to `h-10` on buttons, inputs, selects or tabs.
- `size="xs"` is only for dense strips. Smallest text is `text-xs`.

## Colour and motion
- Use tokens (`text-warning`, `text-info`, `bg-success`), not raw palette classes.
- Motion answers an action and respects `prefers-reduced-motion`.

## Document reader
- On large screens wrap the viewer in `.reader-fill` and mark its scrolling area `data-reader-body`; do not add viewport `calc()` heights.
