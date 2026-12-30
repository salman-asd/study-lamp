import { normalizeLinkUrl } from "@/lib/richTextUrls";

export const LONG_PRESS_DELAY_MS = 480;
export const TOUCH_MOVE_TOLERANCE_PX = 10;

export function getSafeAnchorHref(href: string | null | undefined): string | null {
  if (!href) return null;
  return normalizeLinkUrl(href);
}

export function isWithinTouchTolerance(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  tolerance = TOUCH_MOVE_TOLERANCE_PX,
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) <= tolerance;
}

export function shouldTriggerTouchLinkTap(params: {
  pointerType: string;
  moved: boolean;
  elapsedMs: number;
  longPressTriggered: boolean;
  editable: boolean;
}): boolean {
  return (
    params.editable &&
    params.pointerType === "touch" &&
    !params.moved &&
    !params.longPressTriggered &&
    params.elapsedMs < LONG_PRESS_DELAY_MS
  );
}

export function formatLinkPreviewLabel(href: string, maxLength = 38): string {
  try {
    const parsed = new URL(href);
    const label =
      parsed.protocol === "mailto:"
        ? parsed.pathname
        : `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`;
    if (label.length <= maxLength) return label;
    return `${label.slice(0, maxLength - 1)}…`;
  } catch {
    return href.length <= maxLength ? href : `${href.slice(0, maxLength - 1)}…`;
  }
}
