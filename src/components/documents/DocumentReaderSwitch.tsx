"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import type { SaveStatus } from "@/lib/blobClient";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ReaderProgressInput } from "@/lib/readerProgress";
import type { PersonalDocument } from "@/types";
import { GoogleLaunchCard, GooglePreviewFrame } from "@/components/documents/GooglePreviewFrame";
import { useConnectivity } from "@/hooks/useConnectivity";
import type { ViewerKind } from "@/lib/documentViewer";
import type { ReaderZoomPref } from "@/lib/generalPrefs";

const PdfReader = dynamic(
  () => import("@/components/documents/PdfReader").then((module) => module.PdfReader),
  {
    ssr: false,
    loading: () => <div className="space-y-3 rounded-md border border-border p-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-[60vh] w-full" /></div>,
  },
);
const DocxReader = dynamic(
  () => import("@/components/documents/DocxReader").then((module) => module.DocxReader),
  {
    ssr: false,
    loading: () => <div className="space-y-3 rounded-md border border-border p-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-[60vh] w-full" /></div>,
  },
);
const XlsxReader = dynamic(
  () => import("@/components/documents/XlsxReader").then((module) => module.XlsxReader),
  {
    ssr: false,
    loading: () => <div className="space-y-3 rounded-md border border-border p-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-[60vh] w-full" /></div>,
  },
);

export interface DocumentReaderSwitchProps {
  doc: PersonalDocument;
  signedStreamUrl: string | null;
  streamError: string | null;
  driveViewUrl: string;
  annotations: unknown[];
  requestedPage: number | null;
  explainingPage: boolean;
  onDownload: () => void;
  onPlainText: () => Promise<string>;
  refreshSourceUrl: () => Promise<string>;
  onPageJumpHandled: () => void;
  onProgress: (progress: ReaderProgressInput) => void;
  onAnnotationsChange: (annotations: unknown[]) => void;
  annotationStatus?: SaveStatus;
  onExplainPage: (pageNumber: number, pageText: string) => Promise<void>;
  /** Which viewer to show; "reader" (default) is today's behaviour. */
  viewer?: ViewerKind;
  /** Embeddable Google preview URL for the preview viewers. */
  previewUrl?: string | null;
  /** Normal Google "open" link, shown next to the preview. */
  openInGoogleUrl?: string | null;
  onUseReader?: () => void;
  /** Tailwind height classes for the PDF reading area. */
  pdfHeightClass?: string;
  zoomPref?: ReaderZoomPref;
  /** False on phones and in the installed app: the Google iframe then waits for a tap. */
  embedAllowed?: boolean;
  onBytes?: (bytes: ArrayBuffer) => void;
}

