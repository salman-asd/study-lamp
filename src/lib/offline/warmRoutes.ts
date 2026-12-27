/**
 * Route warm-up helper (OD3 / O2).
 * Prefetches main sidebar routes + last 10 opened routes + PDFium WASM + editor/reader chunks
 * once per 24 h when online, idle, and not on Data Saver / metered connection.
 */

export const SIDEBAR_WARM_ROUTES = [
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
  "/settings",
];

export const DYNAMIC_SHELL_WARM_ROUTES = [
  "/study-materials/__shell",
  "/video/__shell",
  "/playlists/__shell",
  "/playlists/__shell/__shell",
];

const RECENT_ROUTES_KEY = "sl.recentRoutes";
const LAST_WARM_KEY = "sl.lastWarmAt";
const WARM_CHECKLIST_KEY = "sl.warmChecklist";
const MAX_RECENT_ROUTES = 10;
const WARM_INTERVAL_MS = 24 * 60 * 60 * 1_000;

export interface WarmChecklistItem {
  route: string;
  label: string;
  ok: boolean;
  html: boolean;
  chunksFound: number;
  chunksCached: number;
  preparedAt: number | null;
}

export interface SwRouteReadiness {
  html: boolean;
  chunksFound: number;
  chunksCached: number;
}

export interface SwInfoResponse {
  version: string;
  caches: string[];
  shellPaths: string[];
  routes: Record<string, SwRouteReadiness>;
}

export const WARM_CHECKLIST_DEFS: Array<{ route: string; label: string }> = [
  { route: "/dashboard", label: "Dashboard" },
  { route: "/playlists", label: "Playlists" },
  { route: "/library", label: "Library" },
  { route: "/bookmarks", label: "Bookmarks" },
  { route: "/notes", label: "Notes" },
  { route: "/study-materials", label: "Study Materials" },
  { route: "/goals", label: "Goals" },
  { route: "/roadmap", label: "Roadmap" },
];

export function recordRecentRoute(pathname: string): void {
  if (typeof window === "undefined") return;
  if (!pathname.startsWith("/") || pathname.startsWith("/api/") || pathname.startsWith("/login")) return;
  try {
    const raw = window.localStorage.getItem(RECENT_ROUTES_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    const existing = Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
    const next = [pathname, ...existing.filter((x) => x !== pathname)].slice(0, MAX_RECENT_ROUTES);
    window.localStorage.setItem(RECENT_ROUTES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors.
  }
}

export function getRecentRoutes(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_ROUTES_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").slice(0, MAX_RECENT_ROUTES) : [];
  } catch {
    return [];
  }
}

export function buildWarmList(sidebar: string[], recent: string[], maxTotal = 25): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...sidebar, ...recent]) {
    if (out.length >= maxTotal) break;
    if (typeof raw !== "string") continue;
    const clean = raw.trim().split("#")[0];
    if (!clean.startsWith("/") || clean.startsWith("//")) continue;
    if (clean.startsWith("/api/") || clean === "/api" || clean.startsWith("/__/auth")) continue;
    if (seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function shouldAutoWarm(params: {
  online: boolean;
  lastWarmAt: number | null;
  now: number;
  saveData: boolean;
  metered: boolean;
}): boolean {
  if (!params.online || params.saveData || params.metered) return false;
  if (params.lastWarmAt !== null && params.now - params.lastWarmAt < WARM_INTERVAL_MS) return false;
  return true;
}

export function getLastWarmAt(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_WARM_KEY);
    const num = raw ? Number(raw) : NaN;
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export function getInitialWarmChecklist(): WarmChecklistItem[] {
  return WARM_CHECKLIST_DEFS.map((d) => ({
    ...d,
    ok: false,
    html: false,
    chunksFound: 0,
    chunksCached: 0,
    preparedAt: null,
  }));
}

export function isRouteReady(info: SwRouteReadiness | undefined): boolean {
  if (!info || info.html !== true) return false;
  return info.chunksFound > 0 && info.chunksCached >= info.chunksFound;
}

export function mapWarmChecklistItems(
  routeInfoMap: Record<string, SwRouteReadiness> | null | undefined,
  preparedAtMap?: Record<string, number> | null,
): WarmChecklistItem[] {
  return WARM_CHECKLIST_DEFS.map((def) => {
    const info = routeInfoMap?.[def.route];
    const html = Boolean(info?.html);
    const chunksFound = typeof info?.chunksFound === "number" ? info.chunksFound : 0;
    const chunksCached = typeof info?.chunksCached === "number" ? info.chunksCached : 0;
    const ok = isRouteReady({ html, chunksFound, chunksCached });
    const rawPrep = preparedAtMap?.[def.route];
    const preparedAt = typeof rawPrep === "number" ? rawPrep : null;
    return {
      ...def,
      ok,
      html,
      chunksFound,
      chunksCached,
      preparedAt,
    };
  });
}

function readPreparedAtMap(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(WARM_CHECKLIST_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, { preparedAt?: number }>) : {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v?.preparedAt === "number") out[k] = v.preparedAt;
    }
    return out;
  } catch {
    return {};
  }
}

