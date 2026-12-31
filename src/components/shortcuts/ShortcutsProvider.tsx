"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { getActivePlayer } from "@/lib/playerControl";
import {
  IDLE_SEQUENCE, isActivatableTarget, isTypingTarget, normalizeKey, resolveKey,
  type SequenceState, type ShortcutDef, type TargetInfo,
} from "@/lib/shortcuts";
import { ShortcutsHelpDialog } from "./ShortcutsHelpDialog";

/** Actions that a page or the header provides. Everything else (player, navigation, help) is built in. */
export type HandlerId = "app.addVideo" | "app.addPlaylist" | "video.next" | "video.prev" | "player.bookmark";

const STORAGE_KEY = "sl:shortcuts:enabled";

// The on/off choice lives in this browser's localStorage and is read through useSyncExternalStore,
// so it is correct on the first client render and stays in sync across tabs.
const enabledListeners = new Set<() => void>();
let enabledFallback = true; // used only when localStorage is blocked

function subscribeEnabled(callback: () => void): () => void {
  enabledListeners.add(callback);
  const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY || event.key === null) callback(); };
  window.addEventListener("storage", onStorage);
  return () => {
    enabledListeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

function readEnabled(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return enabledFallback;
  }
}

function writeEnabled(next: boolean): void {
  enabledFallback = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
  } catch { /* Not saved, but the choice still applies until the page reloads. */ }
  enabledListeners.forEach((callback) => callback());
}

interface ShortcutsContextValue {
  enabled: boolean;
  setEnabled: (next: boolean) => void;
  openHelp: () => void;
  register: (id: HandlerId, handler: () => void) => () => void;
}

const ShortcutsContext = React.createContext<ShortcutsContextValue>({
  enabled: true,
  setEnabled: () => undefined,
  openHelp: () => undefined,
  register: () => () => undefined,
});

export function useShortcuts(): ShortcutsContextValue {
  return React.useContext(ShortcutsContext);
}

/** Registers an action while the component is mounted. Pass null to make the shortcut do nothing. */
export function useShortcutHandler(id: HandlerId, handler: (() => void) | null): void {
  const { register } = useShortcuts();
  const handlerRef = React.useRef(handler);
  React.useEffect(() => { handlerRef.current = handler; });
  const active = handler !== null;
  React.useEffect(() => {
    if (!active) return;
    return register(id, () => handlerRef.current?.());
  }, [id, active, register]);
}

function describeTarget(target: EventTarget | null): TargetInfo | null {
  if (!(target instanceof HTMLElement)) return null;
  return { tagName: target.tagName, isContentEditable: target.isContentEditable, role: target.getAttribute("role") };
}

/** A dialog, menu, select list or guided-tour popover is open: the page behind it must not react to keys. */
function overlayIsOpen(): boolean {
  return document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"], .driver-popover',
  ) !== null;
}

export function ShortcutsProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user } = useAuth();
  const enabled = React.useSyncExternalStore(subscribeEnabled, readEnabled, () => true);
  const [helpOpen, setHelpOpen] = React.useState(false);
  const handlers = React.useRef(new Map<HandlerId, () => void>());
  const sequence = React.useRef<SequenceState>(IDLE_SEQUENCE);

  // The key handler is attached once; it reads the latest values through these refs.
  const enabledRef = React.useRef(enabled);
  const helpOpenRef = React.useRef(helpOpen);
  const signedInRef = React.useRef(false);
  const routerRef = React.useRef(router);
  React.useEffect(() => {
    enabledRef.current = enabled;
    helpOpenRef.current = helpOpen;
    signedInRef.current = !!user;
    routerRef.current = router;
  });

  const setEnabled = React.useCallback((next: boolean) => {
    sequence.current = IDLE_SEQUENCE;
    writeEnabled(next);
  }, []);

  const openHelp = React.useCallback(() => setHelpOpen(true), []);

  const register = React.useCallback((id: HandlerId, handler: () => void) => {
    handlers.current.set(id, handler);
    return () => {
      if (handlers.current.get(id) === handler) handlers.current.delete(id);
    };
  }, []);

  React.useEffect(() => {
    function isAvailable(def: ShortcutDef): boolean {
      if (def.displayOnly || def.scope === "display") return false;
      if (def.id === "player.bookmark") return getActivePlayer() !== null && handlers.current.has("player.bookmark");
      if (def.id.startsWith("player.")) return getActivePlayer() !== null;
      if (def.id.startsWith("nav.")) return signedInRef.current;
      if (def.id === "app.help") return true;
      return handlers.current.has(def.id as HandlerId);
    }

    function run(def: ShortcutDef): void {
      if (def.id.startsWith("player.")) {
        const player = getActivePlayer();
        if (!player) return;
        switch (def.id) {
          case "player.togglePlay": player.togglePlay(); break;
          case "player.back10": player.seekBy(-10); break;
          case "player.forward10": player.seekBy(10); break;
          case "player.back5": player.seekBy(-5); break;
          case "player.forward5": player.seekBy(5); break;
          case "player.volumeUp": player.changeVolume(5); break;
          case "player.volumeDown": player.changeVolume(-5); break;
          case "player.mute": player.toggleMute(); break;
          case "player.fullscreen": player.toggleFullscreen(); break;
          case "player.speedDown": player.changeSpeed(-1); break;
          case "player.speedUp": player.changeSpeed(1); break;
          case "player.bookmark": handlers.current.get("player.bookmark")?.(); break;
          default:
            if (def.id.startsWith("player.percent") && def.arg !== undefined) player.seekToFraction(def.arg / 10);
        }
        return;
      }
      if (def.id.startsWith("nav.") && def.href) {
        routerRef.current.push(def.href);
        return;
      }
      if (def.id === "app.help") {
        setHelpOpen(true);
        return;
      }
      handlers.current.get(def.id as HandlerId)?.();
    }

    function onKeyDown(event: KeyboardEvent) {
      if (!enabledRef.current || event.defaultPrevented || event.isComposing) return;
      const token = normalizeKey(event);
      if (!token) return;

      const target = describeTarget(event.target);

      // Esc leaves a text box, so the next key press is a shortcut again.
      if (token === "escape") {
        if (target && ["input", "textarea", "select"].includes(target.tagName.toLowerCase()) && !overlayIsOpen()) {
          (event.target as HTMLElement).blur();
        }
        return;
      }

      if (isTypingTarget(target)) return;

      // "?" also closes the help dialog it opened.
      if (helpOpenRef.current) {
        if (token === "?") {
          event.preventDefault();
          setHelpOpen(false);
        }
        return;
      }
      if (overlayIsOpen()) return;
      // Space on a button or link means "press it".
      if (token === "space" && isActivatableTarget(target)) return;

      const result = resolveKey(token, sequence.current, Date.now(), isAvailable);
      sequence.current = result.state;
      if (!result.def) return;

      event.preventDefault();
      if (event.repeat && !result.def.repeat) return;
      run(result.def);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const value = React.useMemo(() => ({ enabled, setEnabled, openHelp, register }), [enabled, setEnabled, openHelp, register]);

  return (
    <ShortcutsContext.Provider value={value}>
      {children}
      <ShortcutsHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </ShortcutsContext.Provider>
  );
}
