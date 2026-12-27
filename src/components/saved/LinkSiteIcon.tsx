"use client";

import * as React from "react";
import { faviconUrlOf, letterAvatar } from "@/lib/links";
import { cn } from "@/lib/utils";

const CONTAINER_SIZES = {
  sm: "h-6 w-6 rounded text-xs",
  md: "h-7 w-7 rounded-md text-xs",
  lg: "h-8 w-8 rounded-md text-sm",
} as const;

/**
 * Bookmark site favicon filled edge-to-edge without padding or background box,
 * falling back to the domain's first-letter avatar when unavailable or offline.
 */
export function LinkSiteIcon({
  url,
  size = "md",
  className,
}: {
  url: string;
  size?: keyof typeof CONTAINER_SIZES;
  className?: string;
}) {
  const src = faviconUrlOf(url);
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden",
        !showImage && "border border-border/60 bg-secondary font-display font-semibold text-foreground",
        CONTAINER_SIZES[size],
        className,
      )}
    >
      {showImage ? (
        // External site favicons come from arbitrary domains via Google's favicon service; next/image is not suitable here.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src as string}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="h-full w-full object-contain"
          onLoad={(event) => {
            if (event.currentTarget.naturalWidth === 0) setFailedSrc(src);
          }}
          onError={() => setFailedSrc(src)}
        />
      ) : (
        letterAvatar(url)
      )}
    </span>
  );
}
