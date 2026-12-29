/**
 * Pure scroll-progress maths behind the phone title bar, bottom navigation bar, and + button.
 *
 * - one value, progress: 0 = fully shown, 1 = fully hidden
 * - each scroll step: progress = clamp(progress + scrollDelta / 96, 0, 1)
 * - scroll up reveals immediately from the current value, anywhere on the page
 * - near the top (under 96 px), progress can never exceed scrollTop / 96
 * - short pages (under 180 px of scroll range) never hide
 * - rubber-band overscroll is clamped before comparing
 * - when scrolling stops, progress >= 0.5 snaps to 1, otherwise to 0 (always 0 near the top),
 *   over 240 ms cubic-bezier(0.22, 1, 0.36, 1)
 */

export const CHROME_TRAVEL_DISTANCE = 96;
export const CHROME_SHORT_PAGE = 180;
export const CHROME_SNAP_THRESHOLD = 0.5;
export const CHROME_SNAP_DURATION_MS = 240;
export const CHROME_IDLE_MS = 120;
export const KEYBOARD_HEIGHT_DELTA = 150;

const SNAP_X1 = 0.22;
const SNAP_Y1 = 1;
const SNAP_X2 = 0.36;
const SNAP_Y2 = 1;

export interface ChromeScrollState {
  /** 0 = fully shown, 1 = fully hidden. */
  progress: number;
  lastScrollTop: number;
}

export interface ChromeScrollSample {
  scrollTop: number;
  maxScroll: number;
}

export function clampChromeProgress(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.min(1, Math.max(0, progress));
}

export function clampScrollSample(sample: ChromeScrollSample): { scrollTop: number; maxScroll: number } {
  const maxScroll = Math.max(0, sample.maxScroll);
  const scrollTop = Math.min(Math.max(sample.scrollTop, 0), maxScroll);
  return { scrollTop, maxScroll };
}

export function initialChromeScrollState(scrollTop = 0): ChromeScrollState {
  return {
    progress: 0,
    lastScrollTop: Number.isFinite(scrollTop) ? Math.max(0, scrollTop) : 0,
  };
}

export function nextChromeScrollState(
  state: ChromeScrollState,
  sample: ChromeScrollSample,
): ChromeScrollState {
  const { scrollTop, maxScroll } = clampScrollSample(sample);

  if (maxScroll < CHROME_SHORT_PAGE) {
    if (state.progress === 0 && state.lastScrollTop === scrollTop) return state;
    return { progress: 0, lastScrollTop: scrollTop };
  }

  const delta = scrollTop - state.lastScrollTop;
  const rawProgress = clampChromeProgress(state.progress + delta / CHROME_TRAVEL_DISTANCE);
  const nearTopCap = scrollTop < CHROME_TRAVEL_DISTANCE ? scrollTop / CHROME_TRAVEL_DISTANCE : 1;
  const progress = Math.min(rawProgress, nearTopCap);

  if (progress === state.progress && scrollTop === state.lastScrollTop) {
    return state;
  }

  return { progress, lastScrollTop: scrollTop };
}

export function chromeSnapTarget(
  state: ChromeScrollState,
  sample: ChromeScrollSample,
): 0 | 1 {
  const { scrollTop, maxScroll } = clampScrollSample(sample);
  if (maxScroll < CHROME_SHORT_PAGE || scrollTop < CHROME_TRAVEL_DISTANCE) {
    return 0;
  }
  return state.progress >= CHROME_SNAP_THRESHOLD ? 1 : 0;
}

function sampleBezier(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u;
}

function sampleBezierDerivative(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * p1 + 6 * inv * u * (p2 - p1) + 3 * u * u * (1 - p2);
}

/** Evaluates cubic-bezier(0.22, 1, 0.36, 1) for normalized time t in [0, 1]. */
export function easeChromeSnap(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  let lo = 0;
  let hi = 1;
  let u = t;
  for (let i = 0; i < 8; i++) {
    const x = sampleBezier(u, SNAP_X1, SNAP_X2) - t;
    if (Math.abs(x) < 1e-7) break;
    if (x < 0) lo = u;
    else hi = u;
    const dx = sampleBezierDerivative(u, SNAP_X1, SNAP_X2);
    const next = dx > 1e-6 ? u - x / dx : (lo + hi) / 2;
    u = next > lo && next < hi ? next : (lo + hi) / 2;
  }
  return sampleBezier(u, SNAP_Y1, SNAP_Y2);
}

export function interpolateChromeSnap(
  fromProgress: number,
  toProgress: 0 | 1,
  elapsedMs: number,
  durationMs = CHROME_SNAP_DURATION_MS,
): number {
  if (durationMs <= 0) return toProgress;
  if (elapsedMs <= 0) return clampChromeProgress(fromProgress);
  if (elapsedMs >= durationMs) return toProgress;
  const eased = easeChromeSnap(elapsedMs / durationMs);
  return clampChromeProgress(fromProgress + (toProgress - fromProgress) * eased);
}

/** Phones detect the software keyboard as a large shrink between layout and visual viewport. */
export function isKeyboardHeightDelta(innerHeight: number, viewportHeight: number): boolean {
  return innerHeight - viewportHeight > KEYBOARD_HEIGHT_DELTA;
}
