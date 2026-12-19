/* global importScripts, self, caches, fetch, URL, Response, BroadcastChannel */
importScripts("/sw-routing.js");

const routing = self.SLRouting;
const swUrl = new URL(self.location.href);
const CACHE_NAMES = routing.cacheNamesForVersion(swUrl.searchParams.get("v") || "dev");

const MAX_SHELL_ENTRIES = 60;
const MAX_RSC_ENTRIES = 80;
const MAX_IMAGE_ENTRIES = 300;
const NAV_TIMEOUT_MS = 4000;
const RSC_TIMEOUT_MS = 3000;

const PRECACHE = [
  "/offline",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

function notifyChannel(message) {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel("sl-sw");
      ch.postMessage(message);
      ch.close();
    }
  } catch {
    // BroadcastChannel unavailable in some environments.
  }
}

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    const toDelete = routing.keysToTrim(keys, maxEntries);
    await Promise.all(toDelete.map((req) => cache.delete(req)));
  } catch {
    // Best-effort trimming.
  }
}

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAMES.staticCache).then((cache) => cache.addAll(PRECACHE)),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch {
          // Ignore if unsupported.
        }
      }
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => routing.shouldDeleteCacheOnActivate(key, CACHE_NAMES))
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

async function warmUrls(urls) {
  const safeUrls = routing.buildWarmUrls(urls, [], 30);
  const shellCache = await caches.open(CACHE_NAMES.shellCache);
  const rscCache = await caches.open(CACHE_NAMES.rscCache);
  const wasmCache = await caches.open(CACHE_NAMES.wasmCache);
  const results = [];

  for (const path of safeUrls) {
    try {
      if (path.startsWith("/wasm/")) {
        const res = await fetch(path, { credentials: "same-origin" });
        if (routing.isCacheableResponse(res)) {
          await wasmCache.put(path, res.clone());
          results.push({ url: path, ok: true });
        } else {
          results.push({ url: path, ok: false });
        }
        continue;
      }

      const navRes = await fetch(path, { credentials: "same-origin" });
      if (routing.isCacheableResponse(navRes)) {
        await shellCache.put(path, navRes.clone());
        results.push({ url: path, ok: true });
      } else {
        results.push({ url: path, ok: false });
      }

      // Also warm RSC response if possible (best-effort).
      try {
        const rscRes = await fetch(path, {
          credentials: "same-origin",
          headers: { RSC: "1" },
        });
        if (routing.isCacheableResponse(rscRes)) {
          const rscKey = new URL(
            routing.rscCacheKey(new URL(path, self.location.origin).href, { RSC: "1" }),
            self.location.origin,
          ).href;
          await rscCache.put(rscKey, rscRes.clone());
        }
      } catch {
        // Optional RSC warm-up failure shouldn't fail route warm-up.
      }
    } catch {
      results.push({ url: path, ok: false });
    }
  }

  await trimCache(CACHE_NAMES.shellCache, MAX_SHELL_ENTRIES);
  await trimCache(CACHE_NAMES.rscCache, MAX_RSC_ENTRIES);
  return results;
}

async function clearUserCaches() {
  const keys = await caches.keys();
  await Promise.all(
    keys
      .filter((key) => {
        if (!key.startsWith("sl-")) return false;
        if (key === CACHE_NAMES.pinCache) return false;
        // Keep static chunks/icons/wasm so reload is fast; remove shell, rsc and images.
        return key.endsWith("-shell") || key.endsWith("-rsc") || key === CACHE_NAMES.imageCache;
      })
      .map((key) => caches.delete(key)),
  );
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (data.type === "UPDATE_AVAILABLE_BROADCAST") {
    notifyChannel({ type: "UPDATE_AVAILABLE" });
    return;
  }

  if (data.type === "WARM" && Array.isArray(data.urls)) {
    event.waitUntil(
      warmUrls(data.urls).then((results) => {
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({ type: "WARM_DONE", results });
        }
      }),
    );
    return;
  }

  if (data.type === "CLEAR") {
    event.waitUntil(
      clearUserCaches().then(() => {
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({ type: "CLEAR_DONE" });
        }
      }),
    );
    return;
  }

  if (data.type === "GET_INFO") {
    event.waitUntil(
      (async () => {
        const keys = await caches.keys();
        const shellCache = await caches.open(CACHE_NAMES.shellCache);
        const shellKeys = await shellCache.keys();
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({
            type: "INFO",
            version: CACHE_NAMES.version,
            caches: keys.filter((k) => k.startsWith("sl-")),
            shellPaths: shellKeys.map((r) => new URL(r.url).pathname),
          });
        }
      })(),
    );
  }
});

