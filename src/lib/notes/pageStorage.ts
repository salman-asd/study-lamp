/**
 * Large-page planner (v11.2 F7). Thresholds apply to stored bytes (gzip +
 * encrypted), never to raw JSON size (D55). Pure and unit-tested.
 */
export type DriveStatus = "connected" | "needs_reconnect" | "none";
export type LargePref = "ask" | "drive" | "keep";
export type StoragePlan =
  | "inline"
  | "hint"
  | "ask"
  | "drive"
  | "fallback-inline"
  | "local-only"
  | "too-large";

export const KB = 1024;
export const LIMITS = {
  inline: 16 * KB,
  hint: 20 * KB,
  firebaseChars: 60_000,
  firebaseStored: 50_000,
  hard: 5 * 1024 * KB,
} as const;

/**
 * Stored size of the encrypted envelope without actually encrypting: the
 * plaintext is the base64 body string, AES-GCM adds a 16-byte tag, and the
 * envelope adds `n1.<keyId>.` plus a 12-byte IV (16 base64url chars).
 */
export function estimateEnvelopeBytes(base64Length: number, keyId = "k1"): number {
  const ciphertextBytes = base64Length + 16;
  const ciphertextChars = Math.ceil((ciphertextBytes * 4) / 3);
  return `n1.${keyId}.`.length + 16 + 1 + ciphertextChars;
}

export function planPageStorage(input: {
  storedBytes: number;
  chars: number;
  driveStatus: DriveStatus;
  pref: LargePref;
  current: "inline" | "drive";
}): StoragePlan {
  if (input.storedBytes > LIMITS.hard) return "too-large";
  if (input.current === "drive") {
    // Never flip-flop back to Firebase silently.
    return input.driveStatus === "connected" ? "drive" : "local-only";
  }
  if (input.storedBytes <= LIMITS.inline) return "inline";
  if (input.storedBytes <= LIMITS.hint) return "hint";
  const fits = input.chars <= LIMITS.firebaseChars && input.storedBytes <= LIMITS.firebaseStored;
  if (input.pref === "drive" && input.driveStatus === "connected") return "drive";
  if (input.pref === "keep") {
    return fits ? "fallback-inline" : input.driveStatus === "connected" ? "ask" : "local-only";
  }
  return "ask";
}
