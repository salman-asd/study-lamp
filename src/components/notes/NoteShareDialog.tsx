"use client";

import * as React from "react";
import { toast } from "sonner";
import { Copy, Loader2, Mail, Share2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useConfirm } from "@/components/ui/confirm-provider";
import { getConnectivityState } from "@/lib/offline/connectivity";
import { computeExpiresAt, shareExpiryOptionFromDate } from "@/lib/sharing";
import type { ShareExpiryOption } from "@/types";
import {
  currentNoteDigest,
  findNoteShare,
  isShareEmail,
  NOTE_SHARE_MAX_EMAILS,
  noteShareUrl,
  publishNoteShare,
  revokeNoteShare,
  updateNoteShare,
  type NoteShareSettings,
  type OwnNoteShare,
} from "@/lib/notes/noteShares";

const EXPIRY_LABELS: Record<ShareExpiryOption, string> = {
  never: "Never",
  "1h": "1 hour",
  "24h": "24 hours",
  "7d": "7 days",
  "30d": "30 days",
};

const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

export function NoteShareDialog({
  open,
  onOpenChange,
  uid,
  pageId,
  title,
  onBeforePublish,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uid: string;
  pageId: string;
  title: string;
  /** Saves what is in the editor; false when it could not be saved. */
  onBeforePublish: () => Promise<boolean>;
}) {
  const confirm = useConfirm();
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [working, setWorking] = React.useState(false);
  const [share, setShare] = React.useState<OwnNoteShare | null>(null);
  const [unpublished, setUnpublished] = React.useState(false);
  const [linkEnabled, setLinkEnabled] = React.useState(true);
  const [recipients, setRecipients] = React.useState<string[]>([]);
  const [recipientEmail, setRecipientEmail] = React.useState("");
  const [expiry, setExpiry] = React.useState<ShareExpiryOption>("never");
  const [expiresAt, setExpiresAt] = React.useState<Date | null>(null);

  const load = React.useCallback(async () => {
    setLoadError(null);
    try {
      if (getConnectivityState() !== "online") throw new Error("Sharing needs an internet connection.");
      const found = await findNoteShare(uid, pageId);
      const stored = found?.record.expiresAt as { toDate?: () => Date } | null | undefined;
      const storedExpiry = stored?.toDate?.() ?? null;
      setShare(found);
      setLinkEnabled(found?.record.linkEnabled ?? true);
      setRecipients(found?.record.recipientEmails ?? []);
      setExpiresAt(storedExpiry);
      setExpiry(shareExpiryOptionFromDate(storedExpiry));
      setUnpublished(found ? (await currentNoteDigest(uid, pageId).catch(() => found.digest)) !== found.digest : false);
    } catch (error) {
      setLoadError(messageOf(error, "Couldn't load sharing for this note."));
    } finally {
      setLoading(false);
    }
  }, [uid, pageId]);

  React.useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reload every time the dialog opens
    setLoading(true);
    void load();
  }, [open, load]);

  const run = async (action: () => Promise<void>, fallback: string) => {
    setWorking(true);
    try {
      await action();
    } catch (error) {
      toast.error(messageOf(error, fallback));
    } finally {
      setWorking(false);
    }
  };

  /** Settings of an existing share apply at once; before publishing they are only local. */
  const change = (patch: Partial<NoteShareSettings>, apply: () => void) =>
    run(async () => {
      if (share) await updateNoteShare(share.record.id, patch);
      apply();
    }, "Couldn't change the sharing settings.");

  const publish = () =>
    run(async () => {
      if (getConnectivityState() !== "online") throw new Error("Sharing needs an internet connection.");
      if (!(await onBeforePublish())) throw new Error("Save the note first, then share it.");
      await publishNoteShare(uid, pageId, { linkEnabled, recipientEmails: recipients, expiresAt }, share);
      await load();
      toast.success(share ? "Shared copy updated" : "Note shared");
    }, "Couldn't publish this note.");

  const stopSharing = async () => {
    if (!share) return;
    const ok = await confirm({
      title: "Stop sharing?",
      description: "The link stops working and the shared copy is deleted. Copies people already saved stay with them.",
      confirmLabel: "Stop sharing",
      tone: "danger",
    });
    if (!ok) return;
    await run(async () => {
      await revokeNoteShare(share.record.id);
      await load();
      toast.success("Sharing stopped");
    }, "Couldn't stop sharing.");
  };

  const addRecipient = () => {
    const email = recipientEmail.trim().toLowerCase();
    if (!email) return;
    if (!isShareEmail(email)) {
      toast.error("Enter a valid email address");
      return;
    }
    if (recipients.includes(email) || recipients.length >= NOTE_SHARE_MAX_EMAILS) return;
    const next = [...recipients, email];
    void change({ recipientEmails: next }, () => {
      setRecipients(next);
      setRecipientEmail("");
    });
  };

  const removeRecipient = (email: string) => {
    const next = recipients.filter((item) => item !== email);
    void change({ recipientEmails: next }, () => setRecipients(next));
  };

  const url = open && share ? noteShareUrl(share.record.id, share.key) : "";
  const canDeviceShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const mailto = url
    ? `mailto:${recipients.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(`Shared note: ${title}`)}&body=${encodeURIComponent(`I shared a note with you:\n${url}`)}`
    : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share “{title}”</DialogTitle>
          <DialogDescription>
            A read-only, encrypted copy. It changes only when you update it. Subpages are not included, and very large
            notes (over about 700 KB stored) cannot be shared.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" /></div>
        ) : loadError ? (
          <div className="space-y-2 py-2 text-sm">
            <p className="text-destructive">{loadError}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => { setLoading(true); void load(); }}>Retry</Button>
          </div>
        ) : (
          <div className="space-y-4">
            {unpublished && <Badge variant="outline">Changes not published</Badge>}

            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <div>
                <Label htmlFor="note-share-link">Anyone with the link</Label>
                <p className="text-xs text-muted-foreground">No account needed.</p>
              </div>
              <Switch
                id="note-share-link"
                checked={linkEnabled}
                disabled={working}
                onCheckedChange={(next) => void change({ linkEnabled: next }, () => setLinkEnabled(next))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="note-share-email">Invite by email</Label>
              <div className="flex gap-2">
                <Input
                  id="note-share-email"
                  type="email"
                  value={recipientEmail}
                  onChange={(event) => setRecipientEmail(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addRecipient();
                    }
                  }}
                  placeholder="student@example.com"
                />
                <Button type="button" variant="secondary" onClick={addRecipient} disabled={working || !recipientEmail.trim()}>Add</Button>
              </div>
              {recipients.length > 0 && (
                <ul className="flex flex-wrap gap-1.5">
                  {recipients.map((email) => (
                    <li key={email} className="flex items-center gap-1 rounded-md border px-2 py-1 text-xs">
                      {email}
                      <button type="button" className="cursor-pointer" aria-label={`Remove ${email}`} disabled={working} onClick={() => removeRecipient(email)}>
                        <X className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                Invited people find it under Shared after signing in with that email.
              </p>
            </div>

            <div className="flex items-center justify-between gap-3">
              <Label>Expires</Label>
              <Select
                value={expiry}
                disabled={working}
                onValueChange={(value) => {
                  const option = value as ShareExpiryOption;
                  const next = computeExpiresAt(option);
                  void change({ expiresAt: next }, () => {
                    setExpiry(option);
                    setExpiresAt(next);
                  });
                }}
              >
                <SelectTrigger className="w-36" aria-label="Expires"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(EXPIRY_LABELS) as ShareExpiryOption[]).map((option) => (
                    <SelectItem key={option} value={option}>{EXPIRY_LABELS[option]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {expiresAt && <p className="text-right text-xs text-muted-foreground">Until {expiresAt.toLocaleString()}</p>}

            {url && (
              <div className="space-y-2">
                <Label htmlFor="note-share-url">Link</Label>
                <Input id="note-share-url" value={url} readOnly onFocus={(event) => event.target.select()} />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void navigator.clipboard.writeText(url)
                      .then(() => toast.success("Share link copied"))
                      .catch(() => toast.error("Couldn't copy. Select the link and copy it."))}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy link
                  </Button>
                  {canDeviceShare && (
                    <Button type="button" variant="outline" size="sm" onClick={() => void navigator.share({ title, url }).catch(() => {})}>
                      <Share2 className="h-3.5 w-3.5" /> Share
                    </Button>
                  )}
                  <Button variant="outline" size="sm" asChild>
                    <a href={mailto}><Mail className="h-3.5 w-3.5" /> Email it</a>
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          {share ? (
            <Button type="button" variant="destructive" onClick={() => void stopSharing()} disabled={working || loading}>Stop sharing</Button>
          ) : <span />}
          <Button type="button" onClick={() => void publish()} disabled={working || loading || Boolean(loadError)}>
            {working ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {share ? "Update shared copy" : "Publish share"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
