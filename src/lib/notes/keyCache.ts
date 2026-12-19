/**
 * In-memory cache for the user's note data key (v11.2 F3.2).
 * The raw key is imported once; every decrypt/encrypt afterwards reuses the CryptoKey.
 */
import { auth } from "@/lib/firebase";
import { cacheOfflineSecret, loadOfflineSecret } from "./drafts";
import { importDataKey } from "./crypto";

interface KeyMaterial {
  keyId: string;
  base64: string;
}

let materialPromise: Promise<KeyMaterial> | null = null;
let cachedMaterial: KeyMaterial | null = null;
let cachedUid: string | null = null;
let cryptoKey: CryptoKey | null = null;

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

async function getMaterial(uid: string): Promise<KeyMaterial> {
  if (cachedMaterial && cachedUid === uid) return cachedMaterial;
  if (!materialPromise || cachedUid !== uid) {
    cachedUid = uid;
    cryptoKey = null;
    materialPromise = (async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const cached = await loadCachedMaterial(uid);
        if (cached) return cached;
      }
      try {
        const material = await fetchMaterial(uid);
        try {
          await cacheOfflineSecret(uid, JSON.stringify(material));
        } catch (error) {
          console.error("Could not protect the note key for offline use", error);
        }
        return material;
      } catch (error) {
        if ((typeof navigator !== "undefined" && !navigator.onLine) || error instanceof TypeError) {
          const cached = await loadCachedMaterial(uid);
          if (cached) return cached;
        }
        throw error;
      }
    })()
      .then((material) => {
        cachedMaterial = material;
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

export function clearNoteKey(): void {
  cachedMaterial = null;
  cachedUid = null;
  materialPromise = null;
  cryptoKey = null;
}

export function setNoteKey(key: string, uid?: string, keyId = "k1"): void {
  cachedMaterial = { base64: key, keyId };
  cryptoKey = null;
  if (uid) cachedUid = uid;
}
