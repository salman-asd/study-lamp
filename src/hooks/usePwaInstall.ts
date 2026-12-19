"use client";

import * as React from "react";
import type { InstallPromptEvent } from "@/lib/pwa";
import { isPwaStandalone } from "@/lib/pwa";

export function usePwaInstall() {
  const [promptEvent, setPromptEvent] = React.useState<InstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = React.useState(false);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setIsStandalone(isPwaStandalone(navigator, window.matchMedia));
    }, 0);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onPrompt);
    };
  }, []);

  const promptInstall = React.useCallback(async () => {
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const result = await promptEvent.userChoice;
    if (result.outcome === "accepted") setPromptEvent(null);
    return result.outcome === "accepted";
  }, [promptEvent]);

  return { canInstall: !!promptEvent, isStandalone, promptInstall };
}
