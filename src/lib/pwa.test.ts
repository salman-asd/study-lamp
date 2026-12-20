import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  IOS_HINT_COOLDOWN_MS,
  detectPwaPlatform,
  mapAuthErrorCode,
  shouldShowHeaderInstallOption,
  shouldShowInstallHint,
  shouldSignOutOnAuthError,
} from "./pwa";

describe("pwa platform and auth helpers", () => {
  it("detects iOS, iPadOS-as-Mac, macOS Safari, Chromium, Firefox, and other", () => {
    assert.equal(detectPwaPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15"), "ios");
    assert.equal(detectPwaPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", 5), "ios");
    assert.equal(detectPwaPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/17.5 Safari/605.1.15", 0), "macos-safari");
    assert.equal(detectPwaPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36"), "chromium");
    assert.equal(detectPwaPlatform("Mozilla/5.0 (Linux; Android 14) Chrome/130.0.0.0 Mobile Safari/537.36"), "chromium");
    assert.equal(detectPwaPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Firefox/131.0"), "firefox");
    assert.equal(detectPwaPlatform("CustomAgent/1.0"), "other");
  });

  it("applies install hint visit and dismissal timing rules", () => {
    const now = 20 * 24 * 60 * 60 * 1_000;
    assert.equal(
      shouldShowInstallHint({ platform: "ios", isStandalone: true, canInstall: false, visits: 5, lastDismissedAt: null, now }),
      false,
    );
    assert.equal(
      shouldShowInstallHint({ platform: "ios", isStandalone: false, canInstall: false, visits: 1, lastDismissedAt: null, now }),
      true,
    );
    assert.equal(
      shouldShowInstallHint({ platform: "ios", isStandalone: false, canInstall: false, visits: 1, lastDismissedAt: now - 1_000, now }),
      false,
    );
    assert.equal(
      shouldShowInstallHint({ platform: "ios", isStandalone: false, canInstall: false, visits: 1, lastDismissedAt: now - IOS_HINT_COOLDOWN_MS - 1, now }),
      true,
    );
    assert.equal(
      shouldShowInstallHint({ platform: "chromium", isStandalone: false, canInstall: true, visits: 2, lastDismissedAt: null, now }),
      false,
    );
    assert.equal(
      shouldShowInstallHint({ platform: "chromium", isStandalone: false, canInstall: true, visits: 3, lastDismissedAt: null, now }),
      true,
    );
  });

  it("maps auth redirect/popup errors and never signs out on network error", () => {
    assert.ok(mapAuthErrorCode("auth/account-exists-with-different-credential").includes("different sign-in method"));
    assert.ok(mapAuthErrorCode("auth/network-request-failed").includes("Network error"));
    assert.equal(shouldSignOutOnAuthError({ code: "auth/network-request-failed" }), false);
    assert.equal(shouldSignOutOnAuthError({ code: "unavailable" }), false);
    assert.equal(shouldSignOutOnAuthError({ code: "auth/user-disabled" }), true);
    assert.equal(shouldSignOutOnAuthError(new Error("offline")), false);
  });

  it("shows header Install app option only when installable and not standalone", () => {
    assert.equal(shouldShowHeaderInstallOption({ canInstall: true, isStandalone: false }), true);
    assert.equal(shouldShowHeaderInstallOption({ canInstall: false, isStandalone: false }), false);
    assert.equal(shouldShowHeaderInstallOption({ canInstall: true, isStandalone: true }), false);
  });
});
