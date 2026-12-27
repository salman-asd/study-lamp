"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Download, FileText, Minus, Plus, Printer, Type } from "lucide-react";
import { MAX_DOCX_PREVIEW_BYTES, readResponseWithLimit } from "@/lib/documentViewerUtils";
import { driveResponseErrorMessage } from "@/lib/driveErrors";
import { createThrottle } from "@/lib/throttle";
import { ZOOM_STEP, MAX_ZOOM, MIN_ZOOM, clampZoom, fitScale } from "@/lib/fitScale";

const PROGRESS_INTERVAL_MS = 1000;
const MODE_KEY = "sl.docxView";
/** Narrower than this, text is reflowed by default: a whole printed page would be too small to read. */
const REFLOW_BELOW_PX = 700;

/** "reading" reflows the text to the screen; "page" shows the printed layout scaled to fit. */
type ViewMode = "reading" | "page";

function savedMode(): ViewMode | null {
  try {
    const value = window.localStorage.getItem(MODE_KEY);
    return value === "reading" || value === "page" ? value : null;
  } catch {
    return null;
  }
}

const BASE_CSS = `
  html, body { margin: 0; background: #f1f3f5; color: #1c2024; }
  body { overflow: auto; }
  .docx-wrapper { background: #f1f3f5 !important; padding: 8px 8px 0 !important; width: max-content; min-width: 100%; box-sizing: border-box; }
  .docx-wrapper > section.docx { margin: 0 0 8px !important; box-shadow: 0 1px 6px rgba(0,0,0,.16) !important; }
  @media print { .docx-wrapper { padding: 0 !important; background: white !important; } section.docx { box-shadow: none !important; } }
`;
// Reading view drops the printed page: no page margins, no fixed widths.
const READING_CSS = `
  html, body { background: #fff; }
  .docx-wrapper { background: #fff !important; padding: 0 !important; width: 100%; display: block !important; }
  .docx-wrapper > section.docx { width: 100% !important; min-width: 0 !important; min-height: 0 !important; margin: 0 !important;
    padding: 12px 16px !important; box-shadow: none !important; overflow-wrap: anywhere; }
  section.docx article { max-width: 100%; overflow-x: auto; }
  section.docx img, section.docx svg { max-width: 100% !important; height: auto !important; }
  section.docx header, section.docx footer { display: none !important; }
  section.docx p { margin-right: 0 !important; }
`;

/** Scales the rendered document and keeps the reading position. Returns the scroll ratio. */
function zoomFrame(frameDocument: Document, mode: ViewMode, zoomPct: number): number {
  const scroller = frameDocument.scrollingElement ?? frameDocument.documentElement;
  const ratio = readScrollRatio(scroller);
  const body = frameDocument.body;
  body.style.setProperty("zoom", "1");
  let fit = 1;
  if (mode === "page") {
    const widest = Math.max(0, ...Array.from(frameDocument.querySelectorAll<HTMLElement>("section.docx"), (page) => page.offsetWidth));
    fit = fitScale(frameDocument.documentElement.clientWidth - 16, widest);
  }
  body.style.setProperty("zoom", String((fit * zoomPct) / 100));
  scroller.scrollTop = ratio * Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  return ratio;
}

/** 0..1 position of the scroll container (0 when the document fits without scrolling). */
function readScrollRatio(scroller: Element): number {
  const range = scroller.scrollHeight - scroller.clientHeight;
  return range > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / range)) : 0;
}

