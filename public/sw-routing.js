(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.SLRouting = api;
  }
})(typeof self !== "undefined" ? self : globalThis, function () {
  "use strict";

  const PIN_CACHE_NAME = "sl-pin-v1";
  const IMAGE_CACHE_NAME = "sl-img";

  const STATIC_SECTION_ROUTES = new Set([
    "/dashboard",
    "/learning",
    "/playlists",
    "/library",
    "/favorites",
    "/watch-later",
    "/bookmarks",
    "/notes",
    "/study-materials",
    "/goals",
    "/roadmap",
    "/notifications",
    "/capture",
    "/settings",
    "/settings/general",
  ]);

  const PROTECTED_SHELL_PATHS = new Set([
    "/offline",
    "/dashboard",
    "/playlists",
    "/library",
    "/study-materials",
    "/notes",
    "/learning",
    "/goals",
    "/roadmap",
    "/bookmarks",
    "/capture",
    "/settings/general",
    "/study-materials/__shell",
    "/video/__shell",
    "/playlists/__shell",
    "/playlists/__shell/__shell",
  ]);

  function getHeader(headers, name) {
    if (!headers) return null;
    const lower = name.toLowerCase();
    if (typeof headers.get === "function") {
      const value = headers.get(name);
      return value == null ? null : String(value);
    }
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === lower) {
        const value = headers[key];
        return value == null ? null : String(value);
      }
    }
    return null;
  }

  /**
   * Classify a request for the Study Lamp service worker.
   * Returns: "static" | "image" | "wasm" | "rsc" | "navigation" | null
   */
  function classifyRequest(url, method, mode, headers, baseOrigin) {
    if (String(method || "").toUpperCase() !== "GET") return null;

    let parsed;
    try {
      parsed = new URL(url, baseOrigin || "https://localhost");
      if (!/^https?:$/.test(parsed.protocol)) return null;
      // Reject relative URLs when no baseOrigin was supplied.
      if (!baseOrigin && !/^https?:\/\//i.test(String(url))) return null;
    } catch {
      return null;
    }

    if (baseOrigin && parsed.origin !== baseOrigin) return null;

    const pathname = parsed.pathname;
    // Shared notes are never cached: a revoked share must not stay readable.
    if (pathname.startsWith("/share/note/")) return null;
    const hostname = parsed.hostname.toLowerCase();

    if (
      pathname.startsWith("/api/") ||
      pathname === "/api" ||
      pathname.startsWith("/__/auth") ||
      pathname.startsWith("/__/firebase") ||
      hostname.includes("firebase") ||
      hostname.includes("googleapis.com") ||
      hostname.includes("accounts.google.com") ||
      hostname.endsWith(".google.com") ||
      hostname === "google.com"
    ) {
      return null;
    }

    if (pathname.startsWith("/wasm/")) return "wasm";

    if (
      pathname.startsWith("/_next/static/") ||
      pathname.startsWith("/icons/") ||
      pathname.startsWith("/fonts/") ||
      /\.(?:woff2?|ttf|otf)$/i.test(pathname)
    ) {
      return "static";
    }

    if (pathname === "/_next/image") return "image";

    const rscHeader = getHeader(headers, "RSC");
    if (rscHeader === "1" || parsed.searchParams.has("_rsc")) {
      return "rsc";
    }

    if (mode === "navigate") return "navigation";

    return null;
  }

  function sanitizeVersion(raw) {
    const cleaned = String(raw || "dev").trim().replace(/[^a-zA-Z0-9._-]/g, "");
    return cleaned || "dev";
  }

  function cacheNamesForVersion(rawVersion) {
    const version = sanitizeVersion(rawVersion);
    return {
      version,
      staticCache: `sl-${version}-static`,
      shellCache: `sl-${version}-shell`,
      rscCache: `sl-${version}-rsc`,
      wasmCache: `sl-wasm-${version}`,
      imageCache: IMAGE_CACHE_NAME,
      pinCache: PIN_CACHE_NAME,
    };
  }

  function parseCacheVersion(cacheName) {
    const name = String(cacheName || "");
    if (name === PIN_CACHE_NAME) return { kind: "pin", version: null };
    if (name === IMAGE_CACHE_NAME) return { kind: "image", version: null };
    const wasmMatch = /^sl-wasm-(.+)$/.exec(name);
    if (wasmMatch) return { kind: "wasm", version: wasmMatch[1] };
    const verMatch = /^sl-([^-]+(?:-[^-]+)*)-(static|shell|rsc)$/.exec(name);
    if (verMatch) return { kind: verMatch[2], version: verMatch[1] };
    if (name.startsWith("sl-")) return { kind: "legacy", version: null };
    return null;
  }

  function shouldDeleteCacheOnActivate(cacheName, current) {
    if (!String(cacheName || "").startsWith("sl-")) return false;
    if (cacheName === PIN_CACHE_NAME) return false;
    if (cacheName === IMAGE_CACHE_NAME) return false;
    if (
      cacheName === current.staticCache ||
      cacheName === current.shellCache ||
      cacheName === current.rscCache ||
      cacheName === current.wasmCache
    ) {
      return false;
    }
    return true;
  }

  function shouldReloadOnControllerChange(params) {
    return Boolean(params && params.hadController && params.userRequested);
  }

  function isDynamicRoutePath(pathname) {
    const p = String(pathname || "/").split("?")[0];
    if (STATIC_SECTION_ROUTES.has(p)) return false;
    const segments = p.split("/").filter(Boolean);
    if (segments.length <= 1) return false;
    // Any nested route under study-materials, video, playlists, notes, roadmap, shared, etc. is treated as dynamic
    return true;
  }

  function staticSectionFallbackPath(pathname) {
    const p = String(pathname || "/").split("?")[0];
    if (isDynamicRoutePath(p)) return null;
    const segments = p.split("/").filter(Boolean);
    if (segments.length === 0) return "/dashboard";
    const candidate = `/${segments[0]}`;
    return STATIC_SECTION_ROUTES.has(candidate) ? candidate : null;
  }

  /**
   * Maps dynamic URLs of client-driven sections to their cached shell path (P2b).
   * Used ONLY offline when the exact URL is absent from Cache Storage.
   */
  function dynamicShellFallback(pathname) {
    const p = String(pathname || "/").split("?")[0];
    const segments = p.split("/").filter(Boolean);
    if (segments.length < 2) return null;
    const section = segments[0];
    if (section === "notes") return "/notes";
    if (section === "study-materials") return "/study-materials/__shell";
    if (section === "video") return "/video/__shell";
    if (section === "playlists" && segments[1] !== "import") {
      return segments.length >= 3 ? "/playlists/__shell/__shell" : "/playlists/__shell";
    }
    return null;
  }

  function isCacheableResponse(response) {
    if (!response) return false;
    if (response.type === "opaque" || response.type === "opaqueredirect") return false;
    if (response.status !== 200) return false;
    if (getHeader(response.headers, "set-cookie")) return false;
    return true;
  }

  function isProtectedShellKey(key, protectedPaths) {
    const raw = typeof key === "string" ? key : key && typeof key.url === "string" ? key.url : "";
    if (!raw) return false;
    try {
      const parsed = new URL(raw, "https://localhost");
      const set =
        protectedPaths instanceof Set
          ? protectedPaths
          : Array.isArray(protectedPaths)
            ? new Set(protectedPaths)
            : PROTECTED_SHELL_PATHS;
      return set.has(parsed.pathname);
    } catch {
      return false;
    }
  }

  function keysToTrim(keys, maxEntries, protectedPaths) {
    const limit = Math.max(0, Math.floor(maxEntries));
    if (!Array.isArray(keys) || keys.length <= limit) return [];
    const excess = keys.length - limit;
    const toDelete = [];
    for (let i = 0; i < keys.length && toDelete.length < excess; i++) {
      const key = keys[i];
      if (isProtectedShellKey(key, protectedPaths)) continue;
      toDelete.push(key);
    }
    return toDelete;
  }

  function extractNextStaticAssets(html, baseOrigin) {
    if (typeof html !== "string" || !html) return [];
    const normalized = html.replace(/\\\//g, "/");
    const regex = /(?:^|["'=(\s,])((?:https?:\/\/[^"'\s<>)]+)?\/_next\/static\/[^"'\s<>)]+\.(?:js|css|woff2?)(?:\?[^"'\s<>)]*)?)/gi;
    const seen = new Set();
    const out = [];
    let match;
    while ((match = regex.exec(normalized)) !== null) {
      const candidate = match[1];
      let parsed;
      try {
        parsed = new URL(candidate, baseOrigin || "https://localhost");
      } catch {
        continue;
      }
      if (baseOrigin && parsed.origin !== baseOrigin) continue;
      const pathname = parsed.pathname;
      if (!pathname.startsWith("/_next/static/")) continue;
      if (pathname.startsWith("/api/") || pathname === "/api") continue;
      const pathWithSearch = pathname + parsed.search;
      if (seen.has(pathWithSearch)) continue;
      seen.add(pathWithSearch);
      out.push(pathWithSearch);
    }
    return out;
  }

  function isRouteReady(info) {
    if (!info || info.html !== true) return false;
    const found = Number(info.chunksFound || 0);
    const cached = Number(info.chunksCached || 0);
    return found > 0 && cached >= found;
  }

  function mapRouteReadiness(defs, routeInfoMap, preparedAtMap) {
    if (!Array.isArray(defs)) return [];
    const infoMap = routeInfoMap || {};
    const prepMap = preparedAtMap || {};
    return defs.map((def) => {
      const info = infoMap[def.route];
      const html = Boolean(info && info.html);
      const chunksFound = info && typeof info.chunksFound === "number" ? info.chunksFound : 0;
      const chunksCached = info && typeof info.chunksCached === "number" ? info.chunksCached : 0;
      const ok = isRouteReady({ html, chunksFound, chunksCached });
      const preparedAt = typeof prepMap[def.route] === "number" ? prepMap[def.route] : null;
      return {
        route: def.route,
        label: def.label,
        ok,
        html,
        chunksFound,
        chunksCached,
        preparedAt,
      };
    });
  }

  function buildWarmUrls(sidebarRoutes, recentRoutes, maxTotal) {
    const limit = typeof maxTotal === "number" && maxTotal > 0 ? Math.floor(maxTotal) : 25;
    const seen = new Set();
    const out = [];
    const candidates = [...(sidebarRoutes || []), ...(recentRoutes || [])];
    for (const raw of candidates) {
      if (out.length >= limit) break;
      if (typeof raw !== "string") continue;
      const trimmed = raw.trim();
      if (!trimmed.startsWith("/") || trimmed.startsWith("//")) continue;
      if (trimmed.startsWith("/api/") || trimmed === "/api" || trimmed.startsWith("/__/auth") || trimmed.startsWith("/__/firebase")) continue;
      const clean = trimmed.split("#")[0];
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
    return out;
  }

  function rscCacheKey(url, headers) {
    const parsed = new URL(url, "https://localhost");
    const tree = getHeader(headers, "Next-Router-State-Tree") || "";
    const prefetch = getHeader(headers, "Next-Router-Prefetch") || "";
    if (!tree && !prefetch) return parsed.pathname + parsed.search;
    return `${parsed.pathname}${parsed.search}|t=${encodeURIComponent(tree.slice(0, 120))}|p=${encodeURIComponent(prefetch)}`;
  }

  return {
    PIN_CACHE_NAME,
    IMAGE_CACHE_NAME,
    PROTECTED_SHELL_PATHS,
    classifyRequest,
    sanitizeVersion,
    cacheNamesForVersion,
    parseCacheVersion,
    shouldDeleteCacheOnActivate,
    shouldReloadOnControllerChange,
    isDynamicRoutePath,
    staticSectionFallbackPath,
    dynamicShellFallback,
    isCacheableResponse,
    isProtectedShellKey,
    keysToTrim,
    extractNextStaticAssets,
    isRouteReady,
    mapRouteReadiness,
    buildWarmUrls,
    rscCacheKey,
  };
});
