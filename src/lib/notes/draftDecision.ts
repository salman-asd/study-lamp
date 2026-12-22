/**
 * Pure decision for an encrypted local note draft versus the server copy.
 * Revision and content decide whether a draft is unsent; timestamps such as
 * `updatedAt` (which also moves on rename/tag/move) are never part of it.
 */

export type DraftPageStatus = "active" | "archived" | "trashed" | "gone";

export type DraftDecision =
  /** Server is still at the draft's base revision: save the draft. */
  | "save"
  /** Server already holds the same content: the draft is safe to delete. */
  | "discard"
  /** Server moved on: keep both copies by creating an offline copy note. */
  | "copy"
  /** Page is trashed or gone: keep the draft and offer restoring it as a new note. */
  | "keep";

export function decideDraft(
  baseRev: number | null | undefined,
  serverRev: number,
  same: boolean,
  pageStatus: DraftPageStatus,
): DraftDecision {
  if (same) return "discard";
  if (pageStatus !== "active" && pageStatus !== "archived") return "keep";
  if (typeof baseRev !== "number" || !Number.isFinite(baseRev)) return "copy";
  if (serverRev === baseRev) return "save";
  return "copy";
}

/**
 * The revision a draft should be compared with. When the server's current revision
 * is one of our own unconfirmed writes, the draft is based on it. Without this,
 * typing on after a queued save would look like a change from another device.
 */
export function effectiveBaseRev(
  baseRev: number | null,
  sent: ReadonlyArray<{ rev: number; digest: string }>,
  serverRev: number,
  serverDigest: string,
): number | null {
  return sent.some((item) => item.rev === serverRev && item.digest === serverDigest) ? serverRev : baseRev;
}
