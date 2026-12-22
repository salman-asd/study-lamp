"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { initFirestorePendingWatcher, listenForOfflineWriteErrors } from "@/lib/firestore/offlineWrite";
import { flushOutbox } from "@/lib/offline/outbox";
import { recordRecentRoute, scheduleAutoWarmUp } from "@/lib/offline/warmRoutes";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { flushLocalBlobs } from "@/lib/blobClientBrowser";
import { PwaInstallHint } from "@/components/pwa/PwaInstallHint";

export const FLUSH_DRAFTS_EVENT = "study-lamp:flush-drafts";

export function shouldReloadOnControllerChange(params: {
  hadController: boolean;
  userRequested: boolean;
}): boolean {
  return params.hadController && params.userRequested;
}

export function PwaManager() {
  const pathname = usePathname();
  const userRequestedReloadRef = React.useRef(false);
  const waitingWorkerRef = React.useRef<ServiceWorker | null>(null);
  const channelRef = React.useRef<BroadcastChannel | null>(null);

  // Record recent routes for warm-up (O2).
  React.useEffect(() => {
    if (pathname) recordRecentRoute(pathname);
  }, [pathname]);

  // Listen for offline write errors, durable Firestore pending writes, online/visibilitychange outbox flushes, and schedule warm-up.
  React.useEffect(() => {
    const stopWatcher = initFirestorePendingWatcher();
    const stopListeningForWriteErrors = listenForOfflineWriteErrors((message) => toast.error(message));

    const triggerFlush = () => {
      void flushLocalBlobs().catch(() => {});
      void flushOutbox({
        getToken: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null),
        currentUid: auth.currentUser?.uid,
      }).catch(() => {});
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") triggerFlush();
    };

    window.addEventListener("online", triggerFlush);
    document.addEventListener("visibilitychange", onVisibility);
    const unsubAuth = onAuthStateChanged(auth, (signedInUser) => {
      if (signedInUser) triggerFlush();
    });
    triggerFlush();

    const cancelWarm = scheduleAutoWarmUp();

    return () => {
      stopWatcher();
      stopListeningForWriteErrors();
      unsubAuth();
      window.removeEventListener("online", triggerFlush);
      document.removeEventListener("visibilitychange", onVisibility);
      cancelWarm();
    };
  }, []);

  const showUpdate = React.useCallback((worker: ServiceWorker | null, broadcast = true) => {
    if (worker) waitingWorkerRef.current = worker;
    if (broadcast) {
      try {
        channelRef.current?.postMessage({ type: "UPDATE_AVAILABLE" });
      } catch {
        // Ignore BroadcastChannel errors.
      }
    }
    toast("New version available", {
      id: "study-lamp-pwa-update",
      duration: Infinity,
      action: {
        label: "Reload",
        onClick: () => {
          // Give editors a chance to flush unsaved note drafts before reloading (B3 / PW-D4).
          window.dispatchEvent(new Event(FLUSH_DRAFTS_EVENT));
          userRequestedReloadRef.current = true;
          try {
            channelRef.current?.postMessage({ type: "RELOAD_ACCEPTED" });
          } catch {
            // Ignore.
          }
          const target = waitingWorkerRef.current;
          if (target) {
            target.postMessage({ type: "SKIP_WAITING" });
          } else {
            window.setTimeout(() => window.location.reload(), 150);
          }
        },
      },
    });
  }, []);

  React.useEffect(() => {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel("sl-sw");
      channelRef.current = ch;
      ch.onmessage = (event: MessageEvent<{ type?: string }>) => {
        if (event.data?.type === "UPDATE_AVAILABLE") {
          showUpdate(waitingWorkerRef.current, false);
        } else if (event.data?.type === "RELOAD_ACCEPTED") {
          window.dispatchEvent(new Event(FLUSH_DRAFTS_EVENT));
          userRequestedReloadRef.current = true;
          window.setTimeout(() => window.location.reload(), 200);
        }
      };
    }

    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) {
      return () => {
        channelRef.current?.close();
        channelRef.current = null;
      };
    }

    const hadController = Boolean(navigator.serviceWorker.controller);
    const buildId = process.env.NEXT_PUBLIC_BUILD_ID || "dev";
    const swUrl = `/sw.js?v=${encodeURIComponent(buildId)}`;

    void navigator.serviceWorker
      .register(swUrl, { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        if (registration.waiting && hadController) showUpdate(registration.waiting, true);
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              showUpdate(worker, true);
            }
          });
        });
      })
      .catch((error: unknown) => console.error("Service worker registration failed", error));

    const onControllerChange = () => {
      if (
        shouldReloadOnControllerChange({
          hadController,
          userRequested: userRequestedReloadRef.current,
        })
      ) {
        window.location.reload();
      }
    };

    const onSwMessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === "FLUSH_OUTBOX") {
        void flushOutbox({
          getToken: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null),
          currentUid: auth.currentUser?.uid,
        }).catch(() => {});
      }
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    navigator.serviceWorker.addEventListener("message", onSwMessage);

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      navigator.serviceWorker.removeEventListener("message", onSwMessage);
      channelRef.current?.close();
      channelRef.current = null;
    };
  }, [showUpdate]);

  return <PwaInstallHint />;
}
