import { isShareLinkLive } from "@/lib/sharing";
import type { ShareRecord } from "@/types";

export interface ShareBadgeSummary {
  /** True only when at least one live way to open the item exists. */
  shared: boolean;
  linkLive: boolean;
  people: number;
  /** Full badge label, e.g. "Shared · Link + 3". */
  label: string;
}

type BadgeFields = Pick<ShareRecord, "linkEnabled" | "peopleCount"> & { linkExpiresAt?: unknown };

export function summarizeShareBadge(
  share: BadgeFields | null | undefined,
  now: number = Date.now(),
): ShareBadgeSummary {
  const people = share ? Math.max(0, share.peopleCount || 0) : 0;
  const linkLive = !!share && isShareLinkLive(share, now);
  if (!share || (!linkLive && people === 0)) {
    return { shared: false, linkLive: false, people, label: "Shared" };
  }
  const details = [
    linkLive ? "Link" : null,
    people > 0 ? `${people} ${people === 1 ? "person" : "people"}` : null,
  ].filter(Boolean).join(" + ");
  return { shared: true, linkLive, people, label: `Shared · ${details}` };
}