export async function getSwInfo(
  routes: string[] = WARM_CHECKLIST_DEFS.map((d) => d.route),
): Promise<SwInfoResponse | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  const controller = navigator.serviceWorker.controller;
  let target: ServiceWorker | null = controller;
  if (!target) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      target = reg?.active ?? null;
    } catch {
      target = null;
    }
  }
  if (!target) return null;

  return await new Promise<SwInfoResponse | null>((resolve) => {
    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => resolve(null), 4_000);
    channel.port1.onmessage = (
      event: MessageEvent<{
        type?: string;
        version?: string;
        caches?: string[];
        shellPaths?: string[];
        routes?: Record<string, SwRouteReadiness>;
      }>,
    ) => {
      window.clearTimeout(timeout);
      if (event.data?.type === "INFO") {
        resolve({
          version: String(event.data.version ?? ""),
          caches: Array.isArray(event.data.caches) ? event.data.caches : [],
          shellPaths: Array.isArray(event.data.shellPaths) ? event.data.shellPaths : [],
          routes: event.data.routes ?? {},
        });
      } else {
        resolve(null);
      }
    };
    try {
      target.postMessage({ type: "GET_INFO", routes }, [channel.port2]);
    } catch {
      window.clearTimeout(timeout);
      resolve(null);
    }
  });
}

export async function getWarmChecklist(): Promise<WarmChecklistItem[]> {
  if (typeof window === "undefined") {
    return getInitialWarmChecklist();
  }
  const [info, preparedAtMap] = await Promise.all([
    getSwInfo(WARM_CHECKLIST_DEFS.map((d) => d.route)),
    Promise.resolve(readPreparedAtMap()),
  ]);
  if (!info) {
    return mapWarmChecklistItems(null, preparedAtMap);
  }
  return mapWarmChecklistItems(info.routes, preparedAtMap);
}

export function clearWarmMetadata(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(RECENT_ROUTES_KEY);
    window.localStorage.removeItem(LAST_WARM_KEY);
    window.localStorage.removeItem(WARM_CHECKLIST_KEY);
  } catch {
    // Ignore.
  }
}

function getConnectionHints(): { saveData: boolean; metered: boolean } {
  if (typeof navigator === "undefined") return { saveData: false, metered: false };
  const conn = (navigator as Navigator & {
    connection?: { saveData?: boolean; type?: string; effectiveType?: string };
  }).connection;
  return {
    saveData: Boolean(conn?.saveData),
    metered: conn?.type === "cellular" || conn?.effectiveType === "2g" || conn?.effectiveType === "slow-2g",
  };
}

