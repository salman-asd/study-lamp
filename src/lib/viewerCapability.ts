/**
 * Whether Google's preview iframe may load by itself on this device. Pure.
 * Phones, touch devices and the installed app have no reliable Google cookie inside a frame, and Google's
 * pages open outside the app there, so the Study Lamp reader comes first.
 */
export interface ViewerEnvironment {
  standalone: boolean;
  coarsePointer: boolean;
  width: number;
}

export const EMBED_MIN_WIDTH = 1024;

export function isEmbedAllowed({ standalone, coarsePointer, width }: ViewerEnvironment): boolean {
  return !standalone && !coarsePointer && width >= EMBED_MIN_WIDTH;
}
