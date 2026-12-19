import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);

interface SwRoutingApi {
  PIN_CACHE_NAME: string;
  IMAGE_CACHE_NAME: string;
  classifyRequest: (
    url: string,
    method: string,
    mode: string,
    headers?: Record<string, string> | { get(name: string): string | null },
    baseOrigin?: string,
  ) => "static" | "image" | "wasm" | "rsc" | "navigation" | null;
  cacheNamesForVersion: (version: string) => {
    version: string;
    staticCache: string;
    shellCache: string;
    rscCache: string;
    wasmCache: string;
    imageCache: string;
    pinCache: string;
  };
  parseCacheVersion: (name: string) => { kind: string; version: string | null } | null;
  shouldDeleteCacheOnActivate: (
    cacheName: string,
    current: ReturnType<SwRoutingApi["cacheNamesForVersion"]>,
  ) => boolean;
  shouldReloadOnControllerChange: (params: { hadController: boolean; userRequested: boolean }) => boolean;
  isDynamicRoutePath: (pathname: string) => boolean;
  staticSectionFallbackPath: (pathname: string) => string | null;
  isCacheableResponse: (response: {
    type?: string;
    status: number;
    headers?: Record<string, string> | { get(name: string): string | null };
  }) => boolean;
  keysToTrim: (keys: string[], maxEntries: number) => string[];
  buildWarmUrls: (sidebarRoutes: string[], recentRoutes: string[], maxTotal?: number) => string[];
}

const routing = require("../../public/sw-routing.js") as SwRoutingApi;

