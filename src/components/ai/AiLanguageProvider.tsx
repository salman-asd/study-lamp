"use client";

import * as React from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { getAiPreferences } from "@/lib/aiPreferencesClient";
import { getConnectivityState } from "@/lib/offline/connectivity";
import type { AiLanguage } from "@/lib/ai/types";
import { toast } from "sonner";

function aiLanguageCacheKey(uid: string): string {
  return `sl.aiLanguage.${uid}`;
}

function readCachedAiLanguage(uid: string): AiLanguage | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(aiLanguageCacheKey(uid));
    return raw === "en" || raw === "bn" ? raw : null;
  } catch {
    return null;
  }
}

function writeCachedAiLanguage(uid: string, language: AiLanguage): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(aiLanguageCacheKey(uid), language);
  } catch {
    // Ignore storage quota / private-mode errors.
  }
}

interface AiLanguageContextValue {
  /** The saved default (Settings -> AI). English until loaded. */
  defaultLanguage: AiLanguage;
  /** True once loading the saved default has finished (successfully or not). */
  ready: boolean;
  /** True when the saved default could not be loaded: `defaultLanguage` is then only a placeholder. */
  loadFailed: boolean;
  /** Updates the in-memory default after Settings -> AI saved it. Does NOT call the server. */
  setDefaultLanguage: (language: AiLanguage) => void;
}

const AiLanguageContext = React.createContext<AiLanguageContextValue>({
  defaultLanguage: "en",
  ready: false,
  loadFailed: false,
  setDefaultLanguage: () => undefined,
});

/**
 * Loads the saved AI language preference ONCE per login and shares it with
 * every page (previously each page fetched /api/ai/preferences itself).
 */
export function AiLanguageProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid;
  const [defaultLanguage, setDefaultLanguage] = React.useState<AiLanguage>("en");
  const [ready, setReady] = React.useState(false);
  const [loadFailed, setLoadFailed] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    setReady(false);
    setLoadFailed(false);
    if (!user) {
      setDefaultLanguage("en");
      return () => { active = false; };
    }

    const cached = readCachedAiLanguage(user.uid);
    if (cached) setDefaultLanguage(cached);

    if (getConnectivityState() !== "online" || (typeof navigator !== "undefined" && !navigator.onLine)) {
      setReady(true);
      return () => { active = false; };
    }

    void (async () => {
      try {
        const idToken = await user.getIdToken();
        const preferences = await getAiPreferences(idToken);
        if (active) {
          setDefaultLanguage(preferences.generatingLanguage);
          writeCachedAiLanguage(user.uid, preferences.generatingLanguage);
        }
      } catch (error) {
        if (active) {
          const isOfflineNow = getConnectivityState() !== "online" || (typeof navigator !== "undefined" && !navigator.onLine);
          if (!isOfflineNow && !cached) {
            setLoadFailed(true);
            toast.error(error instanceof Error ? error.message : "Couldn't load your AI language preference.");
          }
        }
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => { active = false; };
    // Keyed on uid so token refreshes do not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const setDefault = React.useCallback((language: AiLanguage) => {
    setDefaultLanguage(language);
    if (uid) writeCachedAiLanguage(uid, language);
    setLoadFailed(false); // Settings just saved a real value
  }, [uid]);
  const value = React.useMemo(() => ({ defaultLanguage, ready, loadFailed, setDefaultLanguage: setDefault }), [defaultLanguage, ready, loadFailed, setDefault]);
  return <AiLanguageContext.Provider value={value}>{children}</AiLanguageContext.Provider>;
}

export function useAiLanguageContext(): AiLanguageContextValue {
  return React.useContext(AiLanguageContext);
}
