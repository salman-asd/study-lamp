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
  /** Resolves when an asynchronous background server refresh finishes (only set on online cache hits). */
  refreshPromise?: Promise<T | null>;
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
  const timeoutMs = params.timeoutMs ?? READ_TIMEOUT_MS;
  const strategy = chooseReadStrategy(params.connectivity);
  if (strategy === "cache-only") {
    const data = await withTimeout(params.readFromCache(), timeoutMs);
    return { data, fromCache: true };
  }

  try {
    const data = await withTimeout(params.readFromServer(), timeoutMs);
    return { data, fromCache: false };
  } catch (error: unknown) {
    if (isPermissionDeniedError(error)) {
      throw error;
    }
    if (isNetworkOrUnavailableError(error)) {
      params.onNetworkError?.();
      const cached = await withTimeout(params.readFromCache(), timeoutMs);
      return { data: cached, fromCache: true };
    }
    // For unexpected errors, still try cache unless permission-denied.
    try {
      const cached = await withTimeout(params.readFromCache(), timeoutMs);
      return { data: cached, fromCache: true };
    } catch {
      throw error;
    }
  }
}

export async function decideLocalFirst<T>(params: {
  connectivity: ConnectivityState;
  readFromCache: () => Promise<T>;
  readFromServer: () => Promise<T>;
  hasCachedData: (data: T) => boolean;
  onFresh?: (data: T) => void;
  timeoutMs?: number;
  onNetworkError?: () => void;
}): Promise<ReadResult<T>> {
  const timeoutMs = params.timeoutMs ?? READ_TIMEOUT_MS;
  if (chooseReadStrategy(params.connectivity) === "cache-only") {
    const data = await withTimeout(params.readFromCache(), timeoutMs);
    return { data, fromCache: true };
  }

  let cached: T | undefined;
  let cacheHasHit = false;
  try {
    cached = await withTimeout(params.readFromCache(), timeoutMs);
    cacheHasHit = params.hasCachedData(cached);
  } catch {
    cacheHasHit = false;
  }

  if (cacheHasHit && cached !== undefined) {
    const refreshPromise = withTimeout(params.readFromServer(), timeoutMs)
      .then((fresh) => {
        params.onFresh?.(fresh);
        return fresh;
      })
      .catch((error: unknown) => {
        if (isNetworkOrUnavailableError(error)) {
          params.onNetworkError?.();
        }
        return null;
      });
    return { data: cached, fromCache: true, refreshPromise };
  }

  return decideRead({
    connectivity: params.connectivity,
    readFromServer: params.readFromServer,
    readFromCache: params.readFromCache,
    timeoutMs,
    onNetworkError: params.onNetworkError,
  });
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

export async function readDocLocalFirst<T = DocumentData>(
  ref: DocumentReference<T>,
  onFresh?: (snap: DocumentSnapshot<T>) => void,
  timeoutMs = READ_TIMEOUT_MS,
): Promise<ReadResult<DocumentSnapshot<T>>> {
  const connectivity = typeof window === "undefined" ? "online" : getConnectivityState();
  return decideLocalFirst({
    connectivity,
    readFromCache: () => getDocFromCache(ref),
    readFromServer: () => getDoc(ref),
    hasCachedData: (snap) => snap.exists(),
    onFresh,
    timeoutMs,
    onNetworkError: reportNetworkError,
  });
}

export async function readLocalFirst<T = DocumentData>(
  query: Query<T>,
  onFresh?: (snap: QuerySnapshot<T>) => void,
  timeoutMs = READ_TIMEOUT_MS,
): Promise<ReadResult<QuerySnapshot<T>>> {
  const connectivity = typeof window === "undefined" ? "online" : getConnectivityState();
  return decideLocalFirst({
    connectivity,
    readFromCache: () => getDocsFromCache(query),
    readFromServer: () => getDocs(query),
    hasCachedData: (snap) => !snap.empty,
    onFresh,
    timeoutMs,
    onNetworkError: reportNetworkError,
  });
}
