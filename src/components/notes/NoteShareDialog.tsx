"use client";

import * as React from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { publishNoteShare, revokeNoteShare, updateNoteShare, noteShareUrl } from "@/lib/notes/noteShares";

export function NoteShareDialog({
  open,
  onOpenChange,
  uid,
  pageId,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uid: string;
  pageId: string;
  title: string;
}) {
  const [working, setWorking] = React.useState(false);
  const [linkEnabled, setLinkEnabled] = React.useState(true);
  const [recipientEmail, setRecipientEmail] = React.useState("");
  const [recipients, setRecipients] = React.useState<string[]>([]);
  const [shareId, setShareId] = React.useState<string | null>(null);
  const [key, setKey] = React.useState<string | null>(null);

  async function publish() {
    setWorking(true);
    try {
      const result = await publishNoteShare(uid, pageId, {
        shareId: shareId ?? undefined,
        key: key ?? undefined,
        linkEnabled,
        recipientEmails: recipients,
      });
      setShareId(result.shareId);
      setKey(result.key);
      toast.success("Shared copy published");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't publish this note.");
    } finally {
      setWorking(false);
    }
  }

  async function copyLink() {
    if (!shareId || !key) return;
    await navigator.clipboard.writeText(noteShareUrl(shareId, key));
    toast.success("Share link copied");
  }

  async function stopSharing() {
    if (!shareId) return;
    setWorking(true);
    try {
      await revokeNoteShare(shareId);
      toast.success("Sharing stopped");
    } catch {
      toast.error("Couldn't stop sharing.");
    } finally {
      setWorking(false);
    }
  }

  async function addRecipient() {
    const email = recipientEmail.trim().toLowerCase();
    if (!email || recipients.includes(email) || recipients.length >= 20) return;
    const next = [...recipients, email];
    setRecipients(next);
    setRecipientEmail("");
    if (shareId) await updateNoteShare(shareId, { recipientEmails: next });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share “{title}”</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <Label htmlFor="note-share-link">Anyone with the link</Label>
              <p className="text-xs text-muted-foreground">A read-only snapshot. Updates are not live.</p>
            </div>
            <Switch id="note-share-link" checked={linkEnabled} onCheckedChange={setLinkEnabled} disabled={working} />
          </div>
          <div className="space-y-2">
            <Label>Share with users</Label>
            <div className="flex gap-2">
              <Input type="email" value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} placeholder="student@example.com" />
              <Button type="button" variant="secondary" onClick={addRecipient} disabled={!recipientEmail.trim() || recipients.length >= 20}>Add</Button>
            </div>
            {recipients.length > 0 && <p className="text-xs text-muted-foreground">{recipients.join(", ")}</p>}
          </div>
          {shareId && key && (
            <div className="space-y-2">
              <Label>Link</Label>
              <Input value={noteShareUrl(shareId, key)} readOnly />
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Subpages are not included. The share is encrypted and limited to about 700 KB.
          </p>
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          {shareId && <Button type="button" variant="destructive" onClick={stopSharing} disabled={working}>Stop sharing</Button>}
          {shareId && key && <Button type="button" variant="outline" onClick={copyLink}>Copy link</Button>}
          <Button type="button" onClick={publish} disabled={working}>{shareId ? "Update shared copy" : "Publish share"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
