/**
 * Keyboard shortcuts: ONE registry (SHORTCUTS) feeds the key handler, the help dialog and the docs,
 * so the three can never drift apart. Everything in this file is pure (no DOM, no React) so it can be
 * unit-tested; the DOM wiring lives in components/shortcuts/ShortcutsProvider.tsx.
 *
 * Rules (see docs/keyboard-shortcuts.md):
 *  - A shortcut never fires while the user types (input, textarea, select, contenteditable).
 *  - Combos with Ctrl / Cmd / Alt are never touched, so browser and OS shortcuts keep working.
 *  - Arrow Up / Down are NOT taken over (they scroll the page); volume uses Shift + Up / Down.
 */

export type ShortcutScope = "global" | "player";
export type ShortcutGroup = "Video player" | "Playlist" | "Quick actions" | "Go to";

export interface ShortcutDef {
  /** Stable action id. "player.*" acts on the active player, "nav.*" navigates, the rest call a registered handler. */
  id: string;
  /** Alternative bindings. A binding is a key sequence of one token, or two tokens ("g" then "d"). */
  bindings: string[][];
  label: string;
  group: ShortcutGroup;
  scope: ShortcutScope;
  /** Extra value for the action (digit shortcuts: 0 to 9 = 0% to 90%). */
  arg?: number;
  /** Navigation target for nav.* ids. */
  href?: string;
  /** True when holding the key down should repeat the action (seeking, volume). */
  repeat?: boolean;
}

const NAV: Array<{ key: string; label: string; href: string }> = [
  { key: "d", label: "Go to Home", href: "/dashboard" },
  { key: "p", label: "Go to Playlists", href: "/playlists" },
  { key: "l", label: "Go to Library", href: "/library" },
  { key: "m", label: "Go to Study Materials", href: "/study-materials" },
  { key: "c", label: "Go to Continue Learning", href: "/learning?tab=continue" },
  { key: "w", label: "Go to Watch Later", href: "/learning?tab=watch-later" },
  { key: "f", label: "Go to Favorites", href: "/learning?tab=favorites" },
  { key: "o", label: "Go to Goals", href: "/goals" },
  { key: "r", label: "Go to Roadmap", href: "/roadmap" },
  { key: "b", label: "Go to Saved", href: "/saved" },
  { key: "s", label: "Go to Settings", href: "/settings/general" },
];

const PERCENT_JUMPS: ShortcutDef[] = Array.from({ length: 10 }, (_, digit) => ({
  id: `player.percent${digit}`,
  bindings: [[String(digit)]],
  label: digit === 0 ? "Jump to the start" : `Jump to ${digit * 10}% of the video`,
  group: "Video player" as const,
  scope: "player" as const,
  arg: digit,
}));

export const SHORTCUTS: ShortcutDef[] = [
  { id: "player.togglePlay", bindings: [["space"], ["k"]], label: "Play / pause", group: "Video player", scope: "player" },
  { id: "player.back10", bindings: [["j"]], label: "Back 10 seconds", group: "Video player", scope: "player", repeat: true },
  { id: "player.forward10", bindings: [["l"]], label: "Forward 10 seconds", group: "Video player", scope: "player", repeat: true },
  { id: "player.back5", bindings: [["left"]], label: "Back 5 seconds", group: "Video player", scope: "player", repeat: true },
  { id: "player.forward5", bindings: [["right"]], label: "Forward 5 seconds", group: "Video player", scope: "player", repeat: true },
  { id: "player.volumeUp", bindings: [["shift+up"]], label: "Volume up", group: "Video player", scope: "player", repeat: true },
  { id: "player.volumeDown", bindings: [["shift+down"]], label: "Volume down", group: "Video player", scope: "player", repeat: true },
  { id: "player.mute", bindings: [["m"]], label: "Mute / unmute", group: "Video player", scope: "player" },
  { id: "player.fullscreen", bindings: [["f"]], label: "Full screen", group: "Video player", scope: "player" },
  { id: "player.speedDown", bindings: [["<"], ["["]], label: "Slower", group: "Video player", scope: "player" },
  { id: "player.speedUp", bindings: [[">"], ["]"]], label: "Faster", group: "Video player", scope: "player" },
  { id: "player.bookmark", bindings: [["b"]], label: "Bookmark this moment", group: "Video player", scope: "player" },
  ...PERCENT_JUMPS,

  { id: "video.next", bindings: [["shift+n"]], label: "Next video in the playlist", group: "Playlist", scope: "player" },
  { id: "video.prev", bindings: [["shift+p"]], label: "Previous video in the playlist", group: "Playlist", scope: "player" },

  { id: "app.addVideo", bindings: [["a"]], label: "Save a video", group: "Quick actions", scope: "global" },
  { id: "app.addPlaylist", bindings: [["c"]], label: "Create a playlist", group: "Quick actions", scope: "global" },
  { id: "app.focusSearch", bindings: [["/"]], label: "Search", group: "Quick actions", scope: "global" },
  { id: "app.help", bindings: [["?"]], label: "Show keyboard shortcuts", group: "Quick actions", scope: "global" },

  ...NAV.map((item): ShortcutDef => ({
    id: `nav.${item.key}`,
    bindings: [["g", item.key]],
    label: item.label,
    group: "Go to",
    scope: "global",
    href: item.href,
  })),
];

