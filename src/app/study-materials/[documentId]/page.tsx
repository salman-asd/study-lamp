"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useOfflineRouteParams, resolveRouteParam } from "@/hooks/useOfflineRouteParams";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AiLanguagePicker } from "@/components/ai/AiLanguagePicker";
import { DocumentReaderSwitch } from "@/components/documents/DocumentReaderSwitch";
import { PinOfflineButton } from "@/components/documents/PinOfflineButton";
import { OfflineGuard } from "@/components/pwa/OfflineGuard";
import { GoogleAppendMenu } from "@/components/documents/GoogleAppendMenu";
import { getPinnedBlobUrl, pinDocumentFromUrl, resolveSourceDecision } from "@/lib/offline/pins";
import { readCachedOfflineCapMb } from "@/lib/generalPrefsClient";
import { useConnectivity } from "@/hooks/useConnectivity";
import { DocumentStudyDrawer, DocumentStudyMobileSheet, DocumentStudyPanel } from "@/components/documents/DocumentStudyPanel";
import { ReaderToolbar } from "@/components/documents/ReaderToolbar";
import { ViewerMenu } from "@/components/documents/ViewerMenu";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import {
  previewUrl, readViewerOverride, resolveViewer, typeLabelPlural, viewerOptionsFor, viewerPrefKey, writeViewerOverride, type ViewerKind,
} from "@/lib/documentViewer";
import type { GeneralPrefs } from "@/lib/generalPrefs";
import type { ViewerPrefKey } from "@/lib/documentViewer";
import { pageGridClass, readerHeightClass, resolveStudyDock, type StudyDock } from "@/lib/readerLayout";
import { useDocumentProgress } from "@/hooks/useDocumentProgress";
import { useDocumentStudy } from "@/hooks/useDocumentStudy";
import { getPersonalDocumentAnnotations, getPersonalDocumentClient } from "@/lib/firestore/personalDocuments";
import { getNote, getSummary } from "@/lib/firestore/notes";
import { getSignedDriveUrls, refreshGoogleDocumentMeta, refreshSignedDriveUrl } from "@/lib/driveClient";
import { formatGoogleModified, googleNativeLabel, googleOpenUrl } from "@/lib/googleLinks";
import type { PersonalDocument } from "@/types";
import { BookOpenText, Download, ExternalLink, Minimize2 } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/googleSettings";

export default function StudyMaterialDetailPage() {
  return (
    <RequireAuth>
      <StudyMaterialDetailContent />
    </RequireAuth>
  );
}

function useViewportWidth(): number {
  const [width, setWidth] = React.useState(1280);
  React.useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return width;
}

