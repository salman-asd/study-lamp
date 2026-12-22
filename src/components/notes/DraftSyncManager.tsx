"use client";

import * as React from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { getConnectivityState, subscribeConnectivity } from "@/lib/offline/connectivity";
import { FIRESTORE_SETTLED_EVENT } from "@/lib/firestore/offlineWrite";
import { syncPendingDrafts } from "@/lib/notes/draftSync";

/**
 * Runs the background draft sender on app start, when connectivity returns to
 * online (connectivity probe, not just navigator.onLine) and when the app
 * becomes visible again.
 */
export function DraftSyncManager() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;

  React.useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      if (getConnectivityState() !== "online") return;
      void syncPendingDrafts(uid);
    };

    run();

    const unsubscribe = subscribeConnectivity(() => {
      if (getConnectivityState() === "online") run();
    });
    const onVisibility = () => {
      if (document.visibilityState === "visible") run();
    };
    const onOnline = () => run();
    const onFlush = () => run();

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener(FIRESTORE_SETTLED_EVENT, onFlush);

    return () => {
      cancelled = true;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener(FIRESTORE_SETTLED_EVENT, onFlush);
    };
  }, [uid]);

  return null;
}
