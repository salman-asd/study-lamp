/**
 * Re-wraps every users/{uid}/noteKeys/main from NOTES_ENCRYPTION_KEY_PREVIOUS to
 * NOTES_ENCRYPTION_KEY (v11.1 L1.6 / v11.2 F3.1).
 *
 *   npx tsx --env-file=.env.local scripts/rewrapNoteKeys.ts           # dry run (default)
 *   npx tsx --env-file=.env.local scripts/rewrapNoteKeys.ts --write   # writes the re-wrapped keys
 *
 * Only the wrapping changes: the per-user data key, and therefore every encrypted note,
 * stays exactly the same. Output is counts only; it never prints a key or ciphertext.
 * See docs/security.md.
 */
import { adminDb } from "../src/lib/server/firebase-admin";

const CURRENT_ENV = "NOTES_ENCRYPTION_KEY";
const PREVIOUS_ENV = "NOTES_ENCRYPTION_KEY_PREVIOUS";
const INFO = "notes-kek-v1";

function decodeMasterKey(name: string): Buffer {
  const raw = process.env[name];
  if (!raw) throw new Error(`Set ${name} before running this script.`);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error(`${name} must be a base64-encoded 32-byte key.`);
  return key;
}

async function deriveKek(masterKey: Buffer): Promise<CryptoKey> {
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
  const key = await crypto.subtle.importKey(
    "raw",
    dataKey as unknown as ArrayBuffer,
    { name: "AES-GCM" },
    true,
    ["encrypt", "decrypt"]
  );
  const wrapped = await crypto.subtle.wrapKey("raw", key, kek, { name: "AES-GCM", iv });
  return Buffer.concat([Buffer.from(iv), Buffer.from(wrapped)]).toString("base64");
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

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

async function main() {
  const flags = process.argv.slice(2);
  const unknown = flags.filter((flag) => flag !== "--write" && flag !== "--dry-run");
  if (unknown.length > 0) {
    throw new Error(`Unknown option(s): ${unknown.join(", ")}. Use --write; the default is a dry run.`);
  }
  if (flags.includes("--write") && flags.includes("--dry-run")) {
    throw new Error("Use either --write or --dry-run, not both.");
  }
  const write = flags.includes("--write");

  const currentKek = await deriveKek(decodeMasterKey(CURRENT_ENV));
  const previousKek = await deriveKek(decodeMasterKey(PREVIOUS_ENV));

  console.log(write ? "Mode: WRITE (will update noteKeys)." : "Mode: DRY RUN (no writes). Pass --write to update.");

  const snapshot = await adminDb.collectionGroup("noteKeys").get();
  const updates: Array<{ ref: FirebaseFirestore.DocumentReference; wrappedKey: string }> = [];
  let alreadyCurrent = 0;
  let rewrap = 0;
  let failed = 0;

  for (const document of snapshot.docs) {
    const wrappedKey = document.get("wrappedKey");
    if (typeof wrappedKey !== "string") {
      failed += 1;
      continue;
    }

    // A key that already unwraps with the current master key needs no change.
    try {
      await unwrapDataKey(wrappedKey, currentKek);
      alreadyCurrent += 1;
      continue;
    } catch {
      // Expected during rotation: try the previous master key.
    }

    try {
      const dataKey = await unwrapDataKey(wrappedKey, previousKek);
      const next = await wrapDataKey(dataKey, currentKek);
      const roundTrip = await unwrapDataKey(next, currentKek);
      if (!sameBytes(dataKey, roundTrip)) throw new Error("round-trip");
      updates.push({ ref: document.ref, wrappedKey: next });
      rewrap += 1;
    } catch {
      // Reason deliberately not printed: messages could hint at key material.
      failed += 1;
    }
  }

  console.log(`noteKeys: ${snapshot.size} found, ${alreadyCurrent} already current, ${rewrap} to re-wrap, ${failed} failed`);

  if (failed > 0) {
    console.error(`${failed} note key(s) could not be unwrapped/re-wrapped. Nothing was written.`);
    process.exitCode = 1;
    return;
  }

  if (!write) {
    console.log(`Dry run passed. ${updates.length} key(s) can be re-wrapped. Re-run with --write to update.`);
    return;
  }

  for (let offset = 0; offset < updates.length; offset += 400) {
    const batch = adminDb.batch();
    for (const update of updates.slice(offset, offset + 400)) {
      batch.update(update.ref, { wrappedKey: update.wrappedKey });
    }
    await batch.commit();
  }

  console.log(`Re-wrapped ${updates.length} note key(s).`);
}

main().catch((error: unknown) => {
  console.error("Note key re-wrap failed.", error instanceof Error ? error.message : "Unknown error.");
  process.exitCode = 1;
});
