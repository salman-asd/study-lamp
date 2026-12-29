"use client";

import * as React from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  clearCachedOwnerShares,
  listMyShares,
  setCachedOwnerShares,
  subscribeOwnerShares,
} from "@/lib/firestore/shares";
import type { ShareEntityType, ShareRecord } from "@/types";

interface MySharesContextValue {
  shares: ShareRecord[];
  loading: boolean;
  /** Looks up the owner's share for one item; never queries per card. */
  getShare: (type: ShareEntityType, entityId: string) => ShareRecord | null;
  refresh: () => Promise<void>;
}

const MySharesContext = React.createContext<MySharesContextValue | null>(null);

export function MySharesProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const uid = user?.uid || "";
  const [shares, setShares] = React.useState<ShareRecord[]>([]);
  const [loadedUid, setLoadedUid] = React.useState("");
  const activeUidRef = React.useRef(uid);
  React.useEffect(() => {
    activeUidRef.current = uid;
  }, [uid]);
  // Dedupes the initial list query under React StrictMode double effects.
  const inFlightRef = React.useRef<{ uid: string; promise: Promise<ShareRecord[]> } | null>(null);

  const loadFor = React.useCallback((targetUid: string): Promise<ShareRecord[]> => {
    if (inFlightRef.current?.uid === targetUid) return inFlightRef.current.promise;
    const promise = listMyShares(targetUid);
    inFlightRef.current = { uid: targetUid, promise };
    promise.then(
      () => { if (inFlightRef.current?.promise === promise) inFlightRef.current = null; },
      () => { if (inFlightRef.current?.promise === promise) inFlightRef.current = null; },
    );
    return promise;
  }, []);

  React.useEffect(() => {
    if (authLoading) return;
    if (!uid) {
      clearCachedOwnerShares();
      return;
    }
    let active = true;
    loadFor(uid)
      .then((list) => {
        if (!active || activeUidRef.current !== uid) return;
        setCachedOwnerShares(uid, list);
        setShares(list);
        setLoadedUid(uid);
      })
      .catch(() => {
        if (!active || activeUidRef.current !== uid) return;
        setShares([]);
        setLoadedUid(uid);
      });
    return () => { active = false; };
  }, [uid, authLoading, loadFor]);

  React.useEffect(() => subscribeOwnerShares((changedUid, nextShares) => {
    if (changedUid === activeUidRef.current) setShares(nextShares);
  }), []);

  const refresh = React.useCallback(async () => {
    if (!uid) return;
    try {
      const list = await listMyShares(uid);
      if (activeUidRef.current !== uid) return;
      setCachedOwnerShares(uid, list);
      setShares(list);
    } catch {
      // Keep the last known list; individual actions surface their own errors.
    }
  }, [uid]);

  const currentShares = React.useMemo(
    () => (uid && loadedUid === uid ? shares : []),
    [uid, loadedUid, shares],
  );
  const loading = !!uid && loadedUid !== uid;

  const getShare = React.useCallback((type: ShareEntityType, entityId: string): ShareRecord | null => {
    return currentShares.find((share) => share.entityType === type && share.entityId === entityId) ?? null;
  }, [currentShares]);

  const value = React.useMemo<MySharesContextValue>(
    () => ({ shares: currentShares, loading: loading || authLoading, getShare, refresh }),
    [currentShares, loading, authLoading, getShare, refresh],
  );

  return <MySharesContext.Provider value={value}>{children}</MySharesContext.Provider>;
}

export function useMyShares(): MySharesContextValue {
  const ctx = React.useContext(MySharesContext);
  if (!ctx) throw new Error("useMyShares must be used within MySharesProvider");
  return ctx;
}
