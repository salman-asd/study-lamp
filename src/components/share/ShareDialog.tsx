"use client";

import * as React from "react";
import { AlertTriangle, Check, Copy, Link2, Share2, Trash2, UserPlus, Users, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/components/auth/AuthProvider";
import { useMyShares } from "@/components/share/MySharesProvider";
import { listAllCategories } from "@/lib/firestore/categoriesTags";
import { listPersonalVideos } from "@/lib/firestore/personalPlaylists";
import {
  addPerson, cancelShare, disableLink, enableLink, listShareRecipients, removePerson, setLinkExpiry,
  type ShareTarget,
} from "@/lib/firestore/shares";
import {
  getShareUrl, isShareLinkExpired, isShareLinkLive, isValidShareEmail, normalizeShareEmail,
  normalizeShareOwnerName, shareExpiryOptionFromDate, shareTimeToDate,
} from "@/lib/sharing";
import { SHARE_EXPIRY_OPTIONS } from "@/types";
import type {
  PersonalPlaylist, PersonalVideo, ShareEntityType, ShareExpiryOption, ShareRecipient,
  ShareRecord, VideoPlatform,
} from "@/types";
import { toast } from "sonner";

export interface ShareableVideo {
  id: string;
  playlistId: string;
  title: string;
  videoUrl: string;
  thumbnailUrl?: string;
  description?: string | null;
  categoryId?: string | null;
  platform?: VideoPlatform;
  durationSeconds?: number;
  ownerId?: string;
}

export type ShareDialogItem =
  | { type: "playlist"; playlist: PersonalPlaylist; videos?: PersonalVideo[] }
  | { type: "video"; video: ShareableVideo }
  | { type: "share"; share: ShareRecord };

const EXPIRY_LABELS: Record<ShareExpiryOption, string> = {
  never: "Never",
  "1h": "In 1 hour",
  "24h": "In 24 hours",
  "7d": "In 7 days",
  "30d": "In 30 days",
};

const STATUS_LABELS: Record<ShareRecipient["status"], string> = {
  pending: "Pending",
  accepted: "Accepted",
  declined: "Declined",
};

const STATUS_VARIANT: Record<ShareRecipient["status"], "secondary" | "success" | "outline"> = {
  pending: "secondary",
  accepted: "success",
  declined: "outline",
};

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function formatExpiryStatus(value: unknown): string {
  const date = shareTimeToDate(value);
  if (!date) return "Link never expires.";
  if (isShareLinkExpired({ linkExpiresAt: value })) return "Link has expired.";
  return `Link expires ${date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}.`;
}

/** Lazy-mounts the dialog body only while open so opening it never reads or writes. */
export function ShareDialog({
  open,
  onOpenChange,
  item,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: ShareDialogItem | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && item ? (
        <ShareDialogInner
          key={item.type === "playlist" ? `playlist:${item.playlist.id}` : item.type === "video" ? `video:${item.video.id}` : `share:${item.share.id}`}
          item={item}
          onClose={() => onOpenChange(false)}
        />
      ) : null}
    </Dialog>
  );
}

