"use client";

import * as React from "react";
import { toast } from "sonner";
import { getPin, pinDocumentFromUrl, unpinDocument } from "@/lib/offline/pins";
import { readCachedOfflineCapMb } from "@/lib/generalPrefsClient";
import { useConnectivity } from "@/hooks/useConnectivity";
import { isPwaStandalone } from "@/lib/pwa";

/** The offline copy of one document: whether it is saved, and saving or removing it. */
export function useOfflineCopy({
  uid,
  docId,
  title,
  fileType,
  rev,
  fetchSignedUrl,
}: {
  uid: string;
  docId: string;
  title: string;
  fileType: string;
  rev: string;
  fetchSignedUrl: () => Promise<string>;
}) {
  const { isOnline } = useConnectivity();
  const [savedId, setSavedId] = React.useState<string | null>(null);
  const pinned = savedId === docId;
  const setPinned = (value: boolean) => setSavedId(value ? docId : null);
  const [busy, setBusy] = React.useState(false);
  const abortRef = React.useRef<AbortController | null>(null);
  const toastId = `offline-${docId}`;

  /** Reads the stored state again: a copy may have been kept automatically since the page opened. */
  const refresh = React.useCallback(() => {
    if (!docId) return;
    void getPin(docId).then((pin) => setSavedId(pin ? docId : null));
  }, [docId]);

  React.useEffect(() => {
    refresh();
    return () => abortRef.current?.abort();
  }, [refresh]);

  const handleToggle = async () => {
    if (busy) return;

    if (pinned) {
      setBusy(true);
      try {
        await unpinDocument(docId);
        setPinned(false);
        toast.success("Removed offline copy");
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : "Could not remove offline copy.");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!isOnline) {
      toast.error("Needs a connection to save an offline copy.");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    toast.loading("Saving for offline…", { id: toastId, action: { label: "Cancel", onClick: () => controller.abort() } });
    try {
      const capBytes = readCachedOfflineCapMb() * 1024 * 1024;
      await pinDocumentFromUrl({
        uid,
        docId,
        title,
        fileType,
        rev,
        source: "manual",
        fetchUrl: fetchSignedUrl,
        capBytes,
        signal: controller.signal,
        onProgress: (loaded, total) => {
          if (total > 0) toast.loading(`Saving for offline… ${Math.min(100, Math.round((loaded / total) * 100))}%`, { id: toastId });
        },
      });
      setPinned(true);
      const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
      const standalone = isPwaStandalone(navigator, window.matchMedia);
      if (isIos && !standalone) {
        toast.success("Saved offline. Install the app to keep offline files safe on iPhone.", { id: toastId });
      } else {
        toast.success("Available offline on this device", { id: toastId });
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        toast.info("Download cancelled", { id: toastId });
      } else {
        toast.error(err instanceof Error ? err.message : "Could not save offline copy.", { id: toastId });
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  return { pinned, busy, toggle: handleToggle, refresh };
}
