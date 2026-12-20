"use client";

import * as React from "react";
import { parseDynamicRouteFromUrl, resolveRouteParam } from "@/lib/offline/offlineRouter";

const SERVER_LOCATION_TOKEN = "__ssr__";

function subscribeLocation(onStoreChange: () => void): () => void {
  window.addEventListener("popstate", onStoreChange);
  return () => window.removeEventListener("popstate", onStoreChange);
}

function getLocationSnapshot(): string {
  return `${window.location.pathname}\n${window.location.search}`;
}

function getServerLocationSnapshot(): string {
  return SERVER_LOCATION_TOKEN;
}

/**
 * Resolves dynamic route IDs from window.location after mount when a page is
 * served from a cached offline shell (e.g. /study-materials/__shell).
 * Using useSyncExternalStore ensures SSR and initial hydration always match
 * and updates automatically on popstate navigation.
 */
export function useOfflineRouteParams(): {
  mounted: boolean;
  primaryId: string;
  secondaryId: string;
} {
  const token = React.useSyncExternalStore(
    subscribeLocation,
    getLocationSnapshot,
    getServerLocationSnapshot,
  );

  return React.useMemo(() => {
    if (token === SERVER_LOCATION_TOKEN) {
      return { mounted: false, primaryId: "", secondaryId: "" };
    }
    const splitAt = token.indexOf("\n");
    const pathname = splitAt >= 0 ? token.slice(0, splitAt) : token;
    const search = splitAt >= 0 ? token.slice(splitAt + 1) : "";
    const parsed = parseDynamicRouteFromUrl(pathname, search);
    return {
      mounted: true,
      primaryId: parsed?.id ?? "",
      secondaryId: parsed?.secondaryId ?? "",
    };
  }, [token]);
}

export { resolveRouteParam };
