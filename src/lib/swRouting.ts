export function shouldHandleSwRequest(url: string, method: string, mode: string): "static" | "navigation" | null {
  if (method !== "GET") return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.pathname.startsWith("/api/") ||
      parsed.pathname.startsWith("/__/auth") ||
      parsed.hostname.includes("firebase") ||
      parsed.hostname.includes("googleapis.com")) return null;
  if (parsed.pathname.startsWith("/_next/static/") || parsed.pathname.startsWith("/icons/")) return "static";
  if (mode === "navigate") return "navigation";
  return null;
}