/** PDF -> PDF reader; Word / Excel -> their readers; anything else -> Drive's own preview ("Open in Drive" fallback). */
export function DocumentReaderSwitch({
  doc, signedStreamUrl, streamError, driveViewUrl, annotations, requestedPage, explainingPage,
  onDownload, onPlainText, refreshSourceUrl, onPageJumpHandled, onProgress, onAnnotationsChange, annotationStatus, onExplainPage,
  viewer = "reader", previewUrl, openInGoogleUrl, onUseReader, pdfHeightClass, zoomPref, embedAllowed = true, onBytes,
}: DocumentReaderSwitchProps) {
  const { isOnline } = useConnectivity();
  const [tried, setTried] = React.useState<string | null>(null);
  const useReader = doc.fileType === "pptx" ? undefined : onUseReader;
  if (viewer !== "reader" && previewUrl) {
    if (!isOnline) {
      return (
        <div data-reader-body className="flex h-[68vh] min-h-[24rem] flex-col items-center justify-center gap-3 rounded-lg border border-border p-6 text-center">
          <p className="font-medium">Google preview needs a connection</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Switch to the in-app reader to view a saved offline copy when one is available.
          </p>
          {onUseReader && (
            <Button type="button" size="sm" variant="outline" onClick={onUseReader}>
              Use in-app reader
            </Button>
          )}
        </div>
      );
    }
    const openUrl = openInGoogleUrl ?? driveViewUrl;
    if (!embedAllowed && tried !== doc.driveFileId) {
      return <GoogleLaunchCard openUrl={openUrl} onUseReader={useReader} onDownload={onDownload} onTryEmbed={() => setTried(doc.driveFileId)} />;
    }
    return <GooglePreviewFrame url={previewUrl} title={doc.title} openUrl={openUrl} onUseReader={useReader} />;
  }
  if (doc.fileType === "pdf") {
    return (
      <PdfReader
        documentTitle={doc.title}
        sourceUrl={signedStreamUrl}
        initialError={streamError}
        driveViewUrl={driveViewUrl}
        onDownload={onDownload}
        refreshSourceUrl={refreshSourceUrl}
        initialPage={doc.readerProgress?.lastPage ?? 1}
        initialZoom={doc.readerProgress?.zoom ?? 1}
        requestedPage={requestedPage}
        onPageJumpHandled={onPageJumpHandled}
        onProgress={onProgress}
        savedAnnotations={annotations}
        onAnnotationsChange={onAnnotationsChange}
        annotationStatus={annotationStatus}
        onExplainPage={onExplainPage}
        explainingPage={explainingPage}
        heightClass={pdfHeightClass}
        documentKey={doc.id}
        zoomPref={zoomPref}
        onBytes={onBytes}
      />
    );
  }
  return (
    <DocumentPreview
      document={doc}
      sourceUrl={signedStreamUrl}
      sourceError={streamError}
      driveViewUrl={driveViewUrl}
      onDownload={onDownload}
      onPlainText={onPlainText}
      progress={doc.readerProgress ?? null}
      onProgress={onProgress}
      onBytes={onBytes}
    />
  );
}

/**
 * PowerPoint intentionally remains on Drive's preview surface. Word and
 * Excel use their isolated, dynamically imported in-app readers.
 */
function DocumentPreview({
  document,
  sourceUrl,
  sourceError,
  driveViewUrl,
  onDownload,
  onPlainText,
  progress,
  onProgress,
  onBytes,
}: {
  onBytes?: (bytes: ArrayBuffer) => void;
  document: PersonalDocument;
  sourceUrl: string | null;
  sourceError: string | null;
  driveViewUrl: string;
  onDownload: () => void;
  onPlainText: () => Promise<string>;
  /** Saved reading position, used only for the initial restore. */
  progress: PersonalDocument["readerProgress"];
  onProgress: (progress: ReaderProgressInput) => void;
}) {
  if (document.fileType === "docx") {
    if (!sourceUrl) return <PreviewUnavailable message={sourceError} onDownload={onDownload} />;
    return <DocxReader title={document.title} sourceUrl={sourceUrl} onDownload={onDownload} onPlainText={onPlainText} initialScrollRatio={progress?.scrollRatio} initialZoom={progress?.zoom} onProgress={onProgress} onBytes={onBytes} />;
  }
  if (document.fileType === "xlsx") {
    if (!sourceUrl) return <PreviewUnavailable message={sourceError} onDownload={onDownload} />;
    return <XlsxReader title={document.title} sourceUrl={sourceUrl} onDownload={onDownload} initialSheetIndex={progress?.sheetIndex} initialRowIndex={progress?.rowIndex} onProgress={onProgress} onBytes={onBytes} />;
  }
  return (
    <iframe
      data-reader-body
      src={`https://drive.google.com/file/d/${document.driveFileId}/preview`}
      title={document.title}
      className="h-[68dvh] w-full rounded-b-lg border-0"
      allow="autoplay"
    />
  );
}

function PreviewUnavailable({ message, onDownload }: { message: string | null; onDownload: () => void }) {
  return (
    <div data-reader-body className="flex h-[68vh] min-h-[28rem] flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm text-muted-foreground">{message || "Preparing a secure document preview…"}</p>
      {message && <Button type="button" size="sm" onClick={onDownload}><Download className="mr-1.5 h-4 w-4" />Download</Button>}
    </div>
  );
}
