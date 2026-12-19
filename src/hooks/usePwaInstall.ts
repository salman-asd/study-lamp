"use client";

import * as React from "react";
import { detectPwaPlatform, isPwaStandalone, type InstallPromptEvent, type PwaPlatform } from "@/lib/pwa";

export function usePwaInstall() {
  const [promptEvent, setPromptEvent] = React.useState<InstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = React.useState(false);
  const [platform, setPlatform] = React.useState<PwaPlatform>("other");

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setIsStandalone(isPwaStandalone(navigator, window.matchMedia));
      setPlatform(detectPwaPlatform(navigator.userAgent, navigator.maxTouchPoints));
    }, 0);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setPromptEvent(null);
      setIsStandalone(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const promptInstall = React.useCallback(async () => {
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const result = await promptEvent.userChoice;
    if (result.outcome === "accepted") setPromptEvent(null);
    return result.outcome === "accepted";
  }, [promptEvent]);

  return { canInstall: !!promptEvent, isStandalone, platform, promptInstall };
}
