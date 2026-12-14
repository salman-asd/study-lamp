export type MobileOS = "android" | "ios" | "other";

export function detectMobileOS(userAgent: string, maxTouchPoints = 0): MobileOS {
  if (/android/i.test(userAgent)) return "android";
  if (/iphone|ipad|ipod/i.test(userAgent)) return "ios";
  // iPadOS 13+ reports itself as a Mac; touch points tell them apart.
  if (/macintosh/i.test(userAgent) && maxTouchPoints > 1) return "ios";
  return "other";
}

export interface WatchLink {
  href: string;
  newTab: boolean;
}

/**
 * The "Watch on YouTube" target. Only YouTube links change; everything else keeps `fallbackHref`.
 * Android: an intent URL opens the YouTube app, and falls back to the web page when it is not installed.
 * iOS: a plain https link, which iOS hands to the app (universal link) when it is installed.
 */
export function buildWatchLink({
  fallbackHref, youtubeVideoId, startSeconds = 0, os,
}: {
  fallbackHref: string;
  youtubeVideoId?: string | null;
  startSeconds?: number;
  os: MobileOS;
}): WatchLink {
  if (!youtubeVideoId || !/^[\w-]{11}$/.test(youtubeVideoId)) return { href: fallbackHref, newTab: true };

  const seconds = Math.floor(startSeconds);
  const path = `www.youtube.com/watch?v=${youtubeVideoId}${seconds > 0 ? `&t=${seconds}s` : ""}`;
  const webUrl = `https://${path}`;

  if (os === "android") {
    return {
      href: `intent://${path}#Intent;scheme=https;package=com.google.android.youtube;S.browser_fallback_url=${encodeURIComponent(webUrl)};end`,
      newTab: false,
    };
  }
  return { href: webUrl, newTab: true };
}
