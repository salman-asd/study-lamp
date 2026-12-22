/** Pure rules for note shares (mirrors the noteShares block in firestore.rules). */

/** Largest stored (encrypted) note body that can be shared. */
export const NOTE_SHARE_LIMIT_BYTES = 700 * 1024;
export const NOTE_SHARE_MAX_EMAILS = 20;

export interface NoteShareRecord {
  id: string;
  ownerUid: string;
  titleCipher: string;
  bodyCipher: string;
  comp: "gz" | "none";
  bytes: number;
  linkEnabled: boolean;
  recipientEmails: string[];
  createdAt: unknown;
  updatedAt: unknown;
  expiresAt: unknown;
  revokedAt: unknown;
}

export function isShareEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function normalizeShareEmails(emails: string[]): string[] {
  return Array.from(new Set(emails.map((email) => email.trim().toLowerCase()).filter(isShareEmail)))
    .slice(0, NOTE_SHARE_MAX_EMAILS);
}

export function isNoteShareActive(
  record: Pick<NoteShareRecord, "revokedAt" | "expiresAt">,
  now: number = Date.now(),
): boolean {
  if (record.revokedAt) return false;
  const expiresAt = record.expiresAt as { toMillis?: () => number } | null | undefined;
  return !(typeof expiresAt?.toMillis === "function" && expiresAt.toMillis() <= now);
}

export function shareKeyFromHash(hash: string): string | null {
  const key = new URLSearchParams(hash.replace(/^#/, "")).get("k");
  return key && /^[A-Za-z0-9_-]{43}$/.test(key) ? key : null;
}
