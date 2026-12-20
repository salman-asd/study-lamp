import { sanitizeGeneralPrefs, type GeneralPrefs } from "@/lib/generalPrefs";
import { enqueueOutbox, makeIdempotencyKey } from "@/lib/offline/outbox";

async function request(idToken: string, init?: RequestInit): Promise<GeneralPrefs> {
  const res = await fetch("/api/preferences/general", {
    ...init,
    headers: { Authorization: `Bearer ${idToken}`, ...(init?.headers || {}) },
  });
  const data: { error?: string; preferences?: unknown } = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return sanitizeGeneralPrefs(data.preferences);
}

export function getGeneralPrefsRemote(idToken: string) {
  return request(idToken);
}

export async function updateGeneralPrefsRemote(
  idToken: string,
  partial: Partial<GeneralPrefs>,
  uid?: string,
): Promise<GeneralPrefs> {
  const key = makeIdempotencyKey();
  if (uid && typeof window !== "undefined" && typeof navigator !== "undefined" && !navigator.onLine) {
    await enqueueOutbox({
      uid,
      method: "PUT",
      path: "/api/preferences/general",
      body: partial,
      idempotencyKey: key,
      label: "Update preferences",
    });
    const cached = readCachedGeneralPrefs(uid);
    return sanitizeGeneralPrefs({ ...(cached ?? {}), ...partial });
  }
  try {
    return await request(idToken, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify(partial),
    });
  } catch (error: unknown) {
    if (uid && typeof window !== "undefined" && (!navigator.onLine || error instanceof TypeError)) {
      await enqueueOutbox({
        uid,
        method: "PUT",
        path: "/api/preferences/general",
        body: partial,
        idempotencyKey: key,
        label: "Update preferences",
      });
      const cached = readCachedGeneralPrefs(uid);
      return sanitizeGeneralPrefs({ ...(cached ?? {}), ...partial });
    }
    throw error;
  }
}

const cacheKey = (uid: string) => `sl.generalPrefs.${uid}`;
const OFFLINE_CAP_KEY = "sl.offlineCapMb";

/** localStorage copy so the first paint already has the right layout. Always safe to call. */
export function readCachedGeneralPrefs(uid: string): GeneralPrefs | null {
  try {
    const raw = window.localStorage.getItem(cacheKey(uid));
    return raw ? sanitizeGeneralPrefs(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeCachedGeneralPrefs(uid: string, prefs: GeneralPrefs): void {
  try {
    window.localStorage.setItem(cacheKey(uid), JSON.stringify(prefs));
    window.localStorage.setItem(OFFLINE_CAP_KEY, String(prefs.offlineCapMb));
  } catch {
    // Private mode or full storage: the server copy is still correct.
  }
}

export function readCachedOfflineCapMb(): number {
  if (typeof window === "undefined") return 500;
  try {
    const raw = Number(window.localStorage.getItem(OFFLINE_CAP_KEY));
    if (Number.isFinite(raw) && raw >= 100 && raw <= 2048) return Math.round(raw);
  } catch {
    // Ignore.
  }
  return 500;
}
