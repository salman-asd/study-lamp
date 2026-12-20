"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addLink } from "@/lib/firestore/links";
import { buildCaptureSaveMessage, extractSharedLinkPayload } from "@/lib/links";
import { useConnectivity } from "@/hooks/useConnectivity";
import { toast } from "sonner";

export default function CapturePage() {
  return (
    <RequireAuth>
      <React.Suspense fallback={<div className="p-6">Opening share…</div>}>
        <CaptureContent />
      </React.Suspense>
    </RequireAuth>
  );
}

function CaptureContent() {
  const { user } = useAuth();
  const { isOnline } = useConnectivity();
  const search = useSearchParams();
  const extracted = React.useMemo(
    () =>
      extractSharedLinkPayload({
        url: search.get("url"),
        text: search.get("text"),
        title: search.get("title"),
      }),
    [search],
  );
  const [url, setUrl] = React.useState(extracted.url);
  const [title, setTitle] = React.useState(extracted.title);
  const [note, setNote] = React.useState(extracted.note);
  const [saving, setSaving] = React.useState(false);

  async function saveLink() {
    if (!user) return;
    setSaving(true);
    try {
      const trimmedUrl = url.trim();
      let effectiveTitle = title.trim();
      if (!effectiveTitle) {
        try {
          effectiveTitle = new URL(trimmedUrl).hostname;
        } catch {
          effectiveTitle = "";
        }
      }
      const result = await addLink(
        user.uid,
        { url: trimmedUrl, title: effectiveTitle, note: note.trim() },
        { source: "extension" },
      );
      if (result.status === "added") {
        toast.success(buildCaptureSaveMessage(isOnline));
      } else if (result.status === "duplicate") {
        toast.info(`Already saved: ${result.existing.title}`);
      } else if (result.status === "invalid") {
        toast.error(result.errors[0] || "Enter a valid http or https URL.");
      } else {
        toast.error("You have reached the 500-link limit.");
      }
    } catch {
      toast.error("Couldn't save this link.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-lg space-y-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Capture shared item</h1>
          <p className="text-sm text-muted-foreground">
            {extracted.url
              ? "Save the shared web link or turn it into a note."
              : "Shared text detected. Add a link URL to save to Links, or open Notes."}
          </p>
        </div>
        <div className="space-y-3 rounded-lg border border-border p-4">
          <Input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" aria-label="Shared URL" />
          <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Title (optional)" aria-label="Shared title" />
          <Textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Note (optional)" aria-label="Link note" />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void saveLink()} disabled={saving || !url.trim()}>
              {saving ? "Saving…" : "Save link"}
            </Button>
            <Button type="button" variant="outline" asChild><Link href="/playlists/import">Add a video</Link></Button>
            <Button type="button" variant="outline" asChild><Link href="/notes?new=1">Make a note</Link></Button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