export function getPdfiumWasmUrl(): string | null {
  const version = process.env.NEXT_PUBLIC_PDFIUM_WASM_VERSION || "";
  if (!version) return "/wasm/pdfium.wasm";
  return `/wasm/pdfium.wasm?v=${encodeURIComponent(version)}`;
}

async function warmCodeChunks(): Promise<void> {
  // Best-effort dynamic imports so PDF/Docx/Xlsx readers and Tiptap editor chunks are cached by SW.
  await Promise.allSettled([
    import("@/components/documents/PdfReader"),
    import("@/components/documents/DocxReader"),
    import("@/components/documents/XlsxReader"),
    import("@/components/notes/PageEditor"),
  ]);
}

export async function runWarmUp(options?: { force?: boolean }): Promise<WarmChecklistItem[]> {
  if (typeof window === "undefined") return getWarmChecklist();
  const hints = getConnectionHints();
  const now = Date.now();
  if (
    !options?.force &&
    !shouldAutoWarm({
      online: navigator.onLine,
      lastWarmAt: getLastWarmAt(),
      now,
      saveData: hints.saveData,
      metered: hints.metered,
    })
  ) {
    return getWarmChecklist();
  }

  const urls = buildWarmList([...SIDEBAR_WARM_ROUTES, ...DYNAMIC_SHELL_WARM_ROUTES], getRecentRoutes(), 30);
  const wasmUrl = getPdfiumWasmUrl();
  if (wasmUrl) urls.push(wasmUrl);

  const results = new Map<string, { ok: boolean; html: boolean; chunksFound: number; chunksCached: number }>();

  if ("serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const target = reg?.active;
      if (target) {
        const swResults = await new Promise<
          Array<{ url: string; ok: boolean; html?: boolean; chunks?: { found: number; cached: number } }>
        >((resolve) => {
          const channel = new MessageChannel();
          const timeout = window.setTimeout(() => resolve([]), 25_000);
          channel.port1.onmessage = (
            event: MessageEvent<{
              type?: string;
              results?: Array<{ url: string; ok: boolean; html?: boolean; chunks?: { found: number; cached: number } }>;
            }>,
          ) => {
            window.clearTimeout(timeout);
            if (event.data?.type === "WARM_DONE" && Array.isArray(event.data.results)) {
              resolve(event.data.results);
            } else {
              resolve([]);
            }
          };
          target.postMessage({ type: "WARM", urls }, [channel.port2]);
        });
        for (const item of swResults) {
          results.set(item.url, {
            ok: Boolean(item.ok),
            html: Boolean(item.html),
            chunksFound: item.chunks?.found ?? 0,
            chunksCached: item.chunks?.cached ?? 0,
          });
        }
      }
    } catch {
      // Service worker not active (e.g., dev mode).
    }
  }

  await warmCodeChunks();

  const preparedAt = Date.now();
  try {
    window.localStorage.setItem(LAST_WARM_KEY, String(preparedAt));
    const raw = window.localStorage.getItem(WARM_CHECKLIST_KEY);
    const stored = raw ? (JSON.parse(raw) as Record<string, { ok: boolean; preparedAt: number }>) : {};
    for (const def of WARM_CHECKLIST_DEFS) {
      const hit = results.get(def.route);
      if (hit) {
        stored[def.route] = { ok: hit.ok, preparedAt };
      }
    }
    window.localStorage.setItem(WARM_CHECKLIST_KEY, JSON.stringify(stored));
  } catch {
    // Ignore storage errors.
  }

  return await getWarmChecklist();
}

export function scheduleAutoWarmUp(): () => void {
  if (typeof window === "undefined") return () => {};
  const hints = getConnectionHints();
  if (
    !shouldAutoWarm({
      online: navigator.onLine,
      lastWarmAt: getLastWarmAt(),
      now: Date.now(),
      saveData: hints.saveData,
      metered: hints.metered,
    })
  ) {
    return () => {};
  }

  const idleWindow = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  if (idleWindow.requestIdleCallback) {
    const id = idleWindow.requestIdleCallback(() => {
      void runWarmUp({ force: false });
    }, { timeout: 10_000 });
    return () => idleWindow.cancelIdleCallback?.(id);
  }
  const timer = window.setTimeout(() => {
    void runWarmUp({ force: false });
  }, 5_000);
  return () => window.clearTimeout(timer);
}

