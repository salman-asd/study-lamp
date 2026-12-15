"use client";
import * as React from "react";
import { detectVideoPlatform, getExternalWatchAction } from "@/lib/video-platforms";
import { buildWatchLink, detectMobileOS, type MobileOS } from "@/lib/youtubeLink";

const subscribe = () => () => {};
const readOS = () => detectMobileOS(navigator.userAgent, navigator.maxTouchPoints);
const serverOS = (): MobileOS => "other";

export function useWatchLink(videoUrl: string, youtubeVideoId?: string | null, startSeconds = 0) {
  const os = React.useSyncExternalStore(subscribe, readOS, serverOS);
  const action = getExternalWatchAction(videoUrl);
  const platform = detectVideoPlatform(videoUrl);
  return { label: action.label, platform, ...buildWatchLink({ fallbackHref: action.href, youtubeVideoId, startSeconds, os }) };
}
