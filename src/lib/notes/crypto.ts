/**
 * Isomorphic crypto module for the Note feature.
 * WebCrypto only (globalThis.crypto.subtle); no Node "crypto" import.
 * Encrypts/decrypts note text before it reaches Firestore.
 */
export class NoteCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoteCryptoError";
  }
}

export type NoteAadField = "m" | "m:title" | "m:tags" | "m:excerpt" | "b" | "tpl";

/** AAD = `${uid}|${pageId}|${field}`. New metadata writes use m:title / m:tags / m:excerpt. */
export function buildAAD(uid: string, pageId: string, field: NoteAadField): string {
  return `${uid}|${pageId}|${field}`;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | ArrayBufferView): string {
  const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let str = "";
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function base64UrlToArrayBuffer(str: string): ArrayBuffer {
  const base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export async function importDataKey(base64: string): Promise<CryptoKey> {
  const raw = base64UrlToArrayBuffer(base64);
  return globalThis.crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/** Encrypted envelope format: "n1.<keyId>.<iv>.<ct>" (base64url, random 96-bit IV) */
export async function encryptString(
  key: CryptoKey,
  plaintext: string,
  aad: string,
  keyId: string = "k1"
): Promise<string> {
  const encoder = new TextEncoder();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(aad) },
    key,
    encoder.encode(plaintext)
  );
  return `n1.${keyId}.${arrayBufferToBase64Url(iv)}.${arrayBufferToBase64Url(ciphertext)}`;
}

/**
 * `expectedKeyId` makes a server-side data-key rotation fail with a clear error
 * instead of "Unsupported key version k1". Legacy callers may omit it.
 */
export async function decryptString(
  key: CryptoKey,
  envelope: string,
  aad: string,
  expectedKeyId?: string
): Promise<string> {
  const parts = envelope.split(".");
  if (parts.length !== 4 || parts[0] !== "n1") {
    throw new NoteCryptoError("Invalid envelope format");
  }
  const [, keyId, ivB64, ctB64] = parts;
  if (expectedKeyId && keyId !== expectedKeyId) {
    throw new NoteCryptoError("The note key changed; reload the page to fetch the current key");
  }
  const iv = base64UrlToArrayBuffer(ivB64);
  const ciphertext = base64UrlToArrayBuffer(ctB64);
  const encoder = new TextEncoder();
  try {
    const plaintext = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: encoder.encode(aad) },
      key,
      ciphertext
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    throw new NoteCryptoError("Decryption failed");
  }
}

/** gzip when CompressionStream exists; else comp "none" */
export async function encodeBody(json: unknown): Promise<{ b: string; comp: "gz" | "none"; bytes: number }> {
  const text = JSON.stringify(json);
  if (typeof CompressionStream !== "undefined") {
    const stream = new CompressionStream("gzip");
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const encoder = new TextEncoder();
    writer.write(encoder.encode(text));
    writer.close();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const compressed = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      compressed.set(chunk, offset);
      offset += chunk.length;
    }
    return { b: arrayBufferToBase64Url(compressed.buffer), comp: "gz", bytes: compressed.length };
  }
  const bytes = new TextEncoder().encode(text);
  return { b: arrayBufferToBase64Url(bytes.buffer), comp: "none", bytes: bytes.length };
}

export async function decodeBody(envelope: { b: string; comp: "gz" | "none" }): Promise<unknown> {
  const raw = base64UrlToArrayBuffer(envelope.b);
  if (envelope.comp === "gz") {
    if (typeof DecompressionStream === "undefined") {
      throw new NoteCryptoError("DecompressionStream not available");
    }
    const stream = new DecompressionStream("gzip");
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    writer.write(new Uint8Array(raw));
    writer.close();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const decompressed = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      decompressed.set(chunk, offset);
      offset += chunk.length;
    }
    return JSON.parse(new TextDecoder().decode(decompressed));
  }
  return JSON.parse(new TextDecoder().decode(new Uint8Array(raw)));
}