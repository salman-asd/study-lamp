export type DynamicSection = "notes" | "study-materials" | "video" | "playlists" | "playlist-video";

export interface ParsedDynamicRoute {
  section: DynamicSection;
  id: string;
  secondaryId?: string;
}

/**
 * Parses a dynamic route id from either path segments (`/notes/<id>`, `/study-materials/<id>`,
 * `/video/<id>`, `/playlists/<id>`, `/playlists/<playlistId>/<videoId>`) or query style
 * (`/notes?p=<id>`). Ignores `__shell` placeholder segments.
 */
export function parseDynamicRouteFromUrl(pathname: string, search = ""): ParsedDynamicRoute | null {
  const cleanPath = String(pathname || "/").split("?")[0];
  const segments = cleanPath.split("/").filter(Boolean);
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const queryPageId = params.get("p")?.trim() || "";

  if (segments[0] === "notes") {
    const id = segments[1] && segments[1] !== "__shell" ? decodeURIComponent(segments[1]) : queryPageId;
    return id ? { section: "notes", id } : null;
  }

  if (segments[0] === "study-materials" && segments[1] && segments[1] !== "__shell") {
    return { section: "study-materials", id: decodeURIComponent(segments[1]) };
  }

  if (segments[0] === "video" && segments[1] && segments[1] !== "__shell") {
    return { section: "video", id: decodeURIComponent(segments[1]) };
  }

  if (segments[0] === "playlists" && segments[1] && segments[1] !== "import" && segments[1] !== "__shell") {
    const playlistId = decodeURIComponent(segments[1]);
    if (segments[2] && segments[2] !== "__shell") {
      return { section: "playlist-video", id: playlistId, secondaryId: decodeURIComponent(segments[2]) };
    }
    return { section: "playlists", id: playlistId };
  }

  return null;
}

export function resolveRouteParam(
  paramValue: string | string[] | undefined,
  parsedValue: string | undefined,
): string {
  const raw = Array.isArray(paramValue) ? paramValue[0] : paramValue;
  if (raw && raw !== "__shell") return raw;
  return parsedValue ?? "";
}
