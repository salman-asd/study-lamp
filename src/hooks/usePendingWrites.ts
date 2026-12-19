"use client";

import * as React from "react";
import { subscribePendingWrites, getPendingWriteCount } from "@/lib/firestore/offlineWrite";
import { subscribeOutbox, getOutboxCountsSnapshot } from "@/lib/offline/outbox";

const SERVER_OUTBOX_SNAPSHOT = { queued: 0, failed: 0 };

export function usePendingWrites(): {
  firestorePending: number;
  outboxPending: number;
  totalPending: number;
  failedCount: number;
} {
  const firestorePending = React.useSyncExternalStore(
    subscribePendingWrites,
    getPendingWriteCount,
    () => 0,
  );
  const outboxSnapshot = React.useSyncExternalStore(
    subscribeOutbox,
    getOutboxCountsSnapshot,
    () => SERVER_OUTBOX_SNAPSHOT,
  );
  return {
    firestorePending,
    outboxPending: outboxSnapshot.queued,
    totalPending: firestorePending + outboxSnapshot.queued,
    failedCount: outboxSnapshot.failed,
  };
}