export const GROUP_ORDER: ShortcutGroup[] = ["Video player", "Playlist", "Quick actions", "Go to"];

/** Time allowed between the two keys of a sequence such as "g" then "d". */
export const SEQUENCE_TIMEOUT_MS = 1000;

// ---------------------------------------------------------------------------------------------
// Key normalizing
// ---------------------------------------------------------------------------------------------

export interface KeyInfo {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

const NAMED_KEYS: Record<string, string> = {
  " ": "space",
  Spacebar: "space",
  Escape: "escape",
  Esc: "escape",
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  Home: "home",
  End: "end",
  Enter: "enter",
  Tab: "tab",
  Backspace: "backspace",
  Delete: "delete",
  PageUp: "pageup",
  PageDown: "pagedown",
};

/**
 * Turns a keyboard event into one token: "k", "space", "left", "shift+n", "?".
 * Returns null for modifier-only presses, dead keys, and any combo that uses Ctrl, Cmd or Alt
 * (those belong to the browser and the OS, so we never claim them).
 */
export function normalizeKey(info: KeyInfo): string | null {
  if (info.ctrlKey || info.metaKey || info.altKey) return null;
  let key = info.key;
  if (!key || key === "Unidentified" || key === "Dead" || key === "Shift" || key === "Control" || key === "Alt" || key === "Meta" || key === "CapsLock") {
    return null;
  }

  const named = NAMED_KEYS[key];
  if (named) return info.shiftKey ? `shift+${named}` : named;

  if (key.length !== 1) return null; // F-keys, media keys, etc.

  // Non-Latin layouts (for example a Bangla keyboard): fall back to the physical key for letters.
  if (/\p{L}/u.test(key) && !/^[a-zA-Z]$/.test(key)) {
    const match = /^Key([A-Z])$/.exec(info.code ?? "");
    if (!match) return null;
    key = match[1];
  }

  if (/^[a-zA-Z]$/.test(key)) {
    const letter = key.toLowerCase();
    return info.shiftKey ? `shift+${letter}` : letter;
  }
  // Digits and symbols: the character itself already carries the shift state ("?", "<", ">").
  return key;
}

// ---------------------------------------------------------------------------------------------
// Where a key press landed
// ---------------------------------------------------------------------------------------------

export interface TargetInfo {
  tagName: string;
  isContentEditable: boolean;
  role?: string | null;
}

/** True when the user is typing, so a plain key must stay a plain key. */
export function isTypingTarget(target: TargetInfo | null): boolean {
  if (!target) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (target.isContentEditable) return true;
  return target.role === "textbox" || target.role === "combobox" || target.role === "searchbox";
}

/** Controls where Space / Enter already mean "press this button". */
export function isActivatableTarget(target: TargetInfo | null): boolean {
  if (!target) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "button" || tag === "a" || tag === "summary") return true;
  const role = target.role ?? "";
  return ["button", "link", "tab", "checkbox", "switch", "menuitem", "option", "radio", "slider"].includes(role);
}

// ---------------------------------------------------------------------------------------------
// Matching (single keys and two-key sequences)
// ---------------------------------------------------------------------------------------------

export interface SequenceState {
  pending: string | null;
  at: number;
}
export const IDLE_SEQUENCE: SequenceState = { pending: null, at: 0 };

export interface ResolveResult {
  def: ShortcutDef | null;
  state: SequenceState;
  /** True when the key was the first half of a sequence (it must not be treated as anything else). */
  waiting: boolean;
}

/**
 * Looks up the shortcut for one normalized key.
 * `isAvailable` lets the caller hide shortcuts that currently have nothing to act on (for example the
 * player keys on a page without a player), so those keys keep their normal browser behaviour.
 */
