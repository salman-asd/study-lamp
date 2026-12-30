export type NoteBottomBarAction = "notes" | "replace" | "new" | "read" | "menu";

/** Return the ordered Notes bottom-bar items, omitting Replace when unavailable. */
export function getNoteBottomBarItems(hasReplace: boolean): NoteBottomBarAction[] {
  return hasReplace
    ? ["notes", "replace", "new", "read", "menu"]
    : ["notes", "new", "read", "menu"];
}

/**
 * Compute the horizontal center (px from viewport left) for the "New" popup menu
 * so it stays centered above the New button and clamped inside viewport margins.
 */
export function computeNewMenuCenterX({
  buttonLeft,
  buttonWidth,
  menuWidth,
  viewportWidth,
  margin = 16,
}: {
  buttonLeft: number;
  buttonWidth: number;
  menuWidth: number;
  viewportWidth: number;
  margin?: number;
}): number {
  const idealCenter = buttonLeft + buttonWidth / 2;
  const minCenter = margin + menuWidth / 2;
  const maxCenter = Math.max(minCenter, viewportWidth - margin - menuWidth / 2);
  return Math.round(Math.min(maxCenter, Math.max(minCenter, idealCenter)));
}
