"use client";

import * as React from "react";
import {
  getToolbarPositionPreference,
  resolveToolbarPosition,
  setToolbarPositionPreference,
  TOOLBAR_POSITION_CHANGED_EVENT,
  type NoteToolbarPosition,
  type ResolvedToolbarPosition,
} from "@/lib/notes/toolbarPosition";

export interface NoteToolbarLayout {
  preference: NoteToolbarPosition;
  resolved: ResolvedToolbarPosition;
  coarsePointer: boolean;
  setPreference: (value: NoteToolbarPosition) => void;
}

/** Per-device selection toolbar placement (v16 N6). */
export function useNoteToolbarLayout(): NoteToolbarLayout {
  const [preference, setPreferenceState] = React.useState<NoteToolbarPosition>("auto");
  const [coarsePointer, setCoarsePointer] = React.useState(false);

  React.useEffect(() => {
    const syncPreference = () => setPreferenceState(getToolbarPositionPreference());
    syncPreference();
    const media = window.matchMedia("(pointer: coarse)");
    const syncPointer = () => setCoarsePointer(media.matches);
    syncPointer();
    window.addEventListener(TOOLBAR_POSITION_CHANGED_EVENT, syncPreference);
    window.addEventListener("storage", syncPreference);
    media.addEventListener?.("change", syncPointer);
    return () => {
      window.removeEventListener(TOOLBAR_POSITION_CHANGED_EVENT, syncPreference);
      window.removeEventListener("storage", syncPreference);
      media.removeEventListener?.("change", syncPointer);
    };
  }, []);

  const setPreference = React.useCallback((value: NoteToolbarPosition) => {
    setToolbarPositionPreference(value);
    setPreferenceState(value);
  }, []);

  return {
    preference,
    resolved: resolveToolbarPosition(preference, coarsePointer),
    coarsePointer,
    setPreference,
  };
}