function ShareDialogInner({ item, onClose }: { item: ShareDialogItem; onClose: () => void }) {
  const { user } = useAuth();
  const { getShare, loading: sharesLoading } = useMyShares();

  const entityType: ShareEntityType = item.type === "share" ? item.share.entityType : item.type;
  const entityId = item.type === "share" ? item.share.entityId : item.type === "playlist" ? item.playlist.id : item.video.id;
  const providerShare = getShare(entityType, entityId);
  // A share-only item falls back to the passed record while the provider has
  // not loaded yet, but never after it loads: a cancelled share must vanish.
  const share = item.type === "share"
    ? (sharesLoading ? item.share : providerShare)
    : providerShare;

  const [playlistVideos, setPlaylistVideos] = React.useState<PersonalVideo[] | null>(
    item.type === "playlist" ? item.videos ?? null : null,
  );
  const [recipientsReloadKey, setRecipientsReloadKey] = React.useState(0);
  const [recipientsResult, setRecipientsResult] = React.useState<{
    key: string; recipients: ShareRecipient[]; error: string | null;
  } | null>(null);
  const recipientsKey = share?.id ? `${share.id}:${recipientsReloadKey}` : "";
  const recipients = share?.id && recipientsResult?.key === recipientsKey
    ? recipientsResult.recipients
    : [];
  const recipientsLoading = !!share?.id && recipientsResult?.key !== recipientsKey;
  const recipientsError = share?.id && recipientsResult?.key === recipientsKey
    ? recipientsResult.error
    : null;

  const [emailInput, setEmailInput] = React.useState("");
  const [addNotice, setAddNotice] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [peopleError, setPeopleError] = React.useState<string | null>(null);
  const [linkError, setLinkError] = React.useState<string | null>(null);
  const [stopError, setStopError] = React.useState<string | null>(null);
  const [copyNotice, setCopyNotice] = React.useState<string | null>(null);
  const [pendingRemoveEmail, setPendingRemoveEmail] = React.useState<string | null>(null);
  const [removeBusyMode, setRemoveBusyMode] = React.useState<"person" | "person-and-link" | null>(null);
  const [confirmStop, setConfirmStop] = React.useState(false);

  const mutationsDisabled = busy !== null || sharesLoading;
  const linkEnabled = !!share?.linkEnabled;
  const linkLive = !!share && isShareLinkLive(share);
  const linkExpired = linkEnabled && isShareLinkExpired(share ?? {});
  const peopleCount = share?.peopleCount ?? 0;
  const shareUrl = share ? getShareUrl(share.id, share.entityType) : "";

  const displayTitle = item.type === "playlist"
    ? item.playlist.title
    : item.type === "video"
      ? item.video.title
      : share?.title || item.share.title;

  // Drive videos can only be played by someone who can also open the Drive
  // file. Sharing here never changes Google Drive permissions.
  const hasDriveVideo = React.useMemo(() => {
    if (item.type === "video") return item.video.platform === "google_drive";
    if (item.type === "share") {
      if (item.share.entityType === "video") return item.share.platform === "google_drive";
      return (item.share.videos || []).some((video) => video.platform === "google_drive");
    }
    return (playlistVideos || item.videos || []).some((video) => video.platform === "google_drive");
  }, [item, playlistVideos]);

  // Load people with access only while the dialog is open and a share exists.
  React.useEffect(() => {
    if (!share?.id) return;
    let alive = true;
    const key = `${share.id}:${recipientsReloadKey}`;
    listShareRecipients(share.id)
      .then((list) => {
        if (alive) setRecipientsResult({ key, recipients: list, error: null });
      })
      .catch((error: unknown) => {
        if (alive) {
          setRecipientsResult({
            key,
            recipients: [],
            error: errorMessage(error, "Couldn't load people with access."),
          });
        }
      });
    return () => { alive = false; };
  }, [share?.id, recipientsReloadKey]);

  async function ensureVideos(): Promise<PersonalVideo[]> {
    if (item.type !== "playlist") return [];
    if (playlistVideos) return playlistVideos;
    const ownerId = item.playlist.ownerId || user?.uid || "";
    if (!ownerId) return [];
    const fetched = await listPersonalVideos(ownerId, item.playlist.id);
    setPlaylistVideos(fetched);
    return fetched;
  }

  async function resolveTarget(): Promise<ShareTarget> {
    const uid = user?.uid;
    if (!uid) throw new Error("Sign in to manage sharing.");
    const ownerName = normalizeShareOwnerName(user.displayName);
    if (item.type === "share") {
      if (!share) throw new Error("This item is no longer shared.");
      return {
        ownerUid: share.ownerUid,
        ownerName: normalizeShareOwnerName(share.ownerName || ownerName),
        ownerEmail: user.email,
        entityType: share.entityType,
        entityId: share.entityId,
        playlistId: share.playlistId,
        title: share.title,
        description: share.description ?? null,
        thumbnailUrl: share.thumbnailUrl ?? null,
        categoryName: share.categoryName ?? null,
        videoUrl: share.videoUrl ?? null,
        platform: share.platform ?? null,
        videos: share.videos ?? null,
      };
    }
    if (item.type === "video") {
      const video = item.video;
      const categories = video.categoryId ? await listAllCategories(uid).catch(() => []) : [];
      const categoryName = video.categoryId ? categories.find((category) => category.id === video.categoryId)?.name ?? null : null;
      return {
        ownerUid: uid,
        ownerName,
        ownerEmail: user.email,
        entityType: "video",
        entityId: video.id,
        playlistId: video.playlistId,
        title: video.title,
        description: video.description ?? null,
        thumbnailUrl: video.thumbnailUrl || null,
        categoryName,
        videoUrl: video.videoUrl,
        platform: video.platform ?? null,
        videos: null,
      };
    }
    const playlist = item.playlist;
    const videos = await ensureVideos();
    const needsCategories = !!playlist.categoryId || videos.some((video) => !!video.categoryId);
    const categories = needsCategories ? await listAllCategories(uid).catch(() => []) : [];
    const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
    return {
      ownerUid: uid,
      ownerName,
      ownerEmail: user.email,
      entityType: "playlist",
      entityId: playlist.id,
      playlistId: playlist.id,
      title: playlist.title,
      description: playlist.description ?? null,
      thumbnailUrl: playlist.summary?.covers?.[0] ?? null,
      categoryName: playlist.categoryId ? categoryNames.get(playlist.categoryId) ?? null : null,
      videoUrl: null,
      platform: null,
      videos: videos.map((video) => ({
        id: video.id,
        title: video.title,
        videoUrl: video.videoUrl,
        thumbnailUrl: video.thumbnailUrl || null,
        durationSeconds: video.durationSeconds ?? null,
        platform: video.platform,
        categoryName: video.categoryId ? categoryNames.get(video.categoryId) ?? null : null,
      })),
    };
  }

  async function handleAddPerson(event: React.FormEvent) {
    event.preventDefault();
    if (mutationsDisabled) return;
    setPeopleError(null);
    setAddNotice(false);
    const email = normalizeShareEmail(emailInput);
    if (!isValidShareEmail(email)) {
      setPeopleError("Enter a valid email address.");
      return;
    }
    const ownerEmail = normalizeShareEmail(user?.email || "");
    if (ownerEmail && ownerEmail === email) {
      setPeopleError("You can't share an item with yourself.");
      return;
    }
    if (recipients.some((recipient) => recipient.email === email)) {
      setPeopleError("That email is already on the list.");
      return;
    }
    if (peopleCount >= 20) {
      setPeopleError("You can share with at most 20 people.");
      return;
    }
    setBusy("add");
    try {
      const target = await resolveTarget();
      const updated = await addPerson(target, email);
      setRecipientsResult((current) => {
        if (!current || current.key !== recipientsKey) return current;
        if (current.recipients.some((recipient) => recipient.email === email)) return current;
        return {
          ...current,
          recipients: [...current.recipients, {
            id: email,
            email,
            ownerUid: updated.ownerUid,
            token: updated.id,
            entityType: updated.entityType,
            status: "pending",
            addedAt: null,
          }],
        };
      });
      setEmailInput("");
      setAddNotice(true);
      toast.success("Person added");
    } catch (error: unknown) {
      setPeopleError(errorMessage(error, "Couldn't add this person. Try again."));
    } finally {
      setBusy(null);
    }
  }

  async function handleRemovePerson(email: string, alsoTurnOffLink: boolean) {
    if (!share || mutationsDisabled) return;
    setPeopleError(null);
    setLinkError(null);
    setPendingRemoveEmail(null);
    setBusy("remove");
    setRemoveBusyMode(alsoTurnOffLink ? "person-and-link" : "person");
    let afterRemove: ShareRecord | null;
    try {
      afterRemove = await removePerson(share, email);
    } catch (error: unknown) {
      setPeopleError(errorMessage(error, "Couldn't remove this person. Try again."));
      setBusy(null);
      setRemoveBusyMode(null);
      return;
    }
    setRecipientsResult((current) => (
      current && current.key === recipientsKey
        ? { ...current, recipients: current.recipients.filter((recipient) => recipient.email !== email) }
        : current
    ));
    if (alsoTurnOffLink && afterRemove && isShareLinkLive(afterRemove)) {
      try {
        await disableLink(afterRemove);
      } catch (error: unknown) {
        setLinkError(`Removed ${email}, but the link could not be turned off. ${errorMessage(error, "Try turning the link off again.")}`);
        setBusy(null);
        setRemoveBusyMode(null);
        return;
      }
    }
    setBusy(null);
    setRemoveBusyMode(null);
  }

  async function handleLinkToggle(next: boolean) {
    if (mutationsDisabled) return;
    setLinkError(null);
    setCopyNotice(null);
    if (next) {
      setBusy("link-on");
      try {
        const target = await resolveTarget();
        await enableLink(target);
        toast.success("Link turned on");
      } catch (error: unknown) {
        setLinkError(errorMessage(error, "Couldn't turn the link on. Try again."));
      } finally {
        setBusy(null);
      }
      return;
    }
    if (!share) return;
    setBusy("link-off");
    try {
      await disableLink(share);
      toast.success("Link turned off");
    } catch (error: unknown) {
      setLinkError(errorMessage(error, "Couldn't turn the link off. Try again."));
    } finally {
      setBusy(null);
    }
  }

  async function handleCopyLink() {
    if (!shareUrl) return;
    setLinkError(null);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopyNotice("Link copied");
      toast.success("Share link copied");
    } catch {
      setCopyNotice(null);
      setLinkError("Couldn't copy the link. Select and copy it manually.");
    }
  }

  async function handleExpiryChange(value: ShareExpiryOption) {
    if (!share || mutationsDisabled) return;
    setLinkError(null);
    setBusy("expiry");
    try {
      await setLinkExpiry(share, value);
      toast.success(value === "never" ? "Link will no longer expire." : "Link expiry updated.");
    } catch (error: unknown) {
      setLinkError(errorMessage(error, "Couldn't change the link expiry. Try again."));
    } finally {
      setBusy(null);
    }
  }

  async function handleStopSharing() {
    if (!share || mutationsDisabled) return;
    setStopError(null);
    setBusy("stop");
    try {
      await cancelShare(share);
      toast.success("Sharing stopped");
      onClose();
    } catch (error: unknown) {
      setStopError(errorMessage(error, "Couldn't stop sharing. Try again."));
    } finally {
      setBusy(null);
    }
  }

  const stopPeopleCount = share?.peopleCount ?? 0;
  const stopPeopleText = `${stopPeopleCount} ${stopPeopleCount === 1 ? "person" : "people"}`;
  const stopLinkText = share?.linkEnabled ? "The link is on." : "The link is off.";

  const peopleDisabled = mutationsDisabled || recipientsLoading;
  const addDisabled = mutationsDisabled || !emailInput.trim();

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" /> Share
        </DialogTitle>
        <DialogDescription className="break-words">
          {displayTitle ? `Control who can open “${displayTitle}”.` : "Control who can open this item."}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-5">
        {hasDriveVideo && (
          <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Some videos are stored in Google Drive. People you share with also need access to the file in Google Drive. Sharing here never changes Google Drive permissions.
            </p>
          </div>
        )}

        {item.type === "share" && !sharesLoading && !share ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            This item is no longer shared.
          </p>
        ) : (
          <>
            <section className="space-y-3" aria-labelledby="share-people-heading">
              <div className="flex items-center justify-between gap-2">
                <h3 id="share-people-heading" className="flex items-center gap-1.5 text-sm font-medium">
                  <Users className="h-4 w-4" aria-hidden="true" /> People with access
                </h3>
                {share && peopleCount > 0 && (
                  <Badge variant="secondary">{peopleCount} {peopleCount === 1 ? "person" : "people"}</Badge>
                )}
              </div>

              {sharesLoading || (share && recipientsLoading) ? (
                <div className="space-y-2" aria-busy="true">
                  <Skeleton className="h-10 w-full rounded-md" />
                  <Skeleton className="h-10 w-3/4 rounded-md" />
                  <span className="sr-only">Loading people with access…</span>
                </div>
              ) : recipientsError ? (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  <span className="min-w-0 flex-1">{recipientsError}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => setRecipientsReloadKey((key) => key + 1)}>
                    Retry
                  </Button>
                </div>
              ) : recipients.length === 0 ? (
                <p className="text-sm text-muted-foreground">No one has been added yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {recipients.map((recipient) => {
                    const isConfirming = pendingRemoveEmail === recipient.email;
                    return (
                      <li key={recipient.id} className="rounded-md border border-border px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                            <span className="min-w-0 break-all text-sm font-medium">{recipient.email}</span>
                            <Badge variant={STATUS_VARIANT[recipient.status]}>{STATUS_LABELS[recipient.status]}</Badge>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            disabled={peopleDisabled}
                            aria-label={`Remove ${recipient.email}`}
                            onClick={() => {
                              setPeopleError(null);
                              if (linkLive) {
                                setPendingRemoveEmail(isConfirming ? null : recipient.email);
                              } else {
                                void handleRemovePerson(recipient.email, false);
                              }
                            }}
                          >
                            <X className="h-3.5 w-3.5" /> Remove
                          </Button>
                        </div>
                        {isConfirming && (
                          <div className="mt-2 space-y-2 rounded-md border border-border bg-muted/30 p-2.5 text-sm">
                            <p className="text-muted-foreground">
                              They can still open it with the link. Turn the link off as well?
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="destructive"
                                disabled={busy !== null}
                                loading={busy === "remove" && removeBusyMode === "person"}
                                loadingText="Removing…"
                                onClick={() => void handleRemovePerson(recipient.email, false)}
                              >
                                Remove person
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={busy !== null}
                                loading={busy === "remove" && removeBusyMode === "person-and-link"}
                                loadingText="Removing…"
                                onClick={() => void handleRemovePerson(recipient.email, true)}
                              >
                                Turn link off &amp; remove
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={busy !== null}
                                onClick={() => setPendingRemoveEmail(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {peopleError && (
                <p role="alert" className="text-sm text-destructive">{peopleError}</p>
              )}

              <form onSubmit={handleAddPerson} className="space-y-2">
                <Label htmlFor="share-add-email">Add by email</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="share-add-email"
                    type="email"
                    autoComplete="off"
                    value={emailInput}
                    onChange={(event) => { setEmailInput(event.target.value); setPeopleError(null); setAddNotice(false); }}
                    placeholder="person@example.com"
                    disabled={mutationsDisabled}
                    className="min-w-0 flex-1"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    className="shrink-0"
                    disabled={addDisabled || peopleDisabled}
                    loading={busy === "add"}
                    loadingText="Adding…"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Add person
                  </Button>
                </div>
                {addNotice && (
                  <p role="status" className="flex items-start gap-1.5 text-sm text-muted-foreground">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
                    No email is sent. They&apos;ll see it under Shared.
                  </p>
                )}
              </form>
            </section>

            <section className="space-y-3 rounded-lg border border-border p-3" aria-labelledby="share-link-heading">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 id="share-link-heading" className="flex items-center gap-1.5 text-sm font-medium">
                    <Link2 className="h-4 w-4" aria-hidden="true" /> Anyone with the link
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">We can&apos;t show who opens a link.</p>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="share-link-switch"
                    aria-label="Anyone with the link can open it"
                    checked={linkEnabled}
                    onCheckedChange={(checked) => void handleLinkToggle(checked)}
                    disabled={mutationsDisabled}
                  />
                  <Label htmlFor="share-link-switch" className="whitespace-nowrap text-sm">
                    {linkEnabled ? "On" : "Off"}
                  </Label>
                </div>
              </div>

              {linkEnabled && share && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="share-link-url" className="text-xs text-muted-foreground">Share link</Label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        id="share-link-url"
                        value={shareUrl}
                        readOnly
                        onFocus={(event) => event.currentTarget.select()}
                        className="min-w-0 flex-1 text-xs"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="shrink-0"
                        disabled={mutationsDisabled || !shareUrl}
                        onClick={() => void handleCopyLink()}
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </Button>
                    </div>
                    {copyNotice && <p role="status" className="text-xs text-muted-foreground">{copyNotice}</p>}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="share-link-expiry" className="text-xs text-muted-foreground">Expires</Label>
                    <Select
                      value={shareExpiryOptionFromDate(share.linkExpiresAt)}
                      onValueChange={(value) => void handleExpiryChange(value as ShareExpiryOption)}
                      disabled={mutationsDisabled}
                    >
                      <SelectTrigger id="share-link-expiry" aria-label="Link expiry">
                        <SelectValue placeholder="Expires" />
                      </SelectTrigger>
                      <SelectContent>
                        {SHARE_EXPIRY_OPTIONS.map((option) => (
                          <SelectItem key={option} value={option}>{EXPIRY_LABELS[option]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      {formatExpiryStatus(share.linkExpiresAt)}
                    </p>
                  </div>
                </>
              )}

              {linkExpired && (
                <p className="text-xs text-muted-foreground">The link has expired. Turn it off or pick a new expiry to make it work again.</p>
              )}

              {linkError && (
                <p role="alert" className="text-sm text-destructive">{linkError}</p>
              )}
            </section>

            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-xs text-muted-foreground">
                Copies someone already added to their own playlists stay with them, even if you stop sharing.
              </p>
              {confirmStop ? (
                <div role="alertdialog" aria-label="Confirm stop sharing" className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3">
                  <p className="text-sm font-medium">Stop sharing?</p>
                  <p className="text-xs text-muted-foreground">
                    This stops sharing with {stopPeopleText}. {stopLinkText} Copies people already added to their own playlists stay with them.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      autoFocus
                      disabled={busy !== null}
                      onClick={() => setConfirmStop(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={mutationsDisabled || !share}
                      loading={busy === "stop"}
                      loadingText="Stopping…"
                      onClick={() => void handleStopSharing()}
                    >
                      Stop sharing
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="destructive"
                  className="w-full sm:w-auto"
                  disabled={mutationsDisabled || !share}
                  onClick={() => { setStopError(null); setConfirmStop(true); }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Stop sharing (all)
                </Button>
              )}
              {stopError && (
                <p role="alert" className="text-sm text-destructive">{stopError}</p>
              )}
            </div>
          </>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Close</Button>
      </DialogFooter>
    </DialogContent>
  );
}
