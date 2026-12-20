import { broadcastStateMessage, subscribeStateChannel } from "@/lib/offline/stateChannel";

export type ConnectivityState = "online" | "offline" | "unreachable";

export interface ConnectivitySnapshot {
  state: ConnectivityState;
  lastCheckedAt: number | null;
  lastProbeAt: number | null;
}

export type ConnectivityEvent =
  | { type: "BROWSER_ONLINE"; now: number }
  | { type: "BROWSER_OFFLINE"; now: number }
  | { type: "NETWORK_ERROR"; now: number }
  | { type: "PROBE_OK"; now: number }
  | { type: "PROBE_FAIL"; now: number };

export const PROBE_MIN_INTERVAL_MS = 30_000;

export function shouldShowOfflineCopyBadge(fromCache: boolean, connectivity: ConnectivityState): boolean {
  return Boolean(fromCache) && connectivity !== "online";
}

export function initialConnectivity(navigatorOnline: boolean): ConnectivitySnapshot {
  return {
    state: navigatorOnline ? "online" : "offline",
    lastCheckedAt: null,
    lastProbeAt: null,
  };
}

export function reduceConnectivity(
  current: ConnectivitySnapshot,
  event: ConnectivityEvent,
): ConnectivitySnapshot {
  switch (event.type) {
    case "BROWSER_OFFLINE":
      return {
        ...current,
        state: "offline",
        lastCheckedAt: event.now,
      };
    case "BROWSER_ONLINE":
      return {
        ...current,
        state: "online",
        lastCheckedAt: event.now,
      };
    case "NETWORK_ERROR":
      if (current.state === "offline") return current;
      return {
        ...current,
        state: "unreachable",
        lastCheckedAt: event.now,
      };
    case "PROBE_OK":
      return {
        state: "online",
        lastCheckedAt: event.now,
        lastProbeAt: event.now,
      };
    case "PROBE_FAIL":
      return {
        state: current.state === "offline" ? "offline" : "unreachable",
        lastCheckedAt: event.now,
        lastProbeAt: event.now,
      };
  }
}

export function shouldProbeHealth(params: {
  snapshot: ConnectivitySnapshot;
  navigatorOnline: boolean;
  visible: boolean;
  now: number;
  triggeredByError: boolean;
}): boolean {
  if (!params.visible) return false;
  if (!params.navigatorOnline) return false;
  if (!params.triggeredByError && params.snapshot.state === "online") return false;
  if (
    params.snapshot.lastProbeAt !== null &&
    params.now - params.snapshot.lastProbeAt < PROBE_MIN_INTERVAL_MS
  ) {
    return false;
  }
  return true;
}

// Module-level shared connectivity store so both React hooks and non-React helpers (readThrough, outbox) stay in sync.
let snapshot: ConnectivitySnapshot = initialConnectivity(true);
let initialized = false;
let probeInFlight: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function setSnapshot(next: ConnectivitySnapshot, broadcast = true): void {
  if (
    next.state === snapshot.state &&
    next.lastCheckedAt === snapshot.lastCheckedAt &&
    next.lastProbeAt === snapshot.lastProbeAt
  ) {
    return;
  }
  snapshot = next;
  if (broadcast) {
    broadcastStateMessage({ type: "CONNECTIVITY", state: next.state, ts: Date.now() });
  }
  emit();
}

function ensureInitialized(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  snapshot = initialConnectivity(navigator.onLine);

  subscribeStateChannel((msg) => {
    if (msg.type === "CONNECTIVITY" && msg.state !== snapshot.state) {
      setSnapshot(
        {
          ...snapshot,
          state: msg.state,
          lastCheckedAt: msg.ts,
        },
        false,
      );
    }
  });

  window.addEventListener("online", () => {
    setSnapshot(reduceConnectivity(snapshot, { type: "BROWSER_ONLINE", now: Date.now() }));
    void probeConnectivity(true);
  });

  window.addEventListener("offline", () => {
    setSnapshot(reduceConnectivity(snapshot, { type: "BROWSER_OFFLINE", now: Date.now() }));
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && snapshot.state !== "online" && navigator.onLine) {
      void probeConnectivity(false);
    }
  });
}

export function getConnectivityState(): ConnectivityState {
  ensureInitialized();
  if (typeof navigator !== "undefined" && !navigator.onLine) return "offline";
  return snapshot.state;
}

export function getConnectivitySnapshot(): ConnectivitySnapshot {
  ensureInitialized();
  return snapshot;
}

export function subscribeConnectivity(listener: () => void): () => void {
  ensureInitialized();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function reportNetworkError(): void {
  ensureInitialized();
  const now = Date.now();
  const next = reduceConnectivity(snapshot, { type: "NETWORK_ERROR", now });
  setSnapshot(next);
  if (typeof document !== "undefined" && typeof navigator !== "undefined") {
    if (
      shouldProbeHealth({
        snapshot: next,
        navigatorOnline: navigator.onLine,
        visible: document.visibilityState === "visible",
        now,
        triggeredByError: true,
      })
    ) {
      void probeConnectivity(true);
    }
  }
}

export async function probeConnectivity(force = false): Promise<boolean> {
  if (typeof window === "undefined") return true;
  ensureInitialized();
  const now = Date.now();
  if (!navigator.onLine) {
    setSnapshot(reduceConnectivity(snapshot, { type: "BROWSER_OFFLINE", now }));
    return false;
  }
  if (!force && !shouldProbeHealth({
    snapshot,
    navigatorOnline: navigator.onLine,
    visible: document.visibilityState === "visible",
    now,
    triggeredByError: false,
  })) {
    return snapshot.state === "online";
  }
  if (probeInFlight) return probeInFlight;

  probeInFlight = (async () => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 4_000);
      try {
        const res = await fetch("/api/health", {
          method: "HEAD",
          cache: "no-store",
          signal: controller.signal,
        });
        const ok = res.ok || res.status === 204;
        setSnapshot(reduceConnectivity(snapshot, { type: ok ? "PROBE_OK" : "PROBE_FAIL", now: Date.now() }));
        return ok;
      } finally {
        window.clearTimeout(timer);
      }
    } catch {
      setSnapshot(reduceConnectivity(snapshot, { type: "PROBE_FAIL", now: Date.now() }));
      return false;
    } finally {
      probeInFlight = null;
    }
  })();

  return probeInFlight;
}
