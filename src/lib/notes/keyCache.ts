/**
 * In-memory cache for the user's note data key (v11.2 F3.2).
 * The raw key is imported once; every decrypt/encrypt afterwards reuses the CryptoKey.
 */
import { auth } from "@/lib/firebase";
import { importDataKey } from "./crypto";

interface KeyMaterial {
  keyId: string;
  base64: string;
}

let materialPromise: Promise<KeyMaterial> | null = null;
let cachedMaterial: KeyMaterial | null = null;
let cachedUid: string | null = null;
let cryptoKey: CryptoKey | null = null;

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
    materialPromise = fetchMaterial(uid)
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
