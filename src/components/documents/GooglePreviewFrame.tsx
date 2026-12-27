"use client";

import * as React from "react";
import { BookOpenText, Download, ExternalLink, Minus, Plus, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP, clampZoom, frameGeometry } from "@/lib/fitScale";

const SLOW_HINT_MS = 6000;
/** Width of the page Google's Docs preview is laid out for. Sheets and Drive previews adapt to their frame. */
const DOC_PAGE_WIDTH = 820;

/** Google's own preview in an iframe. Needs this browser to be signed in to the right Google account. */
export function GooglePreviewFrame({
  url, title, openUrl, onUseReader, heightClass = "h-[68dvh] min-h-[16rem]",
}: {
  url: string;
  title: string;
  openUrl: string;
  /** Omitted when Study Lamp has no reader for this type (PowerPoint). */
  onUseReader?: () => void;
  heightClass?: string;
}) {
  const [reload, setReload] = React.useState(0);
  const frameKey = `${url}#${reload}`;
  const [loadedKey, setLoadedKey] = React.useState<string | null>(null);
  const [slowKey, setSlowKey] = React.useState<string | null>(null);
  const loaded = loadedKey === frameKey;
  const boxRef = React.useRef<HTMLDivElement>(null);
  const [box, setBox] = React.useState({ width: 0, height: 0 });
  const [zoom, setZoom] = React.useState(100);
  React.useEffect(() => {
    const element = boxRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setBox({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // The iframe's content is Google's and cannot be styled, so the frame itself is sized and scaled.
  const geometry = box.width > 0 ? frameGeometry(box, url.includes("docs.google.com/document/") ? DOC_PAGE_WIDTH : 0, zoom) : null;
  React.useEffect(() => {
    const timer = setTimeout(() => setSlowKey(frameKey), SLOW_HINT_MS);
    return () => clearTimeout(timer);
  }, [frameKey]);

  return (
    <div className="relative overflow-hidden rounded-md border border-border bg-card">
      <div data-reader-body ref={boxRef} className={`relative overflow-auto ${heightClass}`}>
        {!loaded && <Skeleton className="absolute inset-0" />}
        <div className="absolute left-0 top-0 overflow-hidden" style={geometry ? { width: geometry.width * geometry.scale, height: geometry.height * geometry.scale } : { width: "100%", height: "100%" }}>
          <iframe
            key={frameKey}
            src={url}
            title={title}
            className="block origin-top-left border-0"
            style={geometry ? { width: geometry.width, height: geometry.height, transform: `scale(${geometry.scale})` } : { width: "100%", height: "100%" }}
            referrerPolicy="no-referrer"
            // allow-storage-access-by-user-activation lets Google ask for its own cookies after a tap.
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-storage-access-by-user-activation"
            onLoad={() => setLoadedKey(frameKey)}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/40 px-2 py-1">
        <p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground empty:hidden" role="status">
          {slowKey === frameKey ? "Trouble loading? Sign in to the right Google account in this browser." : ""}
        </p>
        <div className="flex items-center" role="group" aria-label="Preview size">
          <Button type="button" variant="ghost" size="icon" aria-label="Zoom out" disabled={zoom <= MIN_ZOOM} onClick={() => setZoom((value) => clampZoom(value - ZOOM_STEP))}><Minus /></Button>
          <Button type="button" variant="ghost" size="xs" className="min-w-14 tabular-nums" title="Fit to width" onClick={() => setZoom(100)}>{zoom === 100 ? "Fit" : `${zoom}%`}</Button>
          <Button type="button" variant="ghost" size="icon" aria-label="Zoom in" disabled={zoom >= MAX_ZOOM} onClick={() => setZoom((value) => clampZoom(value + ZOOM_STEP))}><Plus /></Button>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => setReload((value) => value + 1)}><RotateCw /><span className="max-sm:sr-only">Reload</span></Button>
        <Button asChild variant="outline" size="sm"><a href={openUrl} target="_blank" rel="noopener noreferrer"><ExternalLink /><span className="max-sm:sr-only">Open in Google</span></a></Button>
        {onUseReader && <Button type="button" size="sm" onClick={onUseReader}><BookOpenText /><span className="max-sm:hidden">Use Study Lamp reader</span><span className="sm:hidden">Read here</span></Button>}
      </div>
    </div>
  );
}

/** Shown instead of the iframe on phones and in the installed app. */
export function GoogleLaunchCard({
  openUrl, onUseReader, onDownload, onTryEmbed,
}: {
  openUrl: string;
  onUseReader?: () => void;
  onDownload: () => void;
  onTryEmbed: () => void;
}) {
  return (
    <div className="overflow-hidden rounded-md border border-border bg-card">
      <div data-reader-body className="flex min-h-[16rem] flex-col items-center gap-3 overflow-y-auto p-6 text-center">
        <p className="mt-auto font-display text-base font-semibold">{onUseReader ? "Read it here, without signing in again" : "Open this presentation"}</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          {onUseReader
            ? "Google's viewer needs its own sign-in and opens outside Study Lamp on this device."
            : "Download it to open in a slides app. Google's viewer needs its own sign-in and opens outside Study Lamp."}
        </p>
        <div className="flex w-full max-w-xs flex-col gap-2">
          {onUseReader
            ? <Button type="button" onClick={onUseReader}><BookOpenText />Read here</Button>
            : <Button type="button" onClick={onDownload}><Download />Download</Button>}
          <Button asChild variant="outline"><a href={openUrl} target="_blank" rel="noopener noreferrer"><ExternalLink />Open in Google (leaves Study Lamp)</a></Button>
        </div>
        <Button type="button" variant="link" size="sm" className="mb-auto" onClick={onTryEmbed}>Try the preview here</Button>
      </div>
    </div>
  );
}
