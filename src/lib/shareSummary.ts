import { isShareExpired, isShareRevoked } from "@/lib/sharing";
import type { ShareRecord } from "@/types";

/** Who besides the owner (and app admins) can open a playlist. Only share records decide this. */
export type ShareAccess = "private" | "people" | "link";

type AccessFields = Pick<ShareRecord, "visibility" | "expiresAt" | "revokedAt" | "recipientEmail">;

export function summarizeShareAccess(shares: AccessFields[]): ShareAccess {
  const live = shares.filter((share) => !isShareRevoked(share) && !isShareExpired(share));
  if (live.some((share) => share.visibility !== "private")) return "link";
  if (live.some((share) => !!share.recipientEmail)) return "people";
  return "private";
}

export const SHARE_ACCESS_LABELS: Record<ShareAccess, string> = {
  private: "Private",
  people: "Shared with people",
  link: "Link sharing on",
};
