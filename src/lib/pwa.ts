export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function isPwaStandalone(navigatorValue: Navigator, matchMediaValue: (query: string) => MediaQueryList): boolean {
  const safariStandalone = "standalone" in navigatorValue
    ? Boolean((navigatorValue as Navigator & { standalone?: boolean }).standalone)
    : false;
  return safariStandalone || matchMediaValue("(display-mode: standalone)").matches;
}