self.addEventListener("sync", (event) => {
  if (event.tag === "sl-outbox") {
    event.waitUntil(
      self.clients.matchAll({ type: "window", includeUncontrolled: false }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: "FLUSH_OUTBOX" });
        }
      }),
    );
  }
});

async function handleCacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (routing.isCacheableResponse(response)) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function handleImageStaleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAMES.imageCache);
  const cached = await cache.match(request);
  const networkPromise = fetch(request)
    .then(async (response) => {
      if (routing.isCacheableResponse(response)) {
        await cache.put(request, response.clone());
        await trimCache(CACHE_NAMES.imageCache, MAX_IMAGE_ENTRIES);
      }
      return response;
    })
    .catch(() => null);

  if (cached) return cached;
  const fresh = await networkPromise;
  if (fresh) return fresh;
  return new Response("", { status: 504 });
}

async function handleRsc(request) {
  const cache = await caches.open(CACHE_NAMES.rscCache);
  const keyStr = routing.rscCacheKey(request.url, request.headers);
  const cacheKey = new URL(keyStr, self.location.origin).href;

  try {
    const response = await fetchWithTimeout(request, RSC_TIMEOUT_MS);
    if (routing.isCacheableResponse(response)) {
      await cache.put(cacheKey, response.clone());
      await trimCache(CACHE_NAMES.rscCache, MAX_RSC_ENTRIES);
    }
    return response;
  } catch {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    return Response.error();
  }
}

async function handleNavigation(event) {
  const request = event.request;
  const url = new URL(request.url);
  const shellCache = await caches.open(CACHE_NAMES.shellCache);

  try {
    const preloaded = event.preloadResponse ? await event.preloadResponse : null;
    const response = preloaded || (await fetchWithTimeout(request, NAV_TIMEOUT_MS));
    if (routing.isCacheableResponse(response)) {
      await shellCache.put(request, response.clone());
      // Also store by pathname for static routes (so ?source=pwa etc. match).
      if (!routing.isDynamicRoutePath(url.pathname) && url.search) {
        await shellCache.put(url.pathname, response.clone());
      }
      await trimCache(CACHE_NAMES.shellCache, MAX_SHELL_ENTRIES);
    }
    return response;
  } catch {
    const exact = await shellCache.match(request, { ignoreSearch: false });
    if (exact) return exact;

    const fallbackPath = routing.staticSectionFallbackPath(url.pathname);
    if (fallbackPath) {
      const sectionMatch = await shellCache.match(fallbackPath, { ignoreSearch: true });
      if (sectionMatch) return sectionMatch;
    }

    const offlineMatch = await caches.match("/offline");
    if (offlineMatch) return offlineMatch;
    return new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const kind = routing.classifyRequest(
    request.url,
    request.method,
    request.mode,
    request.headers,
    self.location.origin,
  );
  if (!kind) return;

  if (kind === "static") {
    event.respondWith(handleCacheFirst(request, CACHE_NAMES.staticCache));
    return;
  }
  if (kind === "wasm") {
    event.respondWith(handleCacheFirst(request, CACHE_NAMES.wasmCache));
    return;
  }
  if (kind === "image") {
    event.respondWith(handleImageStaleWhileRevalidate(request));
    return;
  }
  if (kind === "rsc") {
    event.respondWith(handleRsc(request));
    return;
  }
  if (kind === "navigation") {
    event.respondWith(handleNavigation(event));
  }
});
