"use client";

import * as React from "react";
import { toast } from "sonner";

export function PwaManager() {
  const [online, setOnline] = React.useState(true);

  const showUpdate = React.useCallback((worker: ServiceWorker) => {
    toast("New version available", {
      id: "study-lamp-pwa-update",
      duration: Infinity,
      action: {
        label: "Reload",
        onClick: () => worker.postMessage({ type: "SKIP_WAITING" }),
      },
    });
  }, []);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setOnline(navigator.onLine), 0);
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((next) => {
        if (next.waiting) showUpdate(next.waiting);
        next.addEventListener("updatefound", () => {
          const worker = next.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) showUpdate(worker);
          });
        });
      })
      .catch(() => undefined);

    const onControllerChange = () => window.location.reload();
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, [showUpdate]);

  if (online) return null;
  return (
    <div role="status" className="fixed left-1/2 top-2 z-[100] -translate-x-1/2 rounded-full border border-border bg-background px-3 py-1 text-xs shadow-sm">
      Offline — some features need a connection
    </div>
  );
}