function StudyMaterialDetailContent() {
  const params = useParams<{ documentId: string }>();
  const { mounted, primaryId } = useOfflineRouteParams();
  const documentId = resolveRouteParam(params?.documentId, primaryId);
  const { user } = useAuth();
  const [doc, setDoc] = React.useState<PersonalDocument | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [requestedPage, setRequestedPage] = React.useState<number | null>(null);
  const [signedStreamUrl, setSignedStreamUrl] = React.useState<string | null>(null);
  const [streamError, setStreamError] = React.useState<string | null>(null);
  const [pinUpdateAvailable, setPinUpdateAvailable] = React.useState(false);
  const { isOnline } = useConnectivity();
  const { prefs, setPref } = useGeneralPrefs();
  const viewportWidth = useViewportWidth();
  const [focus, setFocus] = React.useState(false);
  const [transientDock, setTransientDock] = React.useState<StudyDock | null>(null);
  const [viewerOverride, setViewerOverride] = React.useState<ViewerKind | null>(null);
  const study = useDocumentStudy(user, documentId, doc);
  const { setSummary, setNote, setNotePageNumber } = study;
  const { annotations, setAnnotations, annotationStatus, queueReaderProgress, queueAnnotationSave } = useDocumentProgress(user, doc);

  React.useEffect(() => {
    (async () => {
      if (!mounted) return;
      if (!user || !documentId) {
        if (user && !documentId) setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [fetchedDoc, cachedSummary, cachedNote, cachedAnnotations] = await Promise.all([
          getPersonalDocumentClient(user.uid, documentId),
          getSummary(user.uid, `d_${documentId}`),
          getNote(user.uid, `d_${documentId}`),
          getPersonalDocumentAnnotations(user.uid, documentId),
        ]);
        setDoc(fetchedDoc);
        setSummary(cachedSummary?.content ?? "");
        setNote(cachedNote?.content ?? "");
        setNotePageNumber(cachedNote?.pageNumber ?? null);
        setAnnotations(cachedAnnotations);
      } catch (error: unknown) {
        toast.error(errorMessage(error, "Failed to load this document."));
      } finally {
        setLoading(false);
      }
    })();
  }, [mounted, user, documentId, setSummary, setNote, setNotePageNumber, setAnnotations]);

  // "Just this document" choice, kept only for this browser tab.
  React.useEffect(() => {
    setViewerOverride(documentId ? readViewerOverride(typeof window === "undefined" ? null : window.sessionStorage, documentId) : null);
  }, [documentId]);

  React.useEffect(() => {
    if (!focus) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setFocus(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus]);

  const viewer: ViewerKind = doc ? resolveViewer(doc, prefs, viewerOverride) : "reader";
  const embeddedUrl = doc && viewer !== "reader" ? previewUrl(doc, viewer) : null;

  // Google-native files: check Drive once per open and keep the stored "last changed" time current.
  const googleNativeId = doc?.googleNative ? doc.id : null;
  React.useEffect(() => {
    if (!user || !googleNativeId) return;
    let active = true;
    void (async () => {
      try {
        const result = await refreshGoogleDocumentMeta(await user.getIdToken(), googleNativeId);
        if (active && result.changed) setDoc((current) => (current && current.id === googleNativeId ? { ...current, modifiedTime: result.modifiedTime } : current));
      } catch {
        // Best effort: the reader shows its own error if the file can't be opened.
      }
    })();
    return () => { active = false; };
  }, [user, googleNativeId]);

  React.useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setSignedStreamUrl(null);
    setStreamError(null);
    setPinUpdateAvailable(false);
    // A Google preview needs no signed Study Lamp link, so none is requested for it.
    if (!user || !doc || doc.fileType === "pptx" || embeddedUrl) {
      return () => { active = false; };
    }
    const currentRev = String(doc.modifiedTime || doc.driveFileId || "v1");
    void (async () => {
      const pinned = await getPinnedBlobUrl(doc.id);
      const decision = resolveSourceDecision({
        pin: pinned?.pin ?? null,
        online: isOnline,
        currentRev,
      });

      if (decision.source === "pin" && pinned) {
        if (active) {
          objectUrl = pinned.url;
          setSignedStreamUrl(pinned.url);
        } else {
          URL.revokeObjectURL(pinned.url);
        }
        return;
      }

      if (pinned) {
        URL.revokeObjectURL(pinned.url);
      }

      if (!isOnline) {
        if (active) setStreamError("This document is not saved offline on this device. Connect to view it.");
        return;
      }

      if (decision.updateAvailable && active) {
        setPinUpdateAvailable(true);
      }

      try {
        const idToken = await user.getIdToken();
        const [url] = await getSignedDriveUrls(idToken, user.uid, [{
          fileId: doc.driveFileId,
          connectionId: doc.driveConnectionId,
          purpose: doc.googleNative ? "export" : "stream",
        }]);
        if (active) setSignedStreamUrl(url);

        // Best-effort auto-keep of the last 5 opened documents (O6 / OD7).
        if (!pinned) {
          void pinDocumentFromUrl({
            uid: user.uid,
            docId: doc.id,
            title: doc.title,
            fileType: doc.fileType,
            rev: currentRev,
            source: "recent",
            fetchUrl: async () => url,
            capBytes: readCachedOfflineCapMb() * 1024 * 1024,
          }).catch(() => {});
        }
      } catch (error) {
        if (active) setStreamError(error instanceof Error ? error.message : "Couldn't prepare the document preview.");
      }
    })();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [user, doc, embeddedUrl, isOnline]);

  async function refreshSignedStreamUrl(): Promise<string> {
    if (!user || !doc) throw new Error("Sign in again to reconnect to Google Drive.");
    const idToken = await user.getIdToken();
    return refreshSignedDriveUrl(idToken, user.uid, {
      fileId: doc.driveFileId,
      connectionId: doc.driveConnectionId,
      purpose: doc.googleNative ? "export" : "stream",
    });
  }

  async function handleDownload() {
    if (!user || !doc) return;
    try {
      const idToken = await user.getIdToken();
      const [url] = await getSignedDriveUrls(idToken, user.uid, [{
        fileId: doc.driveFileId,
        connectionId: doc.driveConnectionId,
        purpose: doc.googleNative ? "export_download" : "download",
      }]);
      window.location.href = url;
    } catch {
      toast.error("Couldn't prepare the download.");
    }
  }

  async function handlePlainText(): Promise<string> {
    if (!user || !documentId) throw new Error("Sign in again to load document text.");
    const idToken = await user.getIdToken();
    const response = await fetch(`/api/documents/${documentId}/text`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || typeof data.text !== "string") throw new Error(data.error || "Couldn't load the plain text view.");
    return data.text;
  }

  if (!mounted || loading) {
    return <AppShell><div className="mx-auto max-w-4xl space-y-4"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-[500px] w-full" /></div></AppShell>;
  }

  if (!doc) {
    return (
      <AppShell>
        <div className="mx-auto max-w-lg space-y-3 py-12 text-center">
          <p className="font-display text-lg font-medium">
            {isOnline ? "Document not found." : "This study material is not available offline yet"}
          </p>
          {!isOnline && (
            <p className="text-sm text-muted-foreground">
              Open or pin this document while connected to read it offline.
            </p>
          )}
          <Button asChild variant="outline" size="sm">
            <Link href="/study-materials">Back to Study Materials</Link>
          </Button>
        </div>
      </AppShell>
    );
  }

  const driveViewUrl = `https://drive.google.com/file/d/${doc.driveFileId}/view`;
  const nativeLabel = doc.googleNative ? googleNativeLabel(doc.mimeType) : null;
  const googleUrl = doc.googleNative ? googleOpenUrl(doc.mimeType, doc.driveFileId) : null;
  const lastChanged = doc.googleNative ? formatGoogleModified(doc.modifiedTime) : null;
  const jumpToNotePage = () => { if (study.notePageNumber) setRequestedPage(study.notePageNumber); };
  const dock: StudyDock = transientDock ?? resolveStudyDock(prefs.studyDock, viewportWidth);
  const viewerOptions = viewerOptionsFor(doc);
  const prefKey = viewerPrefKey(doc);
  const onGooglePreview = viewer !== "reader" && !!embeddedUrl;
  const studyIsPdf = doc.fileType === "pdf" && !onGooglePreview;
  const changeDock = (next: StudyDock) => { setTransientDock(null); void setPref("studyDock", next); };
  const chooseForDocument = (kind: ViewerKind) => {
    setViewerOverride(kind);
    writeViewerOverride(window.sessionStorage, doc.id, kind);
  };
  const chooseForAll = (kind: ViewerKind) => {
    setViewerOverride(null);
    writeViewerOverride(window.sessionStorage, doc.id, null);
    if (prefKey) void setPref(prefKey, kind as GeneralPrefs[ViewerPrefKey]);
  };

  return (
    <AppShell focusMode={focus}>
      <div className="mx-auto max-w-[96rem] space-y-4">
        {focus && (
          <Button type="button" variant="secondary" size="sm" className="fixed right-3 top-3 z-40 gap-1.5 shadow" onClick={() => setFocus(false)}><Minimize2 className="h-4 w-4" />Exit focus (Esc)</Button>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words font-display text-2xl font-semibold">{doc.title}</h1>
            <p className="mt-1 text-xs text-muted-foreground">{nativeLabel ?? doc.fileType.toUpperCase()} · Google Drive{lastChanged ? ` · Last changed in Google ${lastChanged}` : ""}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AiLanguagePicker value={study.language} onChange={study.setLanguage} disabled={!study.languageReady || study.generatingSummary || study.generatingQuiz || study.explainingPage} />
            {user && doc.fileType !== "pptx" && (
              <PinOfflineButton
                uid={user.uid}
                docId={doc.id}
                title={doc.title}
                fileType={doc.fileType}
                rev={String(doc.modifiedTime || doc.driveFileId || "v1")}
                fetchSignedUrl={refreshSignedStreamUrl}
              />
            )}
            <OfflineGuard reason="Downloads need Google Drive">
              <Button variant="outline" size="sm" onClick={handleDownload}>
                <Download className="mr-1.5 h-4 w-4" />Download
              </Button>
            </OfflineGuard>
            <OfflineGuard reason="Exporting to Google Docs or Sheets needs an internet connection">
              <GoogleAppendMenu doc={doc} />
            </OfflineGuard>
            {googleUrl && <Button asChild variant="outline" size="sm"><a href={googleUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" />Open in Google</a></Button>}
            <Button asChild variant="outline" size="sm"><a href={driveViewUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" />Open in Drive</a></Button>
          </div>
        </div>
        {pinUpdateAvailable && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            <span>A newer version exists in Google Drive. Toggle &ldquo;Available offline&rdquo; to update the saved copy.</span>
          </div>
        )}

        <ReaderToolbar dock={dock} onDockChange={changeDock} focus={focus} onFocusChange={setFocus}>
          <ViewerMenu
            options={viewerOptions}
            active={viewer}
            isDefault={viewerOverride === null || !viewerOptions.includes(viewerOverride)}
            typeLabel={typeLabelPlural(doc)}
            onJustThisDocument={chooseForDocument}
            onUseForAll={chooseForAll}
          />
          {onGooglePreview && <span className="text-xs text-muted-foreground">Annotations, Explain this page, page jump and progress are off in the Google preview. Summary, quiz and notes still work.</span>}
        </ReaderToolbar>

        <div className={`grid min-w-0 gap-4 ${pageGridClass(dock)}`}>
          <section className="min-w-0 space-y-3">
            <DocumentReaderSwitch
              doc={doc}
              signedStreamUrl={signedStreamUrl}
              streamError={streamError}
              driveViewUrl={driveViewUrl}
              annotations={annotations}
              requestedPage={requestedPage}
              explainingPage={study.explainingPage}
              onDownload={handleDownload}
              onPlainText={handlePlainText}
              refreshSourceUrl={refreshSignedStreamUrl}
              onPageJumpHandled={() => setRequestedPage(null)}
              onProgress={queueReaderProgress}
              onAnnotationsChange={queueAnnotationSave}
              annotationStatus={annotationStatus}
              onExplainPage={study.handleExplainPage}
              viewer={viewer}
              previewUrl={embeddedUrl}
              openInGoogleUrl={googleUrl}
              onUseReader={() => chooseForDocument("reader")}
              pdfHeightClass={readerHeightClass(dock, focus)}
              zoomPref={prefs.readerZoom}
            />
            {dock === "bottom" && <DocumentStudyDrawer study={study} isPdf={studyIsPdf} onJumpToNotePage={jumpToNotePage} onHide={() => changeDock("hidden")} />}
          </section>

          {dock === "right" && <DocumentStudyPanel study={study} isPdf={studyIsPdf} onJumpToNotePage={jumpToNotePage} />}
        </div>

        {dock === "hidden" && (
          <Button type="button" className="fixed bottom-4 right-4 z-30 hidden h-11 gap-2 rounded-full shadow-lg lg:inline-flex" onClick={() => setTransientDock("bottom")}>
            <BookOpenText className="h-4 w-4" />Study
          </Button>
        )}

        <DocumentStudyMobileSheet study={study} isPdf={studyIsPdf} onJumpToNotePage={jumpToNotePage} />
      </div>
    </AppShell>
  );
}
