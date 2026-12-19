import {
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
  type QuerySnapshot,
} from "firebase/firestore";
import { getConnectivityState, reportNetworkError, type ConnectivityState } from "@/lib/offline/connectivity";

export interface ReadResult<T> {
  data: T;
  fromCache: boolean;
}

export const READ_TIMEOUT_MS = 6_000;

export type ReadStrategy = "cache-only" | "server-with-cache-fallback";

export function chooseReadStrategy(connectivity: ConnectivityState): ReadStrategy {
  return connectivity === "online" ? "server-with-cache-fallback" : "cache-only";
}

export function isPermissionDeniedError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === "permission-denied";
}

export function isNetworkOrUnavailableError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: unknown }).code;
  if (code === "unavailable" || code === "deadline-exceeded" || code === "cancelled") return true;
  if (error instanceof Error && (error.message === "read-timeout" || /offline|network/i.test(error.message))) {
    return true;
  }
  return false;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("read-timeout")), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function decideRead<T>(params: {
  connectivity: ConnectivityState;
  readFromServer: () => Promise<T>;
  readFromCache: () => Promise<T>;
  timeoutMs?: number;
  onNetworkError?: () => void;
}): Promise<ReadResult<T>> {
  const strategy = chooseReadStrategy(params.connectivity);
  if (strategy === "cache-only") {
    const data = await params.readFromCache();
    return { data, fromCache: true };
  }

  try {
    const data = await withTimeout(params.readFromServer(), params.timeoutMs ?? READ_TIMEOUT_MS);
    return { data, fromCache: false };
  } catch (error: unknown) {
    if (isPermissionDeniedError(error)) {
      throw error;
    }
    if (isNetworkOrUnavailableError(error)) {
      params.onNetworkError?.();
      const cached = await params.readFromCache();
      return { data: cached, fromCache: true };
    }
    // For unexpected errors, still try cache unless permission-denied.
    try {
      const cached = await params.readFromCache();
      return { data: cached, fromCache: true };
    } catch {
      throw error;
    }
  }
}

export async function readDoc<T = DocumentData>(
  ref: DocumentReference<T>,
  timeoutMs = READ_TIMEOUT_MS,
): Promise<ReadResult<DocumentSnapshot<T>>> {
  const connectivity = typeof window === "undefined" ? "online" : getConnectivityState();
  return decideRead({
    connectivity,
    readFromServer: () => getDoc(ref),
    readFromCache: () => getDocFromCache(ref),
    timeoutMs,
    onNetworkError: reportNetworkError,
  });
}

export async function readDocs<T = DocumentData>(
  query: Query<T>,
  timeoutMs = READ_TIMEOUT_MS,
): Promise<ReadResult<QuerySnapshot<T>>> {
  const connectivity = typeof window === "undefined" ? "online" : getConnectivityState();
  return decideRead({
    connectivity,
    readFromServer: () => getDocs(query),
    readFromCache: () => getDocsFromCache(query),
    timeoutMs,
    onNetworkError: reportNetworkError,
  });
}
