import type { ShareExpiryOption, ShareRecord } from "@/types";

export interface ShareAccessContext {
  ownerUid: string;
  linkEnabled: boolean;
  /** Missing/null means the link never expires. */
  linkExpiresAt?: unknown;
  token: string;
  /** Lowercased emails that have a recipient document under this share. */
  recipientEmails?: string[];
}

export interface ShareViewer {
  uid?: string | null;
  verifiedEmail?: string | null;
  emailVerified?: boolean;
}

export function generateShareToken(): string {
  const bytes = new Uint8Array(24);
  const cryptoApi = typeof globalThis !== "undefined" ? globalThis.crypto : null;

  if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
    throw new Error("Secure randomness is unavailable in this environment.");
  }

  cryptoApi.getRandomValues(bytes);

  const encoded = typeof Buffer !== "undefined"
    ? Buffer.from(bytes).toString("base64")
    : btoa(String.fromCharCode(...Array.from(bytes)));

  return encoded
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "")
    .slice(0, 32);
}

/** Coerces a Firestore Timestamp, plain Date, or null/undefined into a
 *  Date (or null) so expiry checks compare consistently regardless of which
 *  shape the caller happens to be holding. */
export function shareTimeToDate(value: unknown): Date | null {
  if (value == null) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "object") {
    const maybeTimestamp = value as { toDate?: () => Date; seconds?: number };

    if (typeof maybeTimestamp.toDate === "function") {
      const date = maybeTimestamp.toDate();
      return date && !Number.isNaN(date.getTime()) ? date : null;
    }

    if (typeof maybeTimestamp.seconds === "number") {
      return new Date(maybeTimestamp.seconds * 1000);
    }

    return null;
  }

  return null;
}

/** Mirrors firestore.rules' isShareLinkExpired(): a missing/null expiry means
 *  the link never expires. */
export function isShareLinkExpired(
  share: { linkExpiresAt?: unknown },
  now: number = Date.now(),
): boolean {
  const expiresAt = shareTimeToDate(share?.linkExpiresAt);
  if (!expiresAt) return false;
  return expiresAt.getTime() <= now;
}

/** A link is usable only while enabled and unexpired. */
export function isShareLinkLive(
  share: { linkEnabled?: boolean; linkExpiresAt?: unknown },
  now: number = Date.now(),
): boolean {
  return share.linkEnabled === true && !isShareLinkExpired(share, now);
}

/** Turns a ShareDialog "Expires" selection into the Date to persist as
 *  linkExpiresAt ("never" clears it back to null). */
export function computeExpiresAt(option: ShareExpiryOption, from: Date = new Date()): Date | null {
  if (option === "never") return null;
  const hours = option === "1h" ? 1 : option === "24h" ? 24 : option === "7d" ? 7 * 24 : 30 * 24;
  return new Date(from.getTime() + hours * 60 * 60 * 1000);
}

/** Best-effort reverse mapping, used to preselect ShareDialog's "Expires"
 *  control when reopening a share that already has an expiry set. */
export function shareExpiryOptionFromDate(linkExpiresAt: unknown): ShareExpiryOption {
  const date = shareTimeToDate(linkExpiresAt);
  if (!date) return "never";
  const daysRemaining = (date.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
  if (daysRemaining <= 0) return "never";
  if (daysRemaining * 24 <= 1) return "1h";
  if (daysRemaining <= 1) return "24h";
  return daysRemaining <= 7 ? "7d" : "30d";
}

export function normalizeShareEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Owner display name stored on shares; never an email address. */
export function normalizeShareOwnerName(name?: string | null): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed || trimmed.includes("@")) return "A Study Lamp user";
  return trimmed;
}

export function isValidShareEmail(email: string): boolean {
  const normalized = normalizeShareEmail(email);
  return normalized.length > 0 && normalized.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

/** Client-side mirror of the access table in firestore.rules. The rules are
 *  the security boundary; this helper keeps UI/tests consistent with them. */
export function canReadSharedItem(
  share: ShareAccessContext,
  viewer?: ShareViewer | null,
): boolean {
  if (!share.token || share.token.length < 20) return false;
  if (viewer?.uid && viewer.uid === share.ownerUid) return true;
  if (isShareLinkLive(share)) return true;
  if (viewer?.emailVerified && viewer.verifiedEmail) {
    const email = normalizeShareEmail(viewer.verifiedEmail);
    return (share.recipientEmails || []).some((recipient) => normalizeShareEmail(recipient) === email);
  }
  return false;
}

export function canManageShare(share: Pick<ShareRecord, "ownerUid">, viewerUid?: string | null): boolean {
  return !!viewerUid && viewerUid === share.ownerUid;
}

export function getShareUrl(token: string, type: "video" | "playlist", baseUrl?: string): string {
  const origin = baseUrl || (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000");
  return `${origin}/share/${type}/${token}`;
}

export function getShareDocSummary(share: Partial<ShareRecord> | null): string {
  if (!share) return "This shared item is unavailable.";
  if (share.entityType === "playlist") return `Shared playlist: ${share.title || "Untitled playlist"}`;
  return `Shared video: ${share.title || "Untitled video"}`;
}
