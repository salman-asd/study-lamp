export type ImageAlign = "left" | "center" | "right";

export const IMAGE_ALIGN_LABELS: Record<ImageAlign, string> = {
  left: "Align left",
  center: "Align center",
  right: "Align right",
};

/**
 * Maps a horizontal pointer coordinate inside the editor container to left,
 * center, or right image alignment.
 */
export function resolveHorizontalImageAlign(
  clientX: number,
  containerRect: { left: number; width: number },
): ImageAlign {
  if (
    !Number.isFinite(clientX)
    || !Number.isFinite(containerRect.left)
    || !Number.isFinite(containerRect.width)
    || containerRect.width <= 0
  ) {
    return "left";
  }
  const ratio = (clientX - containerRect.left) / containerRect.width;
  if (ratio < 0.34) return "left";
  if (ratio > 0.66) return "right";
  return "center";
}

/**
 * Returns true when dropping a dragged node back onto its own document range
 * (for instance, dragging horizontally on the same row to change alignment).
 */
export function isInPlaceDropRange(
  insertPos: number,
  sourceRange: { from: number; to: number } | null,
): boolean {
  if (!sourceRange) return false;
  return insertPos >= sourceRange.from && insertPos <= sourceRange.to;
}
