/**
 * In-memory cache for the user's note data key (v11.2 F3.2, v16 N4).
 * The raw key is imported once; every decrypt/encrypt afterwards reuses the CryptoKey.
 * The device-cached key is used first so titles can decrypt without waiting for the
 * server; the server copy is refreshed in the background, and decrypt failures force
 * a refresh before giving up.
 */
import { auth } from "@/lib/firebase";
import { cacheOfflineSecret, loadOfflineSecret } from "./drafts";
import { importDataKey } from "./crypto";
import { markNotePerf, NOTE_PERF_MARKS } from "./perf";

interface KeyMaterial {
  keyId: string;
  base64: string;
}

let materialPromise: Promise<KeyMaterial> | null = null;
let cachedMaterial: KeyMaterial | null = null;
let cachedUid: string | null = null;
let cryptoKey: CryptoKey | null = null;
let backgroundRefresh: Promise<void> | null = null;

function sameMaterial(a: KeyMaterial | null, b: KeyMaterial): boolean {
  return Boolean(a && a.keyId === b.keyId && a.base64 === b.base64);
}

async function loadCachedMaterial(uid: string): Promise<KeyMaterial | null> {
  const cached = await loadOfflineSecret(uid);
  if (!cached) return null;
  try {
    const value: unknown = JSON.parse(cached);
    if (
      value &&
      typeof value === "object" &&
      "keyId" in value &&
      typeof value.keyId === "string" &&
      "base64" in value &&
      typeof value.base64 === "string"
    ) {
      return { keyId: value.keyId, base64: value.base64 };
    }
    throw new Error("Invalid locally protected note key");
  } catch (error) {
    console.error("Could not parse the locally protected note key", error);
    return null;
  }
}

async function fetchMaterial(uid: string): Promise<KeyMaterial> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("Not signed in");
  const response = await fetch("/api/notes/key", {
    method: "GET",
    headers: { Authorization: `Bearer ${token}`, "Cache-Control": "no-store" },
  });
  if (!response.ok) throw new Error("Failed to fetch note key");
  const data = (await response.json()) as { key?: unknown; keyId?: unknown };
  if (typeof data.key !== "string") throw new Error("Invalid note key response");
  return { keyId: typeof data.keyId === "string" && data.keyId ? data.keyId : "k1", base64: data.key };
}

function applyMaterial(uid: string, material: KeyMaterial, replacePending: boolean): void {
  cachedUid = uid;
  cachedMaterial = material;
  if (replacePending || !materialPromise) {
    materialPromise = Promise.resolve(material);
  }
}

function startBackgroundRefresh(uid: string): void {
  if (backgroundRefresh) return;
  backgroundRefresh = fetchMaterial(uid)
    .then(async (material) => {
      if (cachedUid !== uid) return;
      if (!sameMaterial(cachedMaterial, material)) {
        applyMaterial(uid, material, true);
        cryptoKey = null;
      }
      try {
        await cacheOfflineSecret(uid, JSON.stringify(material));
      } catch (error) {
        console.error("Could not protect the note key for offline use", error);
      }
    })
    .catch(() => {
      // Offline or unreachable: the device-cached key remains in use.
    })
    .finally(() => {
      backgroundRefresh = null;
    });
}

async function loadMaterial(uid: string): Promise<{ material: KeyMaterial; source: "device" | "server" }> {
  const cached = await loadCachedMaterial(uid).catch(() => null);
  if (cached) {
    applyMaterial(uid, cached, false);
    startBackgroundRefresh(uid);
    return { material: cached, source: "device" };
  }
  const material = await fetchMaterial(uid);
  applyMaterial(uid, material, true);
  try {
    await cacheOfflineSecret(uid, JSON.stringify(material));
  } catch (error) {
    console.error("Could not protect the note key for offline use", error);
  }
  return { material, source: "server" };
}

function getMaterial(uid: string): Promise<KeyMaterial> {
  if (cachedMaterial && cachedUid === uid && materialPromise) return materialPromise;
  if (!materialPromise || cachedUid !== uid) {
    cachedUid = uid;
    cryptoKey = null;
    materialPromise = loadMaterial(uid)
      .then(({ material, source }) => {
        markNotePerf(NOTE_PERF_MARKS.keyReady, { source });
        return material;
      })
      .catch((err) => {
        materialPromise = null;
        cachedMaterial = null;
        cachedUid = null;
        throw err;
      });
  }
  return materialPromise;
}

/** The imported AES-GCM key. Callers must not persist or export it. */
export async function getNoteCryptoKey(uid: string): Promise<CryptoKey> {
  if (cryptoKey && cachedUid === uid) return cryptoKey;
  const material = await getMaterial(uid);
  if (cryptoKey && cachedUid === uid) return cryptoKey;
  cryptoKey = await importDataKey(material.base64);
  return cryptoKey;
}

/** The server's current key id (for the envelope header). */
export async function getNoteKeyId(uid: string): Promise<string> {
  return (await getMaterial(uid)).keyId;
}

/** Legacy helper retained for callers that need the raw base64 key. */
export async function getNoteKey(uid: string): Promise<string> {
  return (await getMaterial(uid)).base64;
}

/**
 * Refetches the key from the server and replaces the cached copy. Used when a
 * decryption fails, in case the server key changed since the device copy was cached.
 */
export async function refreshNoteKey(uid: string): Promise<{ key: CryptoKey; keyId: string }> {
  const material = await fetchMaterial(uid);
  cachedUid = uid;
  cachedMaterial = material;
  materialPromise = Promise.resolve(material);
  cryptoKey = await importDataKey(material.base64);
  try {
    await cacheOfflineSecret(uid, JSON.stringify(material));
  } catch (error) {
    console.error("Could not protect the note key for offline use", error);
  }
  return { key: cryptoKey, keyId: material.keyId };
}

export function clearNoteKey(): void {
  cachedMaterial = null;
  cachedUid = null;
  materialPromise = null;
  cryptoKey = null;
  backgroundRefresh = null;
}

export function setNoteKey(key: string, uid?: string, keyId = "k1"): void {
  cachedMaterial = { base64: key, keyId };
  cryptoKey = null;
  if (uid) cachedUid = uid;
}
