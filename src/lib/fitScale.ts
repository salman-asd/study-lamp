/** Sizing rules for showing fixed-width content (a printed page, a Google viewer) in a narrower box. Pure. */
export const MIN_ZOOM = 50;
export const MAX_ZOOM = 300;
export const ZOOM_STEP = 25;

export function clampZoom(zoom: number): number {
  return Number.isFinite(zoom) ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom))) : 100;
}

/** 1 when the content already fits; never enlarges. */
export function fitScale(containerWidth: number, contentWidth: number): number {
  return containerWidth > 0 && contentWidth > containerWidth ? containerWidth / contentWidth : 1;
}

/**
 * Size to give an iframe so that, after `scale`, it fills the box.
 * `baseWidth` is the width the embedded page is designed for (0 = it adapts to any width).
 */
export function frameGeometry(box: { width: number; height: number }, baseWidth: number, zoom: number) {
  const scale = fitScale(box.width, baseWidth) * (clampZoom(zoom) / 100);
  return { scale, width: Math.max(baseWidth, box.width / scale), height: box.height / scale };
}
