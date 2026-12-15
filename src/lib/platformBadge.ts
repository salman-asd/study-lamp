import type { VideoPlatform } from "@/types";

export type PlatformBadgeInfo = {
  key: "youtube" | "facebook" | "vimeo" | "drive" | "link";
  name: string;
  actionLabel: string;
  /** Brand colours live here only; every other surface uses theme tokens. */
  toneClass: string;
};

const BADGES: Record<PlatformBadgeInfo["key"], PlatformBadgeInfo> = {
  youtube: {
    key: "youtube",
    name: "YouTube",
    actionLabel: "Watch on YouTube",
    toneClass: "bg-red-600 text-white",
  },
  facebook: {
    key: "facebook",
    name: "Facebook",
    actionLabel: "Watch on Facebook",
    toneClass: "bg-[#1877F2] text-white",
  },
  vimeo: {
    key: "vimeo",
    name: "Vimeo",
    actionLabel: "Watch on Vimeo",
    toneClass: "bg-black/70 text-white",
  },
  drive: {
    key: "drive",
    name: "Google Drive",
    actionLabel: "Watch on Google Drive",
    toneClass: "bg-black/70 text-white",
  },
  link: {
    key: "link",
    name: "Original video",
    actionLabel: "Watch original video",
    toneClass: "bg-black/70 text-white",
  },
};

export function getPlatformBadge(platform: VideoPlatform | null | undefined): PlatformBadgeInfo {
  switch (platform) {
    case "youtube":
    case "youtube-shorts":
      return BADGES.youtube;
    case "facebook":
      return BADGES.facebook;
    case "vimeo":
      return BADGES.vimeo;
    case "google_drive":
      return BADGES.drive;
    default:
      return BADGES.link;
  }
}
