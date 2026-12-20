"use client";

import * as React from "react";
import { subscribePendingWrites, getPendingStateSnapshot } from "@/lib/firestore/offlineWrite";
import { subscribeOutbox, getOutboxCountsSnapshot } from "@/lib/offline/outbox";

const SERVER_OUTBOX_SNAPSHOT = { queued: 0, failed: 0 };
const SERVER_FIRESTORE_SNAPSHOT = { count: 0, booleanPending: false };

export function usePendingWrites(): {
  firestorePending: number;
  firestoreBooleanPending: boolean;
  outboxPending: number;
  totalPending: number;
  hasPending: boolean;
  failedCount: number;
} {
  const firestoreState = React.useSyncExternalStore(
    subscribePendingWrites,
    getPendingStateSnapshot,
    () => SERVER_FIRESTORE_SNAPSHOT,
  );
  const outboxSnapshot = React.useSyncExternalStore(
    subscribeOutbox,
    getOutboxCountsSnapshot,
    () => SERVER_OUTBOX_SNAPSHOT,
  );
  const totalPending = firestoreState.count + outboxSnapshot.queued;
  return {
    firestorePending: firestoreState.count,
    firestoreBooleanPending: firestoreState.booleanPending,
    outboxPending: outboxSnapshot.queued,
    totalPending,
    hasPending: totalPending > 0 || firestoreState.booleanPending,
    failedCount: outboxSnapshot.failed,
  };
}
