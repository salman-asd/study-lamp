"use client";

import * as React from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/AuthProvider";
import { DEFAULT_GENERAL_PREFS, sanitizePartialPrefs, type GeneralPrefs } from "@/lib/generalPrefs";
import {
  getGeneralPrefsRemote, readCachedGeneralPrefs, updateGeneralPrefsRemote, writeCachedGeneralPrefs,
} from "@/lib/generalPrefsClient";
import { getConnectivityState } from "@/lib/offline/connectivity";

export type PrefSaveState = "idle" | "saving" | "saved" | "error";

interface GeneralPrefsContextValue {
  prefs: GeneralPrefs;
  /** True once the server copy has loaded (or failed to). Until then `prefs` is the cache or the defaults. */
  ready: boolean;
  saveState: PrefSaveState;
  /** Optimistic update; rolls back and toasts on failure. No request when the value did not change. */
  setPref: <K extends keyof GeneralPrefs>(key: K, value: GeneralPrefs[K]) => Promise<void>;
  /** Optimistic batch update (one preferences write); rolls back and toasts on failure. */
  setPrefs: (partial: Partial<GeneralPrefs>) => Promise<void>;
}

const GeneralPrefsContext = React.createContext<GeneralPrefsContextValue>({
  prefs: DEFAULT_GENERAL_PREFS,
  ready: false,
  saveState: "idle",
  setPref: async () => undefined,
  setPrefs: async () => undefined,
});

/** Loads users/{uid}.generalPrefs once per login (like AiLanguageProvider) and shares it with every page. */
export function GeneralPrefsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid;
  const [prefs, setPrefsState] = React.useState<GeneralPrefs>(DEFAULT_GENERAL_PREFS);
  const [ready, setReady] = React.useState(false);
  const [saveState, setSaveState] = React.useState<PrefSaveState>("idle");
  const prefsRef = React.useRef(prefs);
  prefsRef.current = prefs;
  const userRef = React.useRef(user);
  userRef.current = user;

  React.useEffect(() => {
    let active = true;
    setReady(false);
    setSaveState("idle");
    if (!user || !uid) {
      setPrefsState(DEFAULT_GENERAL_PREFS);
      return () => { active = false; };
    }
    const cached = readCachedGeneralPrefs(uid);
    if (cached) setPrefsState(cached);
    if (getConnectivityState() !== "online" || (typeof navigator !== "undefined" && !navigator.onLine)) {
      setReady(true);
      return () => { active = false; };
    }
    void (async () => {
      try {
        const remote = await getGeneralPrefsRemote(await user.getIdToken());
        if (!active) return;
        setPrefsState(remote);
        writeCachedGeneralPrefs(uid, remote);
      } catch {
        // The cached or default values keep working; saving will retry the server.
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => { active = false; };
    // Keyed on uid so token refreshes do not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const setPrefs = React.useCallback(async (partial: Partial<GeneralPrefs>) => {
    const currentUser = userRef.current;
    const previous = prefsRef.current;
    const clean = sanitizePartialPrefs(partial);
    const changedKeys = (Object.keys(clean) as Array<keyof GeneralPrefs>).filter(
      (key) => previous[key] !== clean[key]
    );
    if (!currentUser || changedKeys.length === 0) return;

    const changedPartial: Partial<GeneralPrefs> = {};
    for (const key of changedKeys) {
      (changedPartial as Record<string, unknown>)[key] = clean[key];
    }
    const optimistic = { ...previous, ...changedPartial };
    setPrefsState(optimistic);
    writeCachedGeneralPrefs(currentUser.uid, optimistic);
    setSaveState("saving");
    try {
      const saved = await updateGeneralPrefsRemote(
        await currentUser.getIdToken(),
        changedPartial,
        currentUser.uid,
      );
      setPrefsState(saved);
      writeCachedGeneralPrefs(currentUser.uid, saved);
      setSaveState("saved");
    } catch (error) {
      setPrefsState(previous);
      writeCachedGeneralPrefs(currentUser.uid, previous);
      setSaveState("error");
      toast.error(error instanceof Error ? error.message : "Couldn't save this setting.");
    }
  }, []);

  const setPref = React.useCallback(
    async <K extends keyof GeneralPrefs>(key: K, value: GeneralPrefs[K]) => {
      await setPrefs({ [key]: value } as Partial<GeneralPrefs>);
    },
    [setPrefs]
  );

  const value = React.useMemo(
    () => ({ prefs, ready, saveState, setPref, setPrefs }),
    [prefs, ready, saveState, setPref, setPrefs]
  );
  return <GeneralPrefsContext.Provider value={value}>{children}</GeneralPrefsContext.Provider>;
}

export function useGeneralPrefs(): GeneralPrefsContextValue {
  return React.useContext(GeneralPrefsContext);
}