export type ModuleReadinessStatus = "ready" | "partly" | "not_ready";

export interface ModuleReadinessRow {
  route: string;
  label: string;
  status: ModuleReadinessStatus;
  statusLabel: "Ready" | "Partly" | "Not ready";
  detail: string;
}

export function buildModuleReadinessRows(params: {
  swActive: boolean;
  checklist: WarmChecklistItem[];
  cachedNoteCount: number;
  totalNoteCount: number | null;
  pinnedCount: number;
}): ModuleReadinessRow[] {
  return params.checklist.map((item) => {
    if (!params.swActive) {
      return {
        route: item.route,
        label: item.label,
        status: "not_ready",
        statusLabel: "Not ready",
        detail: "Offline service worker is not active yet",
      };
    }

    if (item.route === "/notes") {
      const countsLabel =
        params.totalNoteCount !== null
          ? `${params.cachedNoteCount} of ${params.totalNoteCount} on device`
          : `${params.cachedNoteCount} on device`;
      const label = `${item.label} (${countsLabel})`;
      if (!item.html) {
        return {
          route: item.route,
          label,
          status: "not_ready",
          statusLabel: "Not ready",
          detail: "Notes shell not cached yet",
        };
      }
      if (!item.ok) {
        return {
          route: item.route,
          label,
          status: "partly",
          statusLabel: "Partly",
          detail: `${item.chunksCached}/${item.chunksFound} scripts cached · ${countsLabel}`,
        };
      }
      if (params.totalNoteCount !== null && params.totalNoteCount > 0 && params.cachedNoteCount < params.totalNoteCount) {
        return {
          route: item.route,
          label,
          status: "partly",
          statusLabel: "Partly",
          detail: `${countsLabel} — tap "Make all notes available" for the rest`,
        };
      }
      return {
        route: item.route,
        label,
        status: "ready",
        statusLabel: "Ready",
        detail: `${countsLabel} · ${item.chunksCached}/${item.chunksFound} scripts`,
      };
    }

    if (item.route === "/study-materials") {
      const pinText = `${params.pinnedCount} pinned`;
      const label = `${item.label} (${pinText})`;
      if (!item.html) {
        return {
          route: item.route,
          label,
          status: "not_ready",
          statusLabel: "Not ready",
          detail: "Study Materials page not cached yet",
        };
      }
      if (!item.ok) {
        return {
          route: item.route,
          label,
          status: "partly",
          statusLabel: "Partly",
          detail: `${item.chunksCached}/${item.chunksFound} scripts cached · ${pinText}`,
        };
      }
      return {
        route: item.route,
        label,
        status: params.pinnedCount > 0 ? "ready" : "partly",
        statusLabel: params.pinnedCount > 0 ? "Ready" : "Partly",
        detail:
          params.pinnedCount > 0
            ? `${pinText} · ${item.chunksCached}/${item.chunksFound} scripts`
            : "Page cached · pin files inside a reader to read offline",
      };
    }

    if (!item.html) {
      return {
        route: item.route,
        label: item.label,
        status: "not_ready",
        statusLabel: "Not ready",
        detail: "Page not cached yet",
      };
    }
    if (!item.ok) {
      return {
        route: item.route,
        label: item.label,
        status: "partly",
        statusLabel: "Partly",
        detail: `${item.chunksCached}/${item.chunksFound} scripts cached`,
      };
    }
    return {
      route: item.route,
      label: item.label,
      status: "ready",
      statusLabel: "Ready",
      detail: `${item.chunksCached}/${item.chunksFound} scripts cached`,
    };
  });
}
