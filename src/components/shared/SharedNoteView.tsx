"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EditorContent, useEditor } from "@tiptap/react";
import { toast } from "sonner";
import { ArrowLeft, Download } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { createNoteExtensions } from "@/lib/notes/editorExtensions";
import { TouchLinkBar } from "@/components/notes/TouchLinkBar";
import {
  decryptNoteShare,
  getNoteShare,
  isNoteShareActive,
  readNoteShareKey,
  saveSharedNoteCopy,
  shareKeyFromHash,
} from "@/lib/notes/noteShares";

type State =
  | { kind: "loading" }
  | { kind: "ready"; title: string; content: unknown }
  | { kind: "error"; message: string };

const UNAVAILABLE = "The link may be stopped, expired or mistyped.";

function ReadOnlyNote({ content }: { content: unknown }) {
  const extensions = React.useMemo(() => createNoteExtensions(), []);
  const editor = useEditor({
    extensions,
    content: content as never,
    editable: false,
    immediatelyRender: false,
    editorProps: { attributes: { class: "note-content focus:outline-none" } },
  });
  return (
    <>
      <EditorContent editor={editor} />
      <TouchLinkBar editor={editor} editable={false} />
    </>
  );
}

/** Adds a page-level meta tag while the shared note is shown. */
function useMeta(name: string, content: string) {
  React.useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = name;
    meta.content = content;
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [name, content]);
}

/** The public, read-only page of a shared note. Works signed out; no app sidebar. */
export function SharedNoteView({ shareId }: { shareId: string }) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [state, setState] = React.useState<State>({ kind: "loading" });
  const [saving, setSaving] = React.useState(false);
  useMeta("robots", "noindex,nofollow");
  useMeta("referrer", "no-referrer");

  React.useEffect(() => {
    if (authLoading) return;
    let alive = true;
    const signedOutHint = user ? UNAVAILABLE : `${UNAVAILABLE} If you were invited by email, sign in with that address.`;
    const fail = (message: string) => {
      if (alive) setState({ kind: "error", message });
    };
    void (async () => {
      try {
        const share = await getNoteShare(shareId);
        if (!share || !isNoteShareActive(share) || !share.bodyCipher) return fail(signedOutHint);
        const key = shareKeyFromHash(window.location.hash) ?? (user ? await readNoteShareKey(shareId) : null);
        if (!key) return fail("This link is missing its key. Ask the sender for the full link.");
        const view = await decryptNoteShare(share, key);
        if (alive) setState({ kind: "ready", ...view });
      } catch {
        fail(signedOutHint);
      }
    })();
    return () => {
      alive = false;
    };
  }, [shareId, user, authLoading]);

  const saveCopy = async () => {
    if (!user || state.kind !== "ready") return;
    setSaving(true);
    try {
      const pageId = await saveSharedNoteCopy(user.uid, state.title, state.content);
      toast.success("Saved a copy to your notes");
      router.push(`/notes/${pageId}`);
    } catch {
      toast.error("Couldn't save a copy.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto max-w-4xl space-y-4">
        {user && (
          <Button variant="ghost" size="sm" asChild>
            <Link href="/shared"><ArrowLeft /> Shared</Link>
          </Button>
        )}
        {state.kind === "loading" ? (
          <Skeleton className="h-64 w-full rounded-lg" />
        ) : state.kind === "error" ? (
          <div className="rounded-lg border border-dashed p-10 text-center">
            <h1 className="font-display text-2xl font-semibold">This shared note is unavailable</h1>
            <p className="mt-2 text-sm text-muted-foreground">{state.message}</p>
            {!user && (
              <Button className="mt-4" asChild><Link href="/login">Sign in</Link></Button>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <Badge variant="secondary">Read-only shared note</Badge>
              {user && (
                <Button onClick={() => void saveCopy()} disabled={saving}>
                  <Download /> {saving ? "Saving…" : "Save a copy to my notes"}
                </Button>
              )}
            </div>
            <Card className="p-5 sm:p-8">
              <article className="space-y-5">
                <h1 className="font-display text-3xl font-semibold">{state.title}</h1>
                <ReadOnlyNote content={state.content} />
              </article>
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
