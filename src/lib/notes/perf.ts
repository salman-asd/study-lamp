/**
 * Lightweight performance marks for note loading (v16 N4).
 * Read them in DevTools or with `performance.getEntriesByType("mark")`.
 */
export const NOTE_PERF_MARKS = {
  listReceived: "study-lamp:notes:list-received",
  keyReady: "study-lamp:notes:key-ready",
  titlesShown: "study-lamp:notes:titles-shown",
  bodyShown: "study-lamp:notes:body-shown",
} as const;

export type NotePerfMark = (typeof NOTE_PERF_MARKS)[keyof typeof NOTE_PERF_MARKS];

export function markNotePerf(name: NotePerfMark, detail?: Record<string, unknown>): void {
  if (typeof performance === "undefined" || typeof performance.mark !== "function") return;
  try {
    performance.mark(name, detail ? { detail } : undefined);
  } catch {
    try {
      performance.mark(name);
    } catch {
      // Performance marks are best-effort diagnostics only.
    }
  }
}
