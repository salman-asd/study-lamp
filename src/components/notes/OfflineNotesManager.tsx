"use client";

import * as React from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { getConnectivityState, subscribeConnectivity } from "@/lib/offline/connectivity";
import { OFFLINE_NOTES_CHANGED_EVENT } from "@/lib/notes/drafts";
import { runOfflineNotesBackgroundSync } from "@/lib/notes/offlineNotesSync";

/**
 * Downloads pinned notes while offline, and keeps "Make all notes available"
 * fresh (v16 N5). Runs when online at app start, when connectivity returns,
 * and when the app becomes visible again.
 */
export function OfflineNotesManager() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;

  React.useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      if (getConnectivityState() !== "online") return;
      void runOfflineNotesBackgroundSync(uid)
        .then(() => {
          if (!cancelled) window.dispatchEvent(new Event(OFFLINE_NOTES_CHANGED_EVENT));
        })
        .catch(() => {});
    };

    const timer = window.setTimeout(run, 1200);
    const unsubscribe = subscribeConnectivity(() => {
      if (getConnectivityState() === "online") run();
    });
    const onVisibility = () => {
      if (document.visibilityState === "visible") run();
    };
    const onOnline = () => run();

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  }, [uid]);

  return null;
}
