"use client";

import * as React from "react";
import { toast } from "sonner";
import { ExternalLink, FileText, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirm } from "@/components/ui/confirm-provider";
import {
  decryptNoteShare,
  isNoteShareActive,
  listNoteSharesForEmail,
  listOwnNoteShares,
  noteShareUrl,
  readNoteShareKey,
  revokeNoteShare,
  type NoteShareRecord,
} from "@/lib/notes/noteShares";

interface Item {
  id: string;
  title: string;
  url: string;
  active: boolean;
  detail: string;
}

async function toItem(record: NoteShareRecord, key: string | null, detail: string): Promise<Item | null> {
  if (!key) return null;
  try {
    const { title } = await decryptNoteShare(record, key);
    return { id: record.id, title, url: noteShareUrl(record.id, key), active: isNoteShareActive(record), detail };
  } catch {
    return null;
  }
}

const present = (items: Array<Item | null>) => items.filter((item): item is Item => item !== null);

/** Notes shared with you and by you, shown on the Shared page. */
export function SharedNotesList({ uid, email }: { uid: string; email: string | null }) {
  const confirm = useConfirm();
  const [data, setData] = React.useState<{ received: Item[]; owned: Item[] } | null>(null);
  const [failed, setFailed] = React.useState(false);

  const load = React.useCallback(async () => {
    const [received, owned] = await Promise.allSettled([
      email
        ? listNoteSharesForEmail(email).then(async (records) => present(await Promise.all(
          records
            .filter((record) => record.ownerUid !== uid)
            .map(async (record) => toItem(record, await readNoteShareKey(record.id), "Shared with you")),
        )))
        : Promise.resolve([]),
      listOwnNoteShares(uid).then(async (shares) => present(await Promise.all(
        shares.map((share) => toItem(
          share.record,
          share.key,
          [
            share.record.linkEnabled ? "Anyone with the link" : "Invited people only",
            share.record.recipientEmails.length ? `${share.record.recipientEmails.length} invited` : "",
          ].filter(Boolean).join(" · "),
        )),
      ))),
    ]);
    setFailed(received.status === "rejected" || owned.status === "rejected");
    setData({
      received: received.status === "fulfilled" ? received.value : [],
      owned: owned.status === "fulfilled" ? owned.value : [],
    });
  }, [uid, email]);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state after awaiting
    void load();
  }, [load]);

  const stop = async (item: Item) => {
    const ok = await confirm({
      title: "Stop sharing?",
      description: `The link to “${item.title}” stops working and the shared copy is deleted.`,
      confirmLabel: "Stop sharing",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await revokeNoteShare(item.id);
      toast.success("Sharing stopped");
      await load();
    } catch {
      toast.error("Couldn't stop sharing.");
    }
  };

  if (!data) return <Skeleton className="h-36 w-full rounded-lg" />;

  const section = (heading: string, items: Item[], owned: boolean) => (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">{heading}</h2>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border py-8 text-center text-sm text-muted-foreground">Nothing here yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <Card key={item.id}>
              <CardContent className="flex h-full flex-col gap-3 p-4">
                <div className="flex min-w-0 items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <p className="truncate font-medium">{item.title}</p>
                  {!item.active && <Badge variant="outline">Expired</Badge>}
                </div>
                <p className="text-xs text-muted-foreground">{item.detail}</p>
                <div className="mt-auto flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" asChild>
                    <a href={item.url}><ExternalLink /> Open</a>
                  </Button>
                  {owned && (
                    <Button size="sm" variant="destructive" onClick={() => void stop(item)}><X /> Stop sharing</Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-5">
      {failed && <p className="text-sm text-destructive">Some shared notes couldn&apos;t be loaded. Check your connection and reload.</p>}
      {section("Shared with me", data.received, false)}
      {section("Shared by me", data.owned, true)}
    </div>
  );
}
