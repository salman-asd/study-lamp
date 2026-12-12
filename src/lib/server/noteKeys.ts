/**
 * Server-only: per-user data key management for Notes.
 * Wraps a random 32-byte data key with HKDF-SHA256 of NOTES_ENCRYPTION_KEY.
 * Supports key rotation via NOTES_ENCRYPTION_KEY_PREVIOUS.
 */
import { adminDb } from "@/lib/server/firebase-admin";
import { logServerError } from "@/lib/server/logError";

const MASTER_KEY_ENV = "NOTES_ENCRYPTION_KEY";
const PREVIOUS_MASTER_KEY_ENV = "NOTES_ENCRYPTION_KEY_PREVIOUS";
const INFO = "notes-kek-v1";

function decodeBase64Key(raw: string, name: string): Buffer {
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error(`${name} must be a base64-encoded 32-byte key (AES-256).`);
  }
  return key;
}

function getMasterKey(): Buffer {
  const raw = process.env[MASTER_KEY_ENV];
  if (!raw) {
    throw new Error(
      `${MASTER_KEY_ENV} is not configured. Generate one with "openssl rand -base64 32" and set it as a server-only environment variable.`
    );
  }
  return decodeBase64Key(raw, MASTER_KEY_ENV);
}

function getPreviousMasterKey(): Buffer | null {
  const raw = process.env[PREVIOUS_MASTER_KEY_ENV];
  if (!raw) return null;
  try {
    return decodeBase64Key(raw, PREVIOUS_MASTER_KEY_ENV);
  } catch {
    return null;
  }
}

async function deriveKEK(masterKey: Buffer): Promise<CryptoKey> {
  // HKDF produces the actual AES-GCM wrapping key. The salt/info are fixed so the same master key
  // always yields the same KEK (required to unwrap keys created on another deployment).
  const base = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(masterKey) as unknown as ArrayBuffer,
    "HKDF",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(32),
      info: new TextEncoder().encode(INFO),
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["wrapKey", "unwrapKey"]
  );
}

async function wrapDataKey(dataKey: Uint8Array, kek: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  // wrapKey requires an extractable key.
  const key = await crypto.subtle.importKey(
    "raw",
    dataKey as unknown as ArrayBuffer,
    { name: "AES-GCM" },
    true,
    ["encrypt", "decrypt"]
  );
  const wrapped = await crypto.subtle.wrapKey("raw", key, kek, { name: "AES-GCM", iv });
  const combined = Buffer.concat([Buffer.from(iv), Buffer.from(wrapped)]);
  return combined.toString("base64");
}

async function unwrapDataKey(wrappedBase64: string, kek: CryptoKey): Promise<Uint8Array> {
  const combined = Buffer.from(wrappedBase64, "base64");
  if (combined.length < 12 + 16) throw new Error("Invalid wrapped key");
  const iv = combined.subarray(0, 12);
  const ciphertext = combined.subarray(12);
  const key = await crypto.subtle.unwrapKey(
    "raw",
    ciphertext as unknown as ArrayBuffer,
    kek,
    { name: "AES-GCM", iv },
    { name: "AES-GCM" },
    true,
    ["encrypt", "decrypt"]
  );
  return new Uint8Array(await crypto.subtle.exportKey("raw", key));
}

type KeyDoc = { wrappedKey?: unknown; keyId?: unknown };

/** Unwraps the stored key with the current KEK, or the previous one during rotation (then re-wraps). */
async function unwrapStored(
  data: KeyDoc,
  kek: CryptoKey,
  previousKek: CryptoKey | null,
  ref: { update: (data: Record<string, unknown>) => Promise<unknown> }
): Promise<{ keyId: string; key: Uint8Array }> {
  if (typeof data.wrappedKey !== "string" || typeof data.keyId !== "string") {
    throw new Error("Stored note key is malformed");
  }
  const keyId = data.keyId;

  try {
    return { keyId, key: await unwrapDataKey(data.wrappedKey, kek) };
  } catch {
    if (previousKek) {
      try {
        const key = await unwrapDataKey(data.wrappedKey, previousKek);
        // Re-wrap with the current KEK and update the document.
        await ref.update({ wrappedKey: await wrapDataKey(key, kek) });
        return { keyId, key };
      } catch {
        // fall through
      }
    }
    throw new Error("Could not unwrap note data key with configured encryption keys");
  }
}

function isAlreadyExists(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === 6 || code === "already-exists";
}

export async function getOrCreateUserDataKey(uid: string): Promise<{ keyId: string; key: Uint8Array }> {
  const ref = adminDb.collection("users").doc(uid).collection("noteKeys").doc("main");
  const snap = await ref.get();

  const masterKey = getMasterKey();
  const previousKey = getPreviousMasterKey();
  const kek = await deriveKEK(masterKey);
  const previousKek = previousKey ? await deriveKEK(previousKey) : null;

  if (snap.exists) {
    return unwrapStored(snap.data() ?? {}, kek, previousKek, ref);
  }

  const dataKey = crypto.getRandomValues(new Uint8Array(32));
  const keyId = `k${Date.now().toString(36)}`;
  const wrapped = await wrapDataKey(dataKey, kek);

  try {
    // create() fails when a concurrent request (second tab or second host) won the race.
    await ref.create({ wrappedKey: wrapped, keyId, createdAt: Date.now() });
    return { keyId, key: dataKey };
  } catch (err) {
    if (!isAlreadyExists(err)) throw err;
    const winner = await ref.get();
    return unwrapStored(winner.data() ?? {}, kek, previousKek, ref);
  }
}