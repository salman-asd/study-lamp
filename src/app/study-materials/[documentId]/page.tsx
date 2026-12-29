"use client";

import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Page, PageHeader } from "@/components/layout/PageHeader";
import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useOfflineRouteParams, resolveRouteParam } from "@/hooks/useOfflineRouteParams";
import { AppShell } from "@/components/layout/AppShell";
import { HideBottomNav } from "@/components/layout/AppChromeContext";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentReaderSwitch } from "@/components/documents/DocumentReaderSwitch";
import { useOfflineCopy } from "@/components/documents/PinOfflineButton";
import { OfflineGuard } from "@/components/pwa/OfflineGuard";
import { useGoogleAppend } from "@/components/documents/GoogleAppendMenu";
import { getPinnedBlobUrl, pinDocumentBlob, resolveSourceDecision } from "@/lib/offline/pins";
import { readCachedOfflineCapMb } from "@/lib/generalPrefsClient";
import { useConnectivity } from "@/hooks/useConnectivity";
import { useEmbedAllowed } from "@/hooks/useEmbedAllowed";
import { DocumentStudyDrawer, DocumentStudyMobileSheet, DocumentStudyPanel } from "@/components/documents/DocumentStudyPanel";
import { ReaderToolbar } from "@/components/documents/ReaderToolbar";
import { ViewerChoiceItems, ViewerMenu } from "@/components/documents/ViewerMenu";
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
import { getSignedDriveUrls, listDriveConnections, refreshGoogleDocumentMeta, refreshSignedDriveUrl } from "@/lib/driveClient";
import { formatGoogleModified, googleNativeLabel, googleOpenUrl, withGoogleAccount } from "@/lib/googleLinks";
import type { PersonalDocument } from "@/types";
import { BookOpenText, Download, ExternalLink, MoreHorizontal, RefreshCw, CloudDownload, CloudOff } from "lucide-react";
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

  const embedAllowed = useEmbedAllowed();
  const viewer: ViewerKind = doc ? resolveViewer(doc, prefs, viewerOverride, embedAllowed) : "reader";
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

  // The connected account's address, used only as Google's account hint on preview and "open" links.
  const [accountEmail, setAccountEmail] = React.useState<string | null>(null);
  const connectionId = doc?.driveConnectionId ?? null;
  React.useEffect(() => {
    if (!user || !connectionId || !isOnline) return;
    let active = true;
    void user.getIdToken()
      .then((idToken) => listDriveConnections(idToken))
      .then((connections) => { if (active) setAccountEmail(connections.find((item) => item.id === connectionId)?.googleEmail ?? null); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [user, connectionId, isOnline]);

  // The file is prepared again only when the file itself changes, never because the network came or went.
  const docRef = React.useRef(doc);
  React.useEffect(() => { docRef.current = doc; });
  const onlineRef = React.useRef(isOnline);
  React.useEffect(() => { onlineRef.current = isOnline; }, [isOnline]);
  const [retryKey, setRetryKey] = React.useState(0);
  // Only a return to the network retries a failed open.
  const [wasOnline, setWasOnline] = React.useState(isOnline);
  if (wasOnline !== isOnline) {
    setWasOnline(isOnline);
    if (isOnline && streamError) setRetryKey((value) => value + 1);
  }
  const autoPin = React.useRef<{ uid: string; docId: string; title: string; fileType: string; rev: string } | null>(null);
  const sourceKey = doc && doc.fileType !== "pptx" && !embeddedUrl
    ? [doc.id, doc.driveFileId, doc.driveConnectionId, String(doc.modifiedTime || "")].join("|")
    : null;

  React.useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    autoPin.current = null;
    setSignedStreamUrl(null);
    setStreamError(null);
    setPinUpdateAvailable(false);
    const target = docRef.current;
    // A Google preview needs no signed Study Lamp link, so none is requested for it.
    if (!user || !target || !sourceKey) {
      return () => { active = false; };
    }
    const currentRev = String(target.modifiedTime || target.driveFileId || "v1");
    void (async () => {
      const pinned = await getPinnedBlobUrl(target.id);
      const online = onlineRef.current;
      const decision = resolveSourceDecision({ pin: pinned?.pin ?? null, online, currentRev });

      if (decision.source === "pin" && pinned) {
        if (active) {
          objectUrl = pinned.url;
          setSignedStreamUrl(pinned.url);
        } else {
          URL.revokeObjectURL(pinned.url);
        }
        return;
      }

      if (pinned) URL.revokeObjectURL(pinned.url);

      if (!online) {
        if (active) setStreamError("This document is not saved offline on this device. Connect to view it.");
        return;
      }

      if (decision.updateAvailable && active) setPinUpdateAvailable(true);

      try {
        const idToken = await user.getIdToken();
        const [url] = await getSignedDriveUrls(idToken, user.uid, [{
          fileId: target.driveFileId,
          connectionId: target.driveConnectionId,
          purpose: target.googleNative ? "export" : "stream",
        }]);
        if (!active) return;
        // Keep the last 5 opened documents (O6 / OD7) from the bytes the reader downloads.
        if (!pinned) autoPin.current = { uid: user.uid, docId: target.id, title: target.title, fileType: target.fileType, rev: currentRev };
        setSignedStreamUrl(url);
      } catch (error) {
        if (active) setStreamError(error instanceof Error ? error.message : "Couldn't prepare the document preview.");
      }
    })();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [user, sourceKey, retryKey]);

  const keepBytes = React.useCallback((bytes: ArrayBuffer) => {
    const details = autoPin.current;
    if (!details) return;
    autoPin.current = null;
    const type = details.fileType === "pdf" ? "application/pdf" : "application/octet-stream";
    void pinDocumentBlob({ ...details, blob: new Blob([bytes], { type }), capBytes: readCachedOfflineCapMb() * 1024 * 1024 }).catch(() => {});
  }, []);

  const offline = useOfflineCopy({
    uid: user?.uid ?? "",
    docId: doc?.id ?? "",
    title: doc?.title ?? "",
    fileType: doc?.fileType ?? "",
    rev: String(doc?.modifiedTime || doc?.driveFileId || "v1"),
    fetchSignedUrl: refreshSignedStreamUrl,
  });
  const append = useGoogleAppend(doc);
  const [refreshing, setRefreshing] = React.useState(false);
  async function refreshFromGoogle() {
    if (!user || !doc || refreshing) return;
    setRefreshing(true);
    try {
      const result = await refreshGoogleDocumentMeta(await user.getIdToken(), doc.id);
      if (result.changed) setDoc((current) => (current && current.id === doc.id ? { ...current, modifiedTime: result.modifiedTime } : current));
      toast.success(result.changed ? "Loading the newest version from Google." : "Already up to date.");
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't check Google for changes."));
    } finally {
      setRefreshing(false);
    }
  }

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
    return <AppShell><Page width="content"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-[500px] w-full" /></Page></AppShell>;
  }

  if (!doc) {
    return (
      <AppShell>
        <Page width="narrow" className="py-12 text-center">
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
        </Page>
      </AppShell>
    );
  }

  const driveViewUrl = withGoogleAccount(`https://drive.google.com/file/d/${doc.driveFileId}/view`, accountEmail);
  const nativeLabel = doc.googleNative ? googleNativeLabel(doc.mimeType) : null;
  const nativeUrl = doc.googleNative ? googleOpenUrl(doc.mimeType, doc.driveFileId) : null;
  const googleUrl = nativeUrl ? withGoogleAccount(nativeUrl, accountEmail) : null;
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
    if (kind !== "reader" && !embedAllowed) toast.info("Saved. The preview opens by default on computers; here the reader does.");
  };

  const viewerChoice = {
    options: viewerOptions,
    active: viewer,
    isDefault: viewerOverride === null || !viewerOptions.includes(viewerOverride),
    typeLabel: typeLabelPlural(doc),
    onJustThisDocument: chooseForDocument,
    onUseForAll: chooseForAll,
  };

  return (
    <AppShell focusMode={focus}>
      <HideBottomNav />
      <Page width="full" className="flex h-full min-h-0 flex-col">
        <PageHeader
          appBar={false}
          className="[&>div:first-child]:max-sm:basis-40"
          title={doc.title}
          back={{ href: "/study-materials", label: "Back to Study Materials" }}
          badge={<Badge variant="outline" className="shrink-0 max-sm:hidden">{nativeLabel ?? doc.fileType.toUpperCase()}</Badge>}
          info={<>
            {offline.pinned && <p>Saved for offline reading on this device.</p>}
            <p>Stored in Google Drive{lastChanged ? `. Last changed in Google ${lastChanged}` : ""}.</p>
            {onGooglePreview && <p>Annotations, Explain this page, page jump and progress are off in the Google preview. Summary, quiz and notes still work.</p>}
          </>}
          actions={<>
            <ViewerMenu {...viewerChoice} />
            <ReaderToolbar dock={dock} onDockChange={changeDock} focus={focus} onFocusChange={setFocus} />
            <DropdownMenu onOpenChange={(open) => { if (open) offline.refresh(); }}>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="icon" aria-label="Document options" title="Document options"><MoreHorizontal /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-[75dvh] w-72 overflow-y-auto">
                <ViewerChoiceItems {...viewerChoice} className="lg:hidden" />
                {doc.fileType !== "pptx" && (
                  <DropdownMenuItem onSelect={() => void offline.toggle()} disabled={offline.busy || (!offline.pinned && !isOnline)}>
                    {offline.pinned ? <><CloudOff className="h-4 w-4" />Remove offline copy</> : <><CloudDownload className="h-4 w-4" />Save for offline</>}
                  </DropdownMenuItem>
                )}
                {doc.googleNative && !onGooglePreview && <DropdownMenuItem onSelect={() => void refreshFromGoogle()} disabled={!isOnline || refreshing}><RefreshCw className="h-4 w-4" />Refresh from Google</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => handleDownload()} disabled={!isOnline}><Download className="h-4 w-4" />Download</DropdownMenuItem>
                {append.menuItems}
                <DropdownMenuSeparator />
                {googleUrl && <DropdownMenuItem asChild><a href={googleUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" />Open in Google</a></DropdownMenuItem>}
                <DropdownMenuItem asChild><a href={driveViewUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" />Open in Drive</a></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {append.dialog}
          </>}
        />
        {pinUpdateAvailable && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-warning">
            <span>A newer version exists in Google Drive. Remove the offline copy and save it again to update it.</span>
          </div>
        )}

        <div className={`grid min-h-0 min-w-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 ${pageGridClass(dock)}`}>
          <section className="flex min-h-0 min-w-0 flex-col gap-3">
            <div className="reader-fill">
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
              previewUrl={embeddedUrl ? withGoogleAccount(embeddedUrl, accountEmail) : null}
              embedAllowed={embedAllowed}
              onBytes={keepBytes}
              openInGoogleUrl={googleUrl}
              onUseReader={() => chooseForDocument("reader")}
              pdfHeightClass={readerHeightClass(dock, focus)}
              zoomPref={prefs.readerZoom}
            />
            </div>
            {dock === "bottom" && <DocumentStudyDrawer study={study} isPdf={studyIsPdf} onJumpToNotePage={jumpToNotePage} onHide={() => changeDock("hidden")} />}
          </section>

          {dock === "right" && <DocumentStudyPanel study={study} isPdf={studyIsPdf} onJumpToNotePage={jumpToNotePage} />}
        </div>

        {dock === "hidden" && (
          <Button type="button" className="fixed bottom-4 right-4 z-30 hidden gap-2 rounded-full shadow-lg lg:inline-flex" onClick={() => setTransientDock("bottom")}>
            <BookOpenText className="h-4 w-4" />Study
          </Button>
        )}

        <DocumentStudyMobileSheet study={study} isPdf={studyIsPdf} onJumpToNotePage={jumpToNotePage} />
      </Page>
    </AppShell>
  );
}
