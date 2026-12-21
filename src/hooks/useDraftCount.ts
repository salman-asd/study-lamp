"use client";

import * as React from "react";
import { countDrafts, subscribeDrafts } from "@/lib/notes/drafts";

const SERVER_SNAPSHOT = 0;

/** Number of unsent encrypted note drafts for this user, kept live across saves and sync. */
export function useDraftCount(uid: string | null | undefined): number {
  const [count, setCount] = React.useState(0);
  const snapshotRef = React.useRef(count);

  React.useEffect(() => {
    if (!uid) {
      snapshotRef.current = 0;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCount(0);
      return;
    }
    let active = true;
    const refresh = () => {
      void countDrafts(uid)
        .then((next) => {
          if (!active) return;
          snapshotRef.current = next;
          setCount(next);
        })
        .catch(() => {});
    };
    refresh();
    const unsubscribe = subscribeDrafts(refresh);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [uid]);

  const subscribe = React.useCallback((onChange: () => void) => subscribeDrafts(onChange), []);
  const getSnapshot = React.useCallback(() => count, [count]);
  return React.useSyncExternalStore(subscribe, getSnapshot, () => SERVER_SNAPSHOT);
}
