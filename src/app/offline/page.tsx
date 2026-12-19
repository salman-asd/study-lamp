import { OfflineCachedLinks } from "@/components/pwa/OfflineCachedLinks";

export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center justify-center px-6 text-center">
      <div className="space-y-3">
        <div className="mx-auto h-12 w-12 rounded-full bg-accent/20" aria-hidden="true" />
        <h1 className="font-display text-2xl font-semibold">You are offline</h1>
        <p className="text-sm text-muted-foreground">
          This page has not been saved on this device yet. Pages you opened recently and your saved data stay available offline. AI, Drive, and video playback need a connection.
        </p>
        <OfflineCachedLinks />
      </div>
    </main>
  );
}
