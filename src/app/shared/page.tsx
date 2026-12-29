"use client";

import { Page, PageHeader } from "@/components/layout/PageHeader";
import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AppTooltip } from "@/components/ui/tooltip";
import { useConfirm } from "@/components/ui/confirm-provider";
import { ShareDialog } from "@/components/share/ShareDialog";
import { SharedBadge } from "@/components/share/SharedBadge";
import { useMyShares } from "@/components/share/MySharesProvider";
import { cancelShare, listSharedWithMe, respond } from "@/lib/firestore/shares";
import { summarizeShareBadge } from "@/lib/shareSummary";
import type { ShareRecord, SharedWithMe } from "@/types";
import { Check, Clock3, ExternalLink, Inbox, ListVideo, NotebookPen, Send, Settings2, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { SharedNotesList } from "@/components/shared/SharedNotesList";
import { cn } from "@/lib/utils";

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export default function SharedPage() {
  return <RequireAuth><SharedContent /></RequireAuth>;
}

function SharedContent() {
  const { user } = useAuth();
  const { shares: ownedShares, loading: sharesLoading } = useMyShares();
  const confirm = useConfirm();
  const searchParams = useSearchParams();

  const receiveEmail = user?.emailVerified && user.email ? user.email : null;
  const [receivedReloadKey, setReceivedReloadKey] = React.useState(0);
  const [receivedResult, setReceivedResult] = React.useState<{
    key: string; items: SharedWithMe[]; error: string | null;
  } | null>(null);
  const receivedKey = receiveEmail ? `${receiveEmail}:${receivedReloadKey}` : "";
  const received = React.useMemo(
    () => (receiveEmail && receivedResult?.key === receivedKey ? receivedResult.items : []),
    [receiveEmail, receivedResult, receivedKey],
  );
  const receivedLoading = !!receiveEmail && receivedResult?.key !== receivedKey;
  const receivedError = receiveEmail && receivedResult?.key === receivedKey ? receivedResult.error : null;
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [responding, setResponding] = React.useState<{ key: string; status: "accepted" | "declined" } | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [manageShare, setManageShare] = React.useState<ShareRecord | null>(null);

  React.useEffect(() => {
    if (!receiveEmail) return;
    let active = true;
    const key = `${receiveEmail}:${receivedReloadKey}`;
    listSharedWithMe(receiveEmail)
      .then((items) => {
        if (active) setReceivedResult({ key, items, error: null });
      })
      .catch((error: unknown) => {
        if (active) {
          setReceivedResult({
            key,
            items: [],
            error: errorMessage(error, "Couldn't load items shared with you."),
          });
        }
      });
    return () => { active = false; };
  }, [receiveEmail, receivedReloadKey]);

  // One share document exists per shared item, so each entry is already one card.
  const sharedByMe = React.useMemo(
    () => ownedShares.filter((share) => summarizeShareBadge(share).shared),
    [ownedShares],
  );
  const accepted = React.useMemo(
    () => received.filter((item) => item.recipient.status === "accepted"),
    [received],
  );
  const pending = React.useMemo(
    () => received.filter((item) => item.recipient.status === "pending"),
    [received],
  );

  async function decide(item: SharedWithMe, status: "accepted" | "declined") {
    setActionError(null);
    const key = `respond:${item.share.id}:${item.recipient.email}`;
    setResponding({ key, status });
    try {
      await respond(item.share, status);
      setReceivedResult((current) => (
        current && current.key === receivedKey
          ? {
              ...current,
              items: current.items.map((entry) => (
                entry.share.id === item.share.id && entry.recipient.email === item.recipient.email
                  ? { ...entry, recipient: { ...entry.recipient, status } }
                  : entry
              )),
            }
          : current
      ));
      toast.success(status === "accepted" ? "Shared item accepted" : "Shared item declined");
    } catch (error: unknown) {
      setActionError(errorMessage(error, status === "accepted" ? "Couldn't accept this item. Try again." : "Couldn't decline this item. Try again."));
    } finally {
      setResponding(null);
    }
  }

  async function stopSharing(share: ShareRecord) {
    setActionError(null);
    const count = share.peopleCount || 0;
    const peopleText = `${count} ${count === 1 ? "person" : "people"}`;
    const linkText = share.linkEnabled ? "The link is on." : "The link is off.";
    const ok = await confirm({
      title: "Stop sharing?",
      description: `This stops sharing with ${peopleText}. ${linkText} Copies people already added to their own playlists stay with them.`,
      confirmLabel: "Stop sharing",
      tone: "danger",
    });
    if (!ok) return;
    const key = `stop:${share.id}`;
    setBusyKey(key);
    try {
      await cancelShare(share);
      toast.success("Sharing stopped");
    } catch (error: unknown) {
      setActionError(errorMessage(error, "Couldn't stop sharing. Try again."));
    } finally {
      setBusyKey(null);
    }
  }

  const requestedTab = searchParams.get("tab") ?? "";
  const initialTab = ["by-me", "to-me", "approval", "notes"].includes(requestedTab) ? requestedTab : "by-me";
  const shareTabs = [
    { value: "by-me", label: "Shared by me", count: sharedByMe.length as number | null, icon: Send },
    { value: "to-me", label: "Shared with me", count: accepted.length as number | null, icon: Inbox },
    { value: "approval", label: "Needs approval", count: pending.length as number | null, icon: Clock3 },
    { value: "notes", label: "Notes", count: null as number | null, icon: NotebookPen },
  ] as const;

  const errorAlert = actionError ? (
    <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      {actionError}
    </p>
  ) : null;

  const receivedErrorBlock = (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      <span className="min-w-0 flex-1">{receivedError}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => setReceivedReloadKey((key) => key + 1)}>
        Retry
      </Button>
    </div>
  );

  return (
    <AppShell>
      <Page width="content">
        <PageHeader title="Shared" info={<p>Playlists, videos and notes shared with you or by you.</p>} />

        <Tabs defaultValue={initialTab}>
          <TabsList className="flex w-full items-center gap-0.5 overflow-x-hidden sm:inline-flex sm:w-auto sm:justify-start">
            {shareTabs.map((tab) => {
              const Icon = tab.icon;
              const isApprovalAlert = tab.value === "approval" && (tab.count ?? 0) > 0;
              const fullTitle = tab.count !== null ? `${tab.label} (${tab.count})` : tab.label;
              return (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="group relative min-w-0 px-2 transition-[flex-grow,padding] duration-200 motion-reduce:transition-none data-[state=active]:flex-1 data-[state=active]:px-2.5 sm:flex-initial sm:px-2.5"
                >
                  <AppTooltip label={fullTitle} side="bottom">
                    <span className="inline-flex min-w-0 items-center justify-center gap-1.5">
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="sr-only min-w-0 truncate group-data-[state=active]:not-sr-only sm:not-sr-only">
                        {tab.label}
                      </span>
                      {tab.count !== null && (
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-1.5 py-0.5 text-xs font-medium leading-none tabular-nums",
                            isApprovalAlert
                              ? "bg-accent/25 text-accent-foreground dark:text-accent"
                              : "bg-background/70 text-muted-foreground group-data-[state=active]:bg-secondary group-data-[state=active]:text-foreground",
                          )}
                        >
                          {tab.count}
                        </span>
                      )}
                    </span>
                  </AppTooltip>
                  {isApprovalAlert && (
                    <span
                      aria-hidden="true"
                      className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent group-data-[state=active]:hidden sm:hidden"
                    />
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>

          <TabsContent value="by-me" className="space-y-3">
            {errorAlert}
            {sharesLoading ? (
              <LoadingGrid />
            ) : sharedByMe.length === 0 ? (
              <EmptyState text="Nothing shared yet. Use Share on a playlist or video to let someone else open it." />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {sharedByMe.map((share) => (
                  <OwnedShareCard
                    key={share.id}
                    share={share}
                    setShareDialogOpen={setManageShare}
                    onStop={() => void stopSharing(share)}
                    stopping={busyKey === `stop:${share.id}`}
                    busy={busyKey !== null}
                  />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="to-me" className="space-y-3">
            {errorAlert}
            {!receiveEmail ? (
              <VerifyEmailNotice />
            ) : receivedLoading ? (
              <LoadingGrid />
            ) : receivedError ? (
              receivedErrorBlock
            ) : accepted.length === 0 ? (
              <EmptyState text="Nothing here yet." />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {accepted.map((item) => (
                  <ReceivedShareCard key={item.share.id} item={item} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="approval" className="space-y-3">
            {errorAlert}
            {!receiveEmail ? (
              <VerifyEmailNotice />
            ) : receivedLoading ? (
              <LoadingGrid />
            ) : receivedError ? (
              receivedErrorBlock
            ) : pending.length === 0 ? (
              <EmptyState text="Nothing waiting for approval." />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {pending.map((item) => (
                  <ApprovalCard
                    key={item.share.id}
                    item={item}
                    onDecide={(status) => void decide(item, status)}
                    busy={busyKey !== null || responding !== null}
                    accepting={responding?.key === `respond:${item.share.id}:${item.recipient.email}` && responding.status === "accepted"}
                    declining={responding?.key === `respond:${item.share.id}:${item.recipient.email}` && responding.status === "declined"}
                  />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="notes">
            {user && <SharedNotesList uid={user.uid} email={receiveEmail} />}
          </TabsContent>
        </Tabs>
      </Page>

      <ShareDialog
        open={manageShare !== null}
        onOpenChange={(open) => { if (!open) setManageShare(null); }}
        item={manageShare ? { type: "share", share: manageShare } : null}
      />
    </AppShell>
  );
}

function LoadingGrid() {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{[1, 2, 3].map((item) => <Skeleton key={item} className="h-36 rounded-lg" />)}</div>;
}

function EmptyState({ text }: { text: string }) {
  return <p className="rounded-lg border border-dashed border-border py-16 text-center text-sm text-muted-foreground">{text}</p>;
}

function VerifyEmailNotice() {
  return (
    <p className="rounded-lg border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
      Verify your email address to see items shared with you.
    </p>
  );
}

function OwnedShareCard({
  share, setShareDialogOpen, onStop, stopping, busy,
}: {
  share: ShareRecord;
  setShareDialogOpen: (share: ShareRecord) => void;
  onStop: () => void;
  stopping: boolean;
  busy: boolean;
}) {
  return (
    <Card className="h-full">
      <CardContent className="flex h-full flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <ListVideo className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <p className="truncate font-medium">{share.title || "Untitled"}</p>
          </div>
          <SharedBadge share={share} onClick={() => setShareDialogOpen(share)} />
        </div>
        <p className="text-xs text-muted-foreground">
          {share.entityType === "playlist" ? "Playlist" : "Video"}
        </p>
        <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-3">
          <Button type="button" size="sm" variant="outline" onClick={() => setShareDialogOpen(share)}>
            <Settings2 className="h-3.5 w-3.5" /> Manage
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={onStop}
            disabled={busy}
            loading={stopping}
            loadingText="Stopping…"
          >
            <X className="h-3.5 w-3.5" /> Stop sharing
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ReceivedShareCard({ item }: { item: SharedWithMe }) {
  const { share } = item;
  return (
    <Card className="h-full">
      <CardContent className="flex h-full flex-col gap-3 p-4">
        <div className="flex min-w-0 items-center gap-2">
          <ListVideo className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="truncate font-medium">{share.title || "Untitled"}</p>
        </div>
        <div className="space-y-1 text-xs text-muted-foreground">
          <p className="flex items-center gap-1"><UserRound className="h-3.5 w-3.5" aria-hidden="true" /> From {share.ownerName || "the owner"}</p>
          <p>{share.entityType === "playlist" ? "Playlist" : "Video"}</p>
        </div>
        <div className="mt-auto border-t border-border pt-3">
          <Button size="sm" asChild>
            <Link href={`/share/${share.entityType}/${share.id}`}>
              <ExternalLink className="h-3.5 w-3.5" /> Open
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ApprovalCard({
  item, onDecide, busy, accepting, declining,
}: {
  item: SharedWithMe;
  onDecide: (status: "accepted" | "declined") => void;
  busy: boolean;
  accepting: boolean;
  declining: boolean;
}) {
  const { share } = item;
  return (
    <Card className="h-full">
      <CardContent className="flex h-full flex-col gap-3 p-4">
        <div className="flex min-w-0 items-center gap-2">
          <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="truncate font-medium">{share.title || "Untitled"}</p>
        </div>
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>From {share.ownerName || "the owner"}</p>
          <p>{share.entityType === "playlist" ? "Playlist" : "Video"}</p>
        </div>
        <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-3">
          <Button
            type="button"
            size="sm"
            onClick={() => onDecide("accepted")}
            disabled={busy}
            loading={accepting}
            loadingText="Accepting…"
          >
            <Check className="h-3.5 w-3.5" /> Accept
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onDecide("declined")}
            disabled={busy}
            loading={declining}
            loadingText="Declining…"
          >
            <X className="h-3.5 w-3.5" /> Decline
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
