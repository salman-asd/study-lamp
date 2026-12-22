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
  dynamicShellFallback: (pathname: string) => string | null;
  isCacheableResponse: (response: {
    type?: string;
    status: number;
    headers?: Record<string, string> | { get(name: string): string | null };
  }) => boolean;
  keysToTrim: (keys: string[], maxEntries: number, protectedPaths?: string[] | Set<string>) => string[];
  isProtectedShellKey: (key: string | { url: string }, protectedPaths?: string[] | Set<string>) => boolean;
  extractNextStaticAssets: (html: string, baseOrigin?: string) => string[];
  isRouteReady: (info: { html: boolean; chunksFound: number; chunksCached: number } | undefined) => boolean;
  mapRouteReadiness: (
    defs: Array<{ route: string; label: string }>,
    routeInfoMap: Record<string, { html: boolean; chunksFound: number; chunksCached: number }> | undefined,
    preparedAtMap?: Record<string, number>,
  ) => Array<{
    route: string;
    label: string;
    ok: boolean;
    html: boolean;
    chunksFound: number;
    chunksCached: number;
    preparedAt: number | null;
  }>;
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

  it("never caches shared note pages", () => {
    const origin = "https://app.example";
    const url = "https://app.example/share/note/abc";
    assert.equal(routing.classifyRequest(url, "GET", "navigate", undefined, origin), null);
    assert.equal(routing.classifyRequest(url, "GET", "cors", { RSC: "1" }, origin), null);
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

  it("maps dynamic section URLs to their offline shell paths", () => {
    assert.equal(routing.dynamicShellFallback("/notes/abc"), "/notes");
    assert.equal(routing.dynamicShellFallback("/study-materials/doc-1"), "/study-materials/__shell");
    assert.equal(routing.dynamicShellFallback("/video/v-1"), "/video/__shell");
    assert.equal(routing.dynamicShellFallback("/playlists/pl-1"), "/playlists/__shell");
    assert.equal(routing.dynamicShellFallback("/playlists/pl-1/v-2"), "/playlists/__shell/__shell");
    assert.equal(routing.dynamicShellFallback("/playlists/import"), null);
    assert.equal(routing.dynamicShellFallback("/admin/users/u1"), null);
    assert.equal(routing.dynamicShellFallback("/dashboard"), null);
  });

  it("trims oldest cache keys and builds deduped warm URL lists", () => {
    assert.deepEqual(routing.keysToTrim(["a", "b", "c", "d"], 2), ["a", "b"]);
    assert.deepEqual(routing.keysToTrim(["a", "b"], 5), []);
    assert.deepEqual(
      routing.buildWarmUrls(["/dashboard", "/notes", "/api/health"], ["/notes", "/goals", "//evil.com", "/__\/auth/x"], 4),
      ["/dashboard", "/notes", "/goals"],
    );
  });

  it("never trims protected sidebar or /offline shell keys", () => {
    const keys = [
      "https://app.example/dashboard",
      "https://app.example/offline",
      "https://app.example/video/v1",
      "https://app.example/notes",
      "https://app.example/video/v2",
      "https://app.example/video/v3",
    ];
    const trimmed = routing.keysToTrim(keys, 4);
    assert.deepEqual(trimmed, [
      "https://app.example/video/v1",
      "https://app.example/video/v2",
    ]);
    assert.equal(routing.isProtectedShellKey("https://app.example/dashboard"), true);
    assert.equal(routing.isProtectedShellKey("https://app.example/offline"), true);
    assert.equal(routing.isProtectedShellKey("https://app.example/video/v1"), false);
  });

  it("extracts and dedupes same-origin /_next/static assets while ignoring cross-origin and /api", () => {
    const sampleHtml = `
      <!doctype html><html><head>
        <link rel="preload" as="script" href="/_next/static/chunks/webpack-123.js">
        <link rel="stylesheet" href="https://app.example/_next/static/css/app-abc.css">
        <script src="/_next/static/chunks/webpack-123.js"></script>
        <script src="https://evil.example/_next/static/chunks/bad.js"></script>
        <link rel="preload" href="/_next/static/media/font-xyz.woff2" as="font">
        <script src="/api/_next/static/chunks/not-static.js"></script>
        <script>self.__next_f.push([1,"\\/_next\\/static\\/chunks\\/app-page-999.js"])</script>
      </head></html>
    `;
    const assets = routing.extractNextStaticAssets(sampleHtml, "https://app.example");
    assert.deepEqual(assets, [
      "/_next/static/chunks/webpack-123.js",
      "/_next/static/css/app-abc.css",
      "/_next/static/media/font-xyz.woff2",
      "/_next/static/chunks/app-page-999.js",
    ]);
  });

  it("maps route readiness strictly from html and chunk counts", () => {
    const mapped = routing.mapRouteReadiness(
      [
        { route: "/dashboard", label: "Dashboard" },
        { route: "/goals", label: "Goals" },
        { route: "/notes", label: "Notes" },
        { route: "/roadmap", label: "Roadmap" },
      ],
      {
        "/dashboard": { html: true, chunksFound: 4, chunksCached: 4 },
        "/goals": { html: true, chunksFound: 4, chunksCached: 3 },
        "/notes": { html: false, chunksFound: 4, chunksCached: 4 },
        "/roadmap": { html: true, chunksFound: 0, chunksCached: 0 },
      },
      { "/dashboard": 12345 },
    );
    assert.equal(mapped[0].ok, true);
    assert.equal(mapped[0].preparedAt, 12345);
    assert.equal(mapped[1].ok, false);
    assert.equal(mapped[2].ok, false);
    assert.equal(mapped[3].ok, false);
  });
});
