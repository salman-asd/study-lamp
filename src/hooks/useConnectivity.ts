"use client";

import * as React from "react";
import {
  getConnectivitySnapshot,
  getConnectivityState,
  probeConnectivity,
  subscribeConnectivity,
  type ConnectivityState,
} from "@/lib/offline/connectivity";

const SERVER_SNAPSHOT: ReturnType<typeof getConnectivitySnapshot> = {
  state: "online",
  lastCheckedAt: null,
  lastProbeAt: null,
};

export function useConnectivity(): {
  state: ConnectivityState;
  isOnline: boolean;
  isOffline: boolean;
  probe: (force?: boolean) => Promise<boolean>;
} {
  const snapshot = React.useSyncExternalStore(
    subscribeConnectivity,
    getConnectivitySnapshot,
    () => SERVER_SNAPSHOT,
  );
  const state = snapshot.state;
  return {
    state,
    isOnline: state === "online",
    isOffline: state !== "online",
    probe: probeConnectivity,
  };
}

export function useRequiresOnline(reason: string): {
  disabled: boolean;
  reason: string | null;
} {
  const { isOnline } = useConnectivity();
  return {
    disabled: !isOnline,
    reason: isOnline ? null : `Needs a connection: ${reason}`,
  };
}

export { getConnectivityState };
