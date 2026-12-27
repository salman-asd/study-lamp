"use client";

import * as React from "react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { isPwaStandalone } from "@/lib/pwa";
import { EMBED_MIN_WIDTH, isEmbedAllowed } from "@/lib/viewerCapability";

const noopSubscribe = () => () => undefined;

export function useEmbedAllowed(): boolean {
  const wide = useMediaQuery(`(min-width: ${EMBED_MIN_WIDTH}px)`, true);
  const coarsePointer = useMediaQuery("(pointer: coarse)");
  const standalone = React.useSyncExternalStore(
    noopSubscribe,
    () => isPwaStandalone(navigator, window.matchMedia.bind(window)),
    () => false,
  );
  return isEmbedAllowed({ standalone, coarsePointer, width: wide ? EMBED_MIN_WIDTH : 0 });
}
