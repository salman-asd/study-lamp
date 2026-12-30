export const END_OF_NOTE_MAX_STRETCH_PX = 40;

export function overscrollStretch(distance: number, max = END_OF_NOTE_MAX_STRETCH_PX): number {
  if (!Number.isFinite(distance) || distance <= 0 || max <= 0) return 0;
  return Math.min(max, max * (1 - Math.exp(-distance / 80)));
}
