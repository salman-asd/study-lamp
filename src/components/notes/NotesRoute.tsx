"use client";

import * as React from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { redirect } from "next/navigation";
import { NotesProvider } from "./notesStore";
import { NotesWorkspace } from "./NotesWorkspace";
import { AppShell } from "@/components/layout/AppShell";

/** Shared shell for /notes and /notes/[pageId]; both routes use the same workspace inside the app shell (sidebar + header). */
export function NotesRoute({ initialPageId = null }: { initialPageId?: string | null }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <AppShell flush>
        <div className="flex h-full items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      </AppShell>
    );
  }

  if (!user) {
    redirect("/auth");
  }

  return (
    <AppShell flush>
      <NotesProvider uid={user.uid} initialPageId={initialPageId}>
        <NotesWorkspace uid={user.uid} />
      </NotesProvider>
    </AppShell>
  );
}