export function resolveKey(
  token: string,
  state: SequenceState,
  now: number,
  isAvailable: (def: ShortcutDef) => boolean,
  defs: ShortcutDef[] = SHORTCUTS,
): ResolveResult {
  const usable = defs.filter(isAvailable);

  if (state.pending !== null && now - state.at <= SEQUENCE_TIMEOUT_MS) {
    const second = usable.find((def) => def.bindings.some((b) => b.length === 2 && b[0] === state.pending && b[1] === token));
    if (second) return { def: second, state: IDLE_SEQUENCE, waiting: false };
  }

  const single = usable.find((def) => def.bindings.some((b) => b.length === 1 && b[0] === token));
  if (single) return { def: single, state: IDLE_SEQUENCE, waiting: false };

  const startsSequence = usable.some((def) => def.bindings.some((b) => b.length === 2 && b[0] === token));
  if (startsSequence) return { def: null, state: { pending: token, at: now }, waiting: true };

  return { def: null, state: IDLE_SEQUENCE, waiting: false };
}

/** Finds bindings that would fire on the same key in the same scope. Used by the tests. */
export function findDuplicateBindings(defs: ShortcutDef[] = SHORTCUTS): string[] {
  const seen = new Map<string, string>();
  const duplicates: string[] = [];
  for (const def of defs) {
    for (const binding of def.bindings) {
      const slot = `${binding.join(" ")}`;
      const owner = seen.get(slot);
      if (owner && owner !== def.id) duplicates.push(`${slot}: ${owner} and ${def.id}`);
      else seen.set(slot, def.id);
    }
  }
  return duplicates;
}

// ---------------------------------------------------------------------------------------------
// Help dialog labels
// ---------------------------------------------------------------------------------------------

const KEY_LABELS: Record<string, string> = {
  space: "Space",
  left: "←",
  right: "→",
  up: "↑",
  down: "↓",
  escape: "Esc",
  home: "Home",
  end: "End",
  shift: "Shift",
};

/** "shift+n" -> ["Shift", "N"]; "left" -> ["←"]. One entry per keycap. */
export function keyCaps(token: string): string[] {
  return token.split("+").map((part) => KEY_LABELS[part] ?? (part.length === 1 ? part.toUpperCase() : part));
}

export function groupShortcuts(defs: ShortcutDef[] = SHORTCUTS): Array<{ group: ShortcutGroup; items: ShortcutDef[] }> {
  return GROUP_ORDER
    .map((group) => ({ group, items: defs.filter((def) => def.group === group) }))
    .filter((entry) => entry.items.length > 0);
}

/**
 * The ten digit shortcuts would fill the help dialog, so they are shown as one row: "0 – 9".
 * Everything else is shown as is.
 */
export function helpRows(defs: ShortcutDef[] = SHORTCUTS): ShortcutDef[] {
  const rows: ShortcutDef[] = [];
  for (const def of defs) {
    if (def.id.startsWith("player.percent")) {
      if (def.arg === 0) rows.push({ ...def, id: "player.percent", bindings: [["0", "9"]], label: "Jump to 0% – 90% of the video" });
      continue;
    }
    rows.push(def);
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------
// Player math
// ---------------------------------------------------------------------------------------------

export function clampSeek(current: number, delta: number, duration: number): number {
  const target = (Number.isFinite(current) ? current : 0) + delta;
  const max = Number.isFinite(duration) && duration > 0 ? duration : Number.POSITIVE_INFINITY;
  // Stay a hair before the very end so a seek never fakes a "video ended" event.
  const ceiling = Number.isFinite(max) ? Math.max(0, max - 0.5) : max;
  return Math.min(Math.max(0, target), ceiling);
}

export function seekToFraction(fraction: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const clamped = Math.min(Math.max(fraction, 0), 0.99);
  return clamped * duration;
}

export function clampVolume(current: number, delta: number): number {
  const base = Number.isFinite(current) ? current : 100;
  return Math.min(100, Math.max(0, Math.round(base + delta)));
}

export const DEFAULT_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/** Next slower (-1) or faster (+1) speed from the player's own list. Stays at the end of the list. */
export function stepSpeed(current: number, direction: 1 | -1, rates: number[] = DEFAULT_SPEEDS): number {
  const sorted = [...rates].filter((rate) => Number.isFinite(rate) && rate > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return current;
  if (direction === 1) return sorted.find((rate) => rate > current + 1e-6) ?? sorted[sorted.length - 1];
  const slower = sorted.filter((rate) => rate < current - 1e-6);
  return slower.length > 0 ? slower[slower.length - 1] : sorted[0];
}

export function formatSeekFlash(delta: number): string {
  return `${delta > 0 ? "+" : "−"}${Math.abs(delta)}s`;
}

export function formatSpeedFlash(rate: number): string {
  return `${Number(rate.toFixed(2))}x`;
}
