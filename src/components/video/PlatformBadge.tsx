"use client";

import { ExternalLink, Facebook, Globe, HardDrive, Video, Youtube } from "lucide-react";
import { getPlatformBadge } from "@/lib/platformBadge";
import { cn } from "@/lib/utils";
import type { VideoPlatform } from "@/types";

export function PlatformIcon({
  platform,
  className,
}: {
  platform: VideoPlatform | null | undefined;
  className?: string;
}) {
  const { key } = getPlatformBadge(platform);
  const Icon =
    key === "youtube" ? Youtube
      : key === "facebook" ? Facebook
      : key === "vimeo" ? Video
      : key === "drive" ? HardDrive
      : Globe;
  return <Icon className={className} aria-hidden="true" />;
}

/**
 * Clickable platform logo badge shown on a video card's thumbnail. It is the
 * link to the original platform, replacing the old "Watch on …" text button.
 * The badge is a sibling of the thumbnail <Link> (never nested inside it).
 */
export function PlatformBadge({
  platform,
  href,
  newTab = true,
  className,
}: {
  platform: VideoPlatform | null | undefined;
  href: string;
  newTab?: boolean;
  className?: string;
}) {
  const info = getPlatformBadge(platform);
  return (
    <a
      href={href}
      {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      aria-label={`${info.actionLabel} (opens in a new tab)`}
      title={info.actionLabel}
      onClick={(event) => event.stopPropagation()}
      className={cn(
        "group/badge inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold shadow-sm transition-all duration-200",
        "hover:scale-105 hover:shadow-md hover:ring-2 hover:ring-white/80",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80",
        "motion-reduce:transition-none",
        info.toneClass,
        className,
      )}
    >
      <PlatformIcon platform={platform} className="h-3.5 w-3.5 shrink-0" />
      <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-80" aria-hidden="true" />
      <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-hover/badge:max-w-12 group-hover/badge:opacity-100 group-focus-visible/badge:max-w-12 group-focus-visible/badge:opacity-100 motion-reduce:transition-none">
        Watch
      </span>
    </a>
  );
}