export function DocxReader({
  title,
  sourceUrl,
  onDownload,
  onPlainText,
  initialScrollRatio,
  initialZoom,
  onProgress,
  onBytes,
}: {
  title: string;
  sourceUrl: string | null;
  onDownload: () => void;
  onPlainText: () => Promise<string>;
  /** Saved vertical position (0..1), restored once the document has rendered. */
  initialScrollRatio?: number;
  /** Saved zoom as a factor (1 = 100 %). */
  initialZoom?: number;
  /** Throttled to at most one call per second. `zoom` is a factor (1 = 100 %). */
  onProgress?: (progress: { scrollRatio: number; zoom: number }) => void;
  onBytes?: (bytes: ArrayBuffer) => void;
}) {
  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const documentBytes = React.useRef<ArrayBuffer | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [zoom, setZoom] = React.useState(() => clampZoom(typeof initialZoom === "number" ? initialZoom * 100 : 100));
  const [mode, setMode] = React.useState<ViewMode | null>(null);
  const [plainText, setPlainText] = React.useState<string | null>(null);
  const [loadingText, setLoadingText] = React.useState(false);
  const layoutSettings = React.useRef({ mode, zoom });
  React.useEffect(() => { layoutSettings.current = { mode, zoom }; }, [mode, zoom]);

  // Position to restore after the next render. Seeded from the saved value ONCE; later prop changes are ignored.
  const restoreRatio = React.useRef<number | null>(
    typeof initialScrollRatio === "number" && Number.isFinite(initialScrollRatio) ? Math.min(1, Math.max(0, initialScrollRatio)) : null,
  );
  // False until the saved position was restored, so the initial "top" never overwrites it.
  const reportingReady = React.useRef(false);
  const detachScrollListener = React.useRef<(() => void) | null>(null);
  const onProgressRef = React.useRef(onProgress);
  onProgressRef.current = onProgress;
  const onBytesRef = React.useRef(onBytes);
  React.useEffect(() => { onBytesRef.current = onBytes; });
  const progressThrottle = React.useMemo(() => createThrottle<{ scrollRatio: number; zoom: number }>(
    (value) => onProgressRef.current?.(value),
    PROGRESS_INTERVAL_MS,
  ), []);
  React.useEffect(() => () => {
    // The page flushes its own pending save on unmount, so hand over the last position first.
    progressThrottle.flush();
    detachScrollListener.current?.();
  }, [progressThrottle]);

  const renderDocument = React.useCallback(async (bytes: ArrayBuffer, view: ViewMode, zoomPct: number) => {
    const frameDocument = iframeRef.current?.contentDocument;
    if (!frameDocument) return;
    frameDocument.open();
    frameDocument.write("<!doctype html><html><head><meta charset=\"utf-8\"></head><body><main id=\"docx-reader-root\"></main></body></html>");
    frameDocument.close();

    const { renderAsync } = await import("docx-preview");
    await renderAsync(bytes, frameDocument.getElementById("docx-reader-root")!, frameDocument.head, {
      className: "docx",
      inWrapper: true,
      ignoreWidth: view === "reading",
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: view === "page",
      ignoreLastRenderedPageBreak: false,
      useBase64URL: true,
      renderAltChunks: false,
      renderChanges: false,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
    });

    // Added after rendering so it wins over the styles docx-preview adds.
    const stylesheet = frameDocument.createElement("style");
    stylesheet.textContent = view === "reading" ? BASE_CSS + READING_CSS : BASE_CSS;
    frameDocument.body.appendChild(stylesheet);
    zoomFrame(frameDocument, view, zoomPct);

    // The iframe document was replaced, so (re)attach the scroll listener and restore the position.
    const scroller = frameDocument.scrollingElement ?? frameDocument.documentElement;
    detachScrollListener.current?.();
    let touchedByUser = false;
    const markUser = () => { touchedByUser = true; };
    const handleScroll = () => {
      if (!reportingReady.current) return;
      progressThrottle.call({ scrollRatio: readScrollRatio(scroller), zoom: layoutSettings.current.zoom / 100 });
    };
    frameDocument.addEventListener("scroll", handleScroll, { passive: true });
    frameDocument.addEventListener("wheel", markUser, { passive: true });
    frameDocument.addEventListener("touchstart", markUser, { passive: true });
    frameDocument.addEventListener("keydown", markUser);
    detachScrollListener.current = () => {
      frameDocument.removeEventListener("scroll", handleScroll);
      frameDocument.removeEventListener("wheel", markUser);
      frameDocument.removeEventListener("touchstart", markUser);
      frameDocument.removeEventListener("keydown", markUser);
    };

    const ratio = restoreRatio.current;
    restoreRatio.current = null;
    const apply = () => {
      if (ratio === null) return;
      scroller.scrollTop = ratio * Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    };
    apply();
    reportingReady.current = true;
    if (ratio !== null) {
      // Images and fonts can still change the height right after renderAsync; correct once if the reader hasn't moved yet.
      requestAnimationFrame(() => { if (!touchedByUser) apply(); });
      setTimeout(() => { if (!touchedByUser) apply(); }, 300);
    }
  }, [progressThrottle]);

  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();
    documentBytes.current = null;
    reportingReady.current = false;
    setPlainText(null);
    setError(null);
    setLoading(true);
    if (!sourceUrl) return () => { active = false; };

    void (async () => {
      try {
        const response = await fetch(sourceUrl, { credentials: "same-origin", signal: controller.signal });
        if (!response.ok) throw new Error(await driveResponseErrorMessage(response, response.status === 404 ? "This file is no longer available in Google Drive." : `Couldn't download this Word document (${response.status}).`));
        const bytes = await readResponseWithLimit(response, MAX_DOCX_PREVIEW_BYTES, "This Word document");
        if (!active) return;
        documentBytes.current = bytes;
        onBytesRef.current?.(bytes);
        const view = layoutSettings.current.mode ?? savedMode() ?? ((iframeRef.current?.clientWidth ?? 0) < REFLOW_BELOW_PX ? "reading" : "page");
        setMode(view);
        await renderDocument(bytes, view, layoutSettings.current.zoom);
        if (active) setLoading(false);
      } catch (caught) {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : "Couldn't render this Word document.");
        setLoading(false);
      }
    })();

    // Stop the download when the person leaves or the link changes (it was running to completion in the background).
    return () => { active = false; controller.abort(); };
  }, [sourceUrl, renderDocument]);

  // Rotating the phone or resizing the window refits the printed page.
  React.useEffect(() => {
    const frame = iframeRef.current;
    if (!frame || loading || mode !== "page" || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (frame.contentDocument?.body) zoomFrame(frame.contentDocument, "page", layoutSettings.current.zoom);
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [mode, loading]);

  function changeZoom(next: number) {
    const value = clampZoom(next);
    setZoom(value);
    const frameDocument = iframeRef.current?.contentDocument;
    if (!mode || !frameDocument?.body || loading) return;
    progressThrottle.call({ scrollRatio: zoomFrame(frameDocument, mode, value), zoom: value / 100 });
  }

  async function changeMode(next: ViewMode) {
    if (next === mode || !documentBytes.current || loading) return;
    try { window.localStorage.setItem(MODE_KEY, next); } catch {}
    setMode(next);
    setZoom(100);
    setPlainText(null);
    // Re-rendering resets the scroll position, so remember where the reader was and put them back.
    const scroller = iframeRef.current?.contentDocument?.scrollingElement;
    if (scroller) restoreRatio.current = readScrollRatio(scroller);
    reportingReady.current = false;
    setLoading(true);
    try {
      await renderDocument(documentBytes.current, next, 100);
      setLoading(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't update the Word preview.");
      setLoading(false);
    }
  }

  async function showPlainText() {
    setLoadingText(true);
    try {
      setPlainText(await onPlainText());
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't load the plain text view.");
    } finally {
      setLoadingText(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-md border border-border bg-card" aria-label={`${title} Word document viewer`}>
      <div className="flex items-center gap-1 border-b border-border bg-muted/40 p-1 max-lg:order-last max-lg:border-b-0 max-lg:border-t">
        <div className="flex items-center gap-0.5 rounded-md bg-secondary p-0.5" role="group" aria-label="Page layout">
          {([["reading", "Reading"], ["page", "Page"]] as const).map(([value, label]) => (
            <Button key={value} type="button" variant="ghost" size="xs" className={mode === value ? "bg-card shadow-sm hover:bg-card" : ""} aria-pressed={mode === value} onClick={() => void changeMode(value)}>{label}</Button>
          ))}
        </div>
        <div className="ml-auto flex items-center">
          <Button type="button" variant="ghost" size="icon" aria-label="Zoom out" disabled={zoom <= MIN_ZOOM} onClick={() => changeZoom(zoom - ZOOM_STEP)}><Minus className="h-4 w-4" /></Button>
          <Button type="button" variant="ghost" size="xs" className="min-w-12 tabular-nums" title="Reset to 100%" onClick={() => changeZoom(100)}>{zoom}%</Button>
          <Button type="button" variant="ghost" size="icon" aria-label="Zoom in" disabled={zoom >= MAX_ZOOM} onClick={() => changeZoom(zoom + ZOOM_STEP)}><Plus className="h-4 w-4" /></Button>
        </div>
        <Button type="button" variant="ghost" size="sm" className="gap-1.5 max-sm:hidden" onClick={() => void showPlainText()} loading={loadingText} loadingText="Loading…"><Type className="h-4 w-4" />Plain text</Button>
        <Button type="button" variant="ghost" size="icon" className="max-sm:hidden" title="Print" aria-label="Print document" onClick={() => iframeRef.current?.contentWindow?.print()}><Printer className="h-4 w-4" /></Button>
      </div>

      {plainText !== null ? (
        <div data-reader-body className="h-[68vh] overflow-auto bg-background p-4">
          <pre className="whitespace-pre-wrap break-words font-mono text-sm leading-6">{plainText}</pre>
        </div>
      ) : error ? (
        <div data-reader-body className="flex h-[68vh] flex-col items-center justify-center gap-3 p-6 text-center">
          <FileText className="h-8 w-8 text-muted-foreground" />
          <p className="max-w-lg text-sm text-muted-foreground">{error}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void showPlainText()} loading={loadingText} loadingText="Loading…"><Type className="mr-1.5 h-4 w-4" />Plain text</Button>
            <Button type="button" size="sm" onClick={onDownload}><Download className="mr-1.5 h-4 w-4" />Download</Button>
          </div>
        </div>
      ) : (
        <div data-reader-body className="relative h-[68vh] min-h-[28rem]">
          {loading && <div className="absolute inset-0 z-10 space-y-3 bg-background p-4"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-full w-full" /></div>}
          <iframe
            ref={iframeRef}
            title={`${title} Word document`}
            sandbox="allow-same-origin"
            className="h-full w-full border-0"
            referrerPolicy="no-referrer"
          />
        </div>
      )}
    </section>
  );
}
