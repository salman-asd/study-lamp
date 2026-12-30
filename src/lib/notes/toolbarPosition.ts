/**
 * Note selection toolbar placement preferences (v16 N6).
 * Stored per device in localStorage, never synced between devices.
 */

export type NoteToolbarPosition = "auto" | "top" | "bottom" | "floating";
export type ResolvedToolbarPosition = "top" | "bottom" | "floating";

export const TOOLBAR_POSITION_STORAGE_KEY = "sl.noteSelectionToolbarPosition";
export const TOOLBAR_PINNED_POSITION_KEY = "sl.noteSelectionToolbarPinned";
export const TOOLBAR_POSITION_CHANGED_EVENT = "study-lamp:note-toolbar-position-change";
export const TOOLBAR_DOCK_CHANGED_EVENT = "study-lamp:note-toolbar-dock-change";

export const TOOLBAR_POSITION_OPTIONS: Array<{ value: NoteToolbarPosition; label: string; hint: string }> = [
  { value: "auto", label: "Auto", hint: "Docked above the keyboard on phones and tablets; floating on desktop" },
  { value: "top", label: "Top", hint: "Docked at the top of the screen" },
  { value: "bottom", label: "Bottom", hint: "Docked above the keyboard at the bottom" },
  { value: "floating", label: "Floating", hint: "Next to the selected text; drag it by the grip" },
];

export function isNoteToolbarPosition(value: unknown): value is NoteToolbarPosition {
  return value === "auto" || value === "top" || value === "bottom" || value === "floating";
}

export function resolveToolbarPosition(
  preference: NoteToolbarPosition,
  coarsePointer: boolean,
): ResolvedToolbarPosition {
  if (preference === "auto") return coarsePointer ? "bottom" : "floating";
  return preference;
}

export interface Point {
  x: number;
  y: number;
}

export interface ViewportBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Keeps a floating toolbar fully inside the visible viewport after drag, resize or rotation. */
export function clampFloatingPosition(
  position: Point,
  bar: { width: number; height: number },
  viewport: ViewportBox,
  margin = 8,
): Point {
  const minX = viewport.left + margin;
  const minY = viewport.top + margin;
  const maxX = Math.max(minX, viewport.left + viewport.width - bar.width - margin);
  const maxY = Math.max(minY, viewport.top + viewport.height - bar.height - margin);
  return {
    x: Math.min(Math.max(minX, position.x), maxX),
    y: Math.min(Math.max(minY, position.y), maxY),
  };
}

export function getToolbarPositionPreference(): NoteToolbarPosition {
  if (typeof window === "undefined") return "auto";
  try {
    const raw = window.localStorage.getItem(TOOLBAR_POSITION_STORAGE_KEY);
    return isNoteToolbarPosition(raw) ? raw : "auto";
  } catch {
    return "auto";
  }
}

export function setToolbarPositionPreference(value: NoteToolbarPosition): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TOOLBAR_POSITION_STORAGE_KEY, value);
  } catch {
    // Ignore storage errors; the in-memory state still updates.
  }
  window.dispatchEvent(new Event(TOOLBAR_POSITION_CHANGED_EVENT));
}

export function getPinnedToolbarPosition(): Point | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(TOOLBAR_PINNED_POSITION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as Point).x === "number" &&
      typeof (parsed as Point).y === "number" &&
      Number.isFinite((parsed as Point).x) &&
      Number.isFinite((parsed as Point).y)
    ) {
      return { x: (parsed as Point).x, y: (parsed as Point).y };
    }
    return null;
  } catch {
    return null;
  }
}

export function setPinnedToolbarPosition(point: Point | null): void {
  if (typeof window === "undefined") return;
  try {
    if (point) window.localStorage.setItem(TOOLBAR_PINNED_POSITION_KEY, JSON.stringify(point));
    else window.localStorage.removeItem(TOOLBAR_PINNED_POSITION_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * True when an overlaid chrome element is mounted, visible, and interactive
 * (not display:none, visibility:hidden, opacity:0, inert, or chrome-hidden).
 */
export function isVisibleChromeElement(el: HTMLElement | null): el is HTMLElement {
  if (!el) return false;
  if (el.inert || el.hasAttribute("inert")) return false;
  if (el.getAttribute("data-chrome-inert") === "true") return false;
  if (el.getAttribute("data-chrome-hidden") === "true") return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  const style = getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