describe("service worker routing (public/sw-routing.js)", () => {
  it("classifies static, wasm, image, rsc, and navigation requests", () => {
    const origin = "https://app.example";
    assert.equal(routing.classifyRequest("https://app.example/_next/static/chunk.js", "GET", "cors", undefined, origin), "static");
    assert.equal(routing.classifyRequest("https://app.example/icons/icon-192.png", "GET", "cors", undefined, origin), "static");
    assert.equal(routing.classifyRequest("https://app.example/fonts/inter.woff2", "GET", "cors", undefined, origin), "static");
    assert.equal(routing.classifyRequest("https://app.example/wasm/pdfium.wasm?v=1", "GET", "cors", undefined, origin), "wasm");
    assert.equal(routing.classifyRequest("https://app.example/_next/image?url=%2Fx&w=256&q=75", "GET", "cors", undefined, origin), "image");
    assert.equal(routing.classifyRequest("https://app.example/dashboard?_rsc=abc", "GET", "cors", undefined, origin), "rsc");
    assert.equal(routing.classifyRequest("https://app.example/dashboard", "GET", "cors", { RSC: "1" }, origin), "rsc");
    assert.equal(routing.classifyRequest("https://app.example/goals", "GET", "navigate", undefined, origin), "navigation");
  });

  it("never handles API, auth, Firebase, Google, cross-origin, or non-GET requests", () => {
    const origin = "https://app.example";
    assert.equal(routing.classifyRequest("https://app.example/api/documents/1", "GET", "cors", undefined, origin), null);
    assert.equal(routing.classifyRequest("https://app.example/api/health", "HEAD", "cors", undefined, origin), null);
    assert.equal(routing.classifyRequest("https://app.example/__/auth/handler", "GET", "navigate", undefined, origin), null);
    assert.equal(routing.classifyRequest("https://firestore.googleapis.com/v1/projects/x", "GET", "cors"), null);
    assert.equal(routing.classifyRequest("https://identitytoolkit.googleapis.com/v1/x", "GET", "cors"), null);
    assert.equal(routing.classifyRequest("https://accounts.google.com/o/oauth2/auth", "GET", "navigate"), null);
    assert.equal(routing.classifyRequest("https://other.example/icons/icon-192.png", "GET", "cors", undefined, origin), null);
    assert.equal(routing.classifyRequest("https://app.example/goals", "POST", "navigate", undefined, origin), null);
    assert.equal(routing.classifyRequest("not a url", "GET", "navigate"), null);
  });

  it("parses cache names and preserves current, image, and pinned caches on activate", () => {
    const current = routing.cacheNamesForVersion("abc123");
    assert.deepEqual(routing.parseCacheVersion("sl-abc123-static"), { kind: "static", version: "abc123" });
    assert.deepEqual(routing.parseCacheVersion("sl-abc123-shell"), { kind: "shell", version: "abc123" });
    assert.deepEqual(routing.parseCacheVersion("sl-wasm-abc123"), { kind: "wasm", version: "abc123" });
    assert.deepEqual(routing.parseCacheVersion("sl-pin-v1"), { kind: "pin", version: null });
    assert.deepEqual(routing.parseCacheVersion("sl-img"), { kind: "image", version: null });
    assert.equal(routing.parseCacheVersion("other-cache"), null);

    assert.equal(routing.shouldDeleteCacheOnActivate(current.staticCache, current), false);
    assert.equal(routing.shouldDeleteCacheOnActivate(current.shellCache, current), false);
    assert.equal(routing.shouldDeleteCacheOnActivate(current.rscCache, current), false);
    assert.equal(routing.shouldDeleteCacheOnActivate(current.wasmCache, current), false);
    assert.equal(routing.shouldDeleteCacheOnActivate("sl-pin-v1", current), false);
    assert.equal(routing.shouldDeleteCacheOnActivate("sl-img", current), false);
    assert.equal(routing.shouldDeleteCacheOnActivate("sl-old-static", current), true);
    assert.equal(routing.shouldDeleteCacheOnActivate("sl-old-shell", current), true);
    assert.equal(routing.shouldDeleteCacheOnActivate("sl-2-static", current), true);
    assert.equal(routing.shouldDeleteCacheOnActivate("unrelated", current), false);
  });

  it("reloads on controllerchange only when there was a prior controller and user asked", () => {
    assert.equal(routing.shouldReloadOnControllerChange({ hadController: false, userRequested: false }), false);
    assert.equal(routing.shouldReloadOnControllerChange({ hadController: false, userRequested: true }), false);
    assert.equal(routing.shouldReloadOnControllerChange({ hadController: true, userRequested: false }), false);
    assert.equal(routing.shouldReloadOnControllerChange({ hadController: true, userRequested: true }), true);
  });

  it("rejects opaque, non-200, and Set-Cookie responses", () => {
    assert.equal(routing.isCacheableResponse({ type: "basic", status: 200, headers: {} }), true);
    assert.equal(routing.isCacheableResponse({ type: "opaque", status: 0, headers: {} }), false);
    assert.equal(routing.isCacheableResponse({ type: "basic", status: 204, headers: {} }), false);
    assert.equal(routing.isCacheableResponse({ type: "basic", status: 302, headers: {} }), false);
    assert.equal(routing.isCacheableResponse({ type: "basic", status: 200, headers: { "Set-Cookie": "a=b" } }), false);
  });

  it("never falls back across dynamic [id] routes", () => {
    assert.equal(routing.isDynamicRoutePath("/study-materials/abc"), true);
    assert.equal(routing.isDynamicRoutePath("/video/xyz"), true);
    assert.equal(routing.isDynamicRoutePath("/dashboard"), false);
    assert.equal(routing.staticSectionFallbackPath("/study-materials/abc"), null);
    assert.equal(routing.staticSectionFallbackPath("/dashboard"), "/dashboard");
  });

  it("trims oldest cache keys and builds deduped warm URL lists", () => {
    assert.deepEqual(routing.keysToTrim(["a", "b", "c", "d"], 2), ["a", "b"]);
    assert.deepEqual(routing.keysToTrim(["a", "b"], 5), []);
    assert.deepEqual(
      routing.buildWarmUrls(["/dashboard", "/notes", "/api/health"], ["/notes", "/goals", "//evil.com", "/__\/auth/x"], 4),
      ["/dashboard", "/notes", "/goals"],
    );
  });
});
