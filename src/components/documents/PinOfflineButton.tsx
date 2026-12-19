"use client";

import * as React from "react";
import { Check, Loader2, Pin, PinOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getPin, pinDocumentFromUrl, unpinDocument } from "@/lib/offline/pins";
import { readCachedOfflineCapMb } from "@/lib/generalPrefsClient";
import { useConnectivity } from "@/hooks/useConnectivity";
import { isPwaStandalone } from "@/lib/pwa";

export function PinOfflineButton({
  uid,
  docId,
  title,
  fileType,
  rev,
  fetchSignedUrl,
  size = "sm",
}: {
  uid: string;
  docId: string;
  title: string;
  fileType: string;
  rev: string;
  fetchSignedUrl: () => Promise<string>;
  size?: "sm" | "default";
}) {
  const { isOnline } = useConnectivity();
  const [pinned, setPinned] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState<number | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    let active = true;
    void getPin(docId).then((pin) => {
      if (active) setPinned(Boolean(pin));
    });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [docId]);

  const handleToggle = async () => {
    if (busy) {
      abortRef.current?.abort();
      setBusy(false);
      setProgress(null);
      return;
    }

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
    setProgress(0);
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
          if (total > 0) setProgress(Math.min(100, Math.round((loaded / total) * 100)));
        },
      });
      setPinned(true);
      const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
      const standalone = isPwaStandalone(navigator, window.matchMedia);
      if (isIos && !standalone) {
        toast.success("Saved offline. Install the app to keep offline files safe on iPhone.");
      } else {
        toast.success("Available offline on this device");
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        toast.info("Download cancelled");
      } else {
        toast.error(err instanceof Error ? err.message : "Could not save offline copy.");
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <Button
      type="button"
      variant={pinned ? "secondary" : "outline"}
      size={size}
      onClick={() => void handleToggle()}
      title={pinned ? "Remove offline copy" : "Save on this device for offline reading"}
    >
      {busy ? (
        <>
          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          {progress !== null && progress > 0 ? `${progress}% · Cancel` : "Cancel"}
        </>
      ) : pinned ? (
        <>
          <Check className="mr-1.5 h-3.5 w-3.5" />
          Available offline
          <PinOff className="ml-1.5 h-3 w-3 opacity-60" />
        </>
      ) : (
        <>
          <Pin className="mr-1.5 h-3.5 w-3.5" />
          Save offline
        </>
      )}
    </Button>
  );
}
