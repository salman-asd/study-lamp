"use client";

import { Page, PageHeader } from "@/components/layout/PageHeader";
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
import { listBookmarkFolders } from "@/lib/firestore/categoriesTags";
import { buildCaptureSaveMessage, extractSharedLinkPayload, parseTagList } from "@/lib/links";
import { useConnectivity } from "@/hooks/useConnectivity";
import { CategoryPicker } from "@/components/saved/CategoryPicker";
import type { Category } from "@/types";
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
  const [categoryId, setCategoryId] = React.useState<string | null>(null);
  const [tagsText, setTagsText] = React.useState("");
  const [categoryData, setCategoryData] = React.useState<{ uid: string; items: Category[] } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const uid = user?.uid;
  const categories = categoryData?.uid === uid ? categoryData?.items ?? [] : [];

  const refreshCategories = React.useCallback(async () => {
    if (!uid) return;
    try {
      const items = await listBookmarkFolders(uid);
      setCategoryData({ uid, items });
    } catch {
      // Categories are optional on capture; saving the link still works.
    }
  }, [uid]);

  React.useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    listBookmarkFolders(uid)
      .then((items) => {
        if (!cancelled) setCategoryData({ uid, items });
      })
      .catch(() => {
        // Categories are optional on capture; saving the link still works.
      });
    return () => {
      cancelled = true;
    };
  }, [uid]);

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
        {
          url: trimmedUrl,
          title: effectiveTitle,
          note: note.trim(),
          categoryId: categoryId ?? "",
          tags: parseTagList(tagsText),
        },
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
      <Page width="narrow">
        <PageHeader
          title="Capture shared item"
          info={<p>{extracted.url ? "Save the shared web link or turn it into a note." : "Shared text detected. Add a link URL to save to Links, or open Notes."}</p>}
        />
        <div className="space-y-3 rounded-lg border border-border p-4">
          <Input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" aria-label="Shared URL" />
          <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Title (optional)" aria-label="Shared title" />
          <Textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Note (optional)" aria-label="Link note" />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <span className="text-sm font-medium">Folder</span>
              <CategoryPicker
                userId={uid}
                categories={categories}
                categoryId={categoryId}
                onChange={setCategoryId}
                onCategoriesRefresh={refreshCategories}
                label="Folder"
                placeholder="Choose a folder"
              />
            </div>
            <label className="block min-w-0 space-y-1 text-sm">
              <span className="font-medium">Tags</span>
              <Input
                value={tagsText}
                onChange={(event) => setTagsText(event.target.value)}
                placeholder="Up to 5, comma separated"
                aria-label="Link tags"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void saveLink()} disabled={saving || !url.trim()}>
              {saving ? "Saving…" : "Save link"}
            </Button>
            <Button type="button" variant="outline" asChild><Link href="/playlists/import">Add a video</Link></Button>
            <Button type="button" variant="outline" asChild><Link href="/notes?new=1">Make a note</Link></Button>
          </div>
        </div>
      </Page>
    </AppShell>
  );
}
