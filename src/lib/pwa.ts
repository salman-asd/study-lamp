export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type PwaPlatform = "ios" | "macos-safari" | "chromium" | "firefox" | "other";

export const IOS_HINT_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1_000;
export const CHROMIUM_MIN_VISITS = 3;

export function isPwaStandalone(
  navigatorValue: Navigator,
  matchMediaValue: (query: string) => MediaQueryList,
): boolean {
  const safariStandalone = "standalone" in navigatorValue
    ? Boolean((navigatorValue as Navigator & { standalone?: boolean }).standalone)
    : false;
  return safariStandalone || matchMediaValue("(display-mode: standalone)").matches;
}

export function detectPwaPlatform(userAgent: string, maxTouchPoints = 0): PwaPlatform {
  const ua = userAgent || "";
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (isIos) return "ios";

  const isFirefox = /Firefox|FxiOS/i.test(ua);
  if (isFirefox) return "firefox";

  const isChromium = /Chrome|Chromium|Edg|Brave|OPR|SamsungBrowser/i.test(ua);
  if (isChromium) return "chromium";

  const isMacSafari = /Macintosh/i.test(ua) && /Safari/i.test(ua) && !isChromium;
  if (isMacSafari) return "macos-safari";

  return "other";
}

export function shouldShowInstallHint(params: {
  platform: PwaPlatform;
  isStandalone: boolean;
  canInstall: boolean;
  visits: number;
  lastDismissedAt: number | null;
  now: number;
}): boolean {
  if (params.isStandalone) return false;
  if (params.platform === "ios") {
    if (params.lastDismissedAt !== null && params.now - params.lastDismissedAt < IOS_HINT_COOLDOWN_MS) {
      return false;
    }
    return true;
  }
  if (params.platform === "chromium") {
    if (!params.canInstall) return false;
    if (params.visits < CHROMIUM_MIN_VISITS) return false;
    if (params.lastDismissedAt !== null && params.now - params.lastDismissedAt < IOS_HINT_COOLDOWN_MS) {
      return false;
    }
    return true;
  }
  return false;
}

export function shouldShowHeaderInstallOption(params: {
  canInstall: boolean;
  isStandalone: boolean;
}): boolean {
  return params.canInstall && !params.isStandalone;
}

export function mapAuthErrorCode(code: string | undefined): string {
  switch (code) {
    case "auth/account-exists-with-different-credential":
      return "An account already exists with this email using a different sign-in method. Try signing in with your email and password instead.";
    case "auth/popup-blocked":
      return "Sign-in popup was blocked by your browser. Allow popups or try again.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "Sign-in was cancelled.";
    case "auth/network-request-failed":
      return "Network error during sign-in. Check your connection and try again.";
    default:
      return "Sign-in could not finish. Please try again.";
  }
}

/**
 * Offline cold-start invariant (O11): a network error or offline token refresh
 * failure must NEVER sign the user out.
 */
export function shouldSignOutOnAuthError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  if (typeof code !== "string") return false;
  if (
    code === "auth/network-request-failed" ||
    code === "unavailable" ||
    code === "deadline-exceeded"
  ) {
    return false;
  }
  return code === "auth/user-disabled" || code === "auth/user-token-expired" || code === "auth/invalid-user-token";
}
