import type { ConnectivityState } from "@/lib/offline/connectivity";

export const STATE_CHANNEL_NAME = "sl-state";

export type CrossTabStateMessage =
  | { type: "CONNECTIVITY"; state: ConnectivityState; ts: number }
  | { type: "SYNC_PENDING"; booleanPending: boolean; count: number; ts: number };

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!channel) {
    try {
      channel = new BroadcastChannel(STATE_CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return channel;
}

export function broadcastStateMessage(message: CrossTabStateMessage): void {
  try {
    getChannel()?.postMessage(message);
  } catch {
    // Ignore BroadcastChannel errors.
  }
}

export function subscribeStateChannel(handler: (msg: CrossTabStateMessage) => void): () => void {
  const ch = getChannel();
  if (!ch) return () => {};
  const onMessage = (event: MessageEvent<unknown>) => {
    const data = event.data;
    if (!data || typeof data !== "object") return;
    const msg = data as Partial<CrossTabStateMessage>;
    if (msg.type === "CONNECTIVITY" && typeof msg.state === "string") {
      handler(msg as CrossTabStateMessage);
    } else if (msg.type === "SYNC_PENDING" && typeof msg.booleanPending === "boolean") {
      handler(msg as CrossTabStateMessage);
    }
  };
  ch.addEventListener("message", onMessage);
  return () => ch.removeEventListener("message", onMessage);
}
