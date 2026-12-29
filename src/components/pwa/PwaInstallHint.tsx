"use client";

import * as React from "react";
import { X, Download, Share } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { shouldShowInstallHint } from "@/lib/pwa";

const VISITS_KEY = "sl.pwaVisits";
const DISMISS_KEY = "sl.pwaInstallDismissedAt";

export function PwaInstallHint() {
  const pwa = usePwaInstall();
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const timer = window.setTimeout(() => {
      try {
        const visits = Number(window.localStorage.getItem(VISITS_KEY) || "0") + 1;
        window.localStorage.setItem(VISITS_KEY, String(visits));
        const rawDismiss = window.localStorage.getItem(DISMISS_KEY);
        const lastDismissedAt = rawDismiss ? Number(rawDismiss) : null;
        const show = shouldShowInstallHint({
          platform: pwa.platform,
          isStandalone: pwa.isStandalone,
          canInstall: pwa.canInstall,
          visits,
          lastDismissedAt: lastDismissedAt && Number.isFinite(lastDismissedAt) ? lastDismissedAt : null,
          now: Date.now(),
        });
        setVisible(show);
      } catch {
        setVisible(false);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pwa.platform, pwa.isStandalone, pwa.canInstall]);

  if (!visible || pwa.isStandalone) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore.
    }
  };

  return (
    <div
      role="region"
      aria-label="Install Study Lamp"
      className="fixed bottom-[calc(max(1rem,env(safe-area-inset-bottom))+var(--bottom-nav-space)+var(--bottom-nav-extra))] left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm shadow-lg"
    >
      {pwa.platform === "ios" ? (
        <>
          <Share className="h-4 w-4 shrink-0 text-accent" aria-hidden />
          <p className="min-w-0 flex-1 text-xs">
            Install Study Lamp: tap <span className="font-medium">Share</span>, then{" "}
            <span className="font-medium">Add to Home Screen</span>.
          </p>
        </>
      ) : (
        <>
          <Download className="h-4 w-4 shrink-0 text-accent" aria-hidden />
          <p className="min-w-0 flex-1 text-xs">Install Study Lamp for faster access and offline support.</p>
          <Button
            type="button"
            size="sm"
            onClick={async () => {
              const accepted = await pwa.promptInstall();
              if (accepted) dismiss();
            }}
          >
            Install
          </Button>
        </>
      )}
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss install hint"
        className="shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
