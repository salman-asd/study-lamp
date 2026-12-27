import { parseSpreadsheet, type SpreadsheetSheet } from "@/lib/documentViewerUtils";

type WorkerReply = { ok: true; sheets: SpreadsheetSheet[] } | { ok: false; message: string };

/**
 * Parses off the main thread so a large workbook does not freeze the page.
 * Falls back to the main thread if the worker cannot start (for example its file is not cached offline).
 */
export function parseSpreadsheetInWorker(bytes: ArrayBuffer, signal?: AbortSignal): Promise<SpreadsheetSheet[]> {
  if (typeof Worker === "undefined") return Promise.resolve().then(() => parseSpreadsheet(bytes));
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./spreadsheet.worker.ts", import.meta.url), { type: "module" });
    } catch {
      resolve(Promise.resolve().then(() => parseSpreadsheet(bytes)));
      return;
    }
    const stop = () => {
      worker.terminate();
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => { stop(); reject(new DOMException("Aborted", "AbortError")); };
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener("abort", onAbort);
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      stop();
      if (event.data.ok) resolve(event.data.sheets);
      else reject(new Error(event.data.message));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      stop();
      resolve(Promise.resolve().then(() => parseSpreadsheet(bytes)));
    };
    worker.postMessage(bytes); // copied, not transferred, so the fallback still has the bytes
  });
}
