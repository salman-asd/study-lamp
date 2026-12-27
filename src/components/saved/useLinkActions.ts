"use client";

import * as React from "react";
import { toast } from "sonner";
import { Timestamp } from "@/lib/firestore/instrumented";
import { useConfirm } from "@/components/ui/confirm-provider";
import {
  removeLink, removeLinksInBatches, restoreLink, updateLink, updateLinksInBatches,
  type LinkUpdate,
} from "@/lib/firestore/links";
import { MAX_TAGS, planTagAddition } from "@/lib/links";
import type { Category, LinkBookmark } from "@/types";

interface UseLinkActionsOptions {
  uid: string | undefined;
  links: LinkBookmark[];
  categories: Category[];
  selected: Set<string>;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
  onLinksChange: (updater: (prev: LinkBookmark[]) => LinkBookmark[]) => void;
}

/**
 * All saved-link mutations in one place: delete with undo (restoring the same
 * id and every field, B5), bulk category, bulk tag with a skipped count (B6),
 * bulk delete with confirmation and failure-only rollback (B4), roadmap step
 * linking and copy-to-clipboard.
 */
export function useLinkActions({
  uid, links, categories, selected, setSelected, onLinksChange,
}: UseLinkActionsOptions) {
  const confirm = useConfirm();
  const [busy, setBusy] = React.useState(false);

  async function updateLinkFields(id: string, patch: LinkUpdate) {
    if (!uid) return;
    await updateLink(uid, id, patch);
  }

  async function handleDelete(link: LinkBookmark) {
    if (!uid) return;
    const index = links.findIndex((item) => item.id === link.id);
    const removeLocal = (id: string) => onLinksChange((prev) => prev.filter((item) => item.id !== id));
    removeLocal(link.id);
    setSelected((current) => {
      if (!current.has(link.id)) return current;
      const next = new Set(current);
      next.delete(link.id);
      return next;
    });
    try {
      await removeLink(uid, link.id);
    } catch {
      // Roll back the optimistic removal at its original position.
      onLinksChange((prev) => {
        if (prev.some((item) => item.id === link.id)) return prev;
        const at = index < 0 ? 0 : Math.min(index, prev.length);
        return [...prev.slice(0, at), link, ...prev.slice(at)];
      });
      toast.error("Couldn't delete this link.");
      return;
    }
    toast("Link deleted", {
      action: {
        label: "Undo",
        onClick: () => {
          void (async () => {
            try {
              const restored = await restoreLink(uid, link);
              onLinksChange((prev) => {
                if (prev.some((item) => item.id === restored.id)) return prev;
                const at = index < 0 ? 0 : Math.min(index, prev.length);
                return [...prev.slice(0, at), restored, ...prev.slice(at)];
              });
            } catch {
              toast.error("Couldn't restore this link.");
            }
          })();
        },
      },
    });
  }

  async function handleMoveToCategory(ids: string[], categoryId: string | null, options?: { clearSelection?: boolean }) {
    if (!uid || ids.length === 0) return;
    const targetIds = new Set(ids);
    const previous = new Map(links.map((link) => [link.id, link.categoryId ?? null]));
    const label = categoryId ? categories.find((category) => category.id === categoryId)?.name : null;
    setBusy(true);
    onLinksChange((prev) => prev.map((link) => (targetIds.has(link.id) ? { ...link, categoryId } : link)));
    try {
      await updateLinksInBatches(uid, ids.map((id) => ({ id, patch: { categoryId } })));
      toast.success(label ? `Moved to "${label}"` : "Removed from category");
      if (options?.clearSelection !== false) setSelected(new Set());
    } catch {
      onLinksChange((prev) => prev.map((link) => (
        targetIds.has(link.id) && previous.has(link.id) ? { ...link, categoryId: previous.get(link.id) } : link
      )));
      toast.error("Couldn't move those links.");
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkTag(rawTag: string) {
    const tag = rawTag.trim().replace(/^#/, "").slice(0, 30);
    if (!uid || !tag || selected.size === 0) return;
    const ids = Array.from(selected);
    const updates: Array<{ id: string; patch: LinkUpdate }> = [];
    const nextTagsById = new Map<string, string[]>();
    let skipped = 0;
    let unchanged = 0;
    for (const id of ids) {
      const link = links.find((item) => item.id === id);
      if (!link) continue;
      const plan = planTagAddition(link.tags, tag);
      if (plan.skipped) {
        skipped += 1;
        continue;
      }
      if (!plan.added) {
        unchanged += 1;
        continue;
      }
      nextTagsById.set(id, plan.tags);
      updates.push({ id, patch: { tags: plan.tags } });
    }
    if (updates.length === 0) {
      if (skipped > 0) {
        toast.warning(`Nothing tagged: ${skipped} link${skipped === 1 ? " already has" : "s already have"} ${MAX_TAGS} tags.`);
      } else if (unchanged > 0) {
        toast.info(`Selected links already have "${tag}".`);
      }
      return;
    }
    setBusy(true);
    try {
      await updateLinksInBatches(uid, updates);
      onLinksChange((prev) => prev.map((item) => {
        const nextTags = nextTagsById.get(item.id);
        return nextTags ? { ...item, tags: nextTags } : item;
      }));
      const notes: string[] = [];
      if (skipped > 0) notes.push(`${skipped} skipped (already ${MAX_TAGS} tags)`);
      if (unchanged > 0) notes.push(`${unchanged} already had it`);
      const suffix = notes.length > 0 ? ` — ${notes.join(", ")}` : "";
      if (skipped > 0 && updates.length === 0) {
        toast.warning(`No links tagged${suffix}.`);
      } else {
        toast.success(`Tagged ${updates.length} link${updates.length === 1 ? "" : "s"} with "${tag}"${suffix}`);
      }
      setSelected(new Set());
    } catch {
      toast.error("Couldn't tag those links.");
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkDelete(ids: string[]) {
    if (!uid || ids.length === 0) return;
    const idSet = new Set(ids);
    const removed = links.filter((link) => idSet.has(link.id));
    if (removed.length === 0) return;
    const confirmed = await confirm({
      title: `Delete ${removed.length} saved link${removed.length === 1 ? "" : "s"}?`,
      description: "They will be removed from Bookmarks. You cannot undo a bulk delete.",
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!confirmed) return;
    setBusy(true);
    onLinksChange((prev) => prev.filter((link) => !idSet.has(link.id)));
    setSelected(new Set());
    try {
      const result = await removeLinksInBatches(uid, removed.map((link) => link.id));
      if (result.failedIds.length > 0) {
        // Restore only the links whose delete failed; successful deletes stay deleted.
        const failedSet = new Set(result.failedIds);
        const failedLinks = removed.filter((link) => failedSet.has(link.id));
        onLinksChange((prev) => {
          const present = new Set(prev.map((link) => link.id));
          return [...failedLinks.filter((link) => !present.has(link.id)), ...prev];
        });
        const deletedCount = result.deletedIds.length;
        const failMessage = `Couldn't delete ${result.failedIds.length} of ${removed.length} link${removed.length === 1 ? "" : "s"}.${deletedCount > 0 ? ` ${deletedCount} were deleted.` : ""}`;
        toast.error(failMessage);
      } else {
        toast.success(`Deleted ${removed.length} link${removed.length === 1 ? "" : "s"}`);
      }
    } catch {
      // removeLinksInBatches catches per chunk; this only guards unexpected failures.
      onLinksChange((prev) => {
        const present = new Set(prev.map((link) => link.id));
        return [...removed.filter((link) => !present.has(link.id)), ...prev];
      });
      toast.error("Couldn't delete those links.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLinkToStep(link: LinkBookmark, roadmapId: string | null, stepId: string | null) {
    if (!uid) return;
    setBusy(true);
    onLinksChange((prev) => prev.map((item) => (item.id === link.id ? { ...item, roadmapId, stepId } : item)));
    try {
      await updateLinkFields(link.id, { roadmapId, stepId });
      toast.success(stepId ? "Linked to roadmap step" : "Unlinked from roadmap step");
    } catch {
      onLinksChange((prev) => prev.map((item) => (
        item.id === link.id ? { ...item, roadmapId: link.roadmapId ?? null, stepId: link.stepId ?? null } : item
      )));
      toast.error("Couldn't update the roadmap link.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy(link: LinkBookmark) {
    try {
      await navigator.clipboard.writeText(link.url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link.");
    }
  }

  async function handleTogglePin(link: LinkBookmark) {
    if (!uid) return;
    const nextPinned = !link.pinned;
    const nextPinnedAt = nextPinned ? Timestamp.fromMillis(Date.now()) : null;
    const prevPinned = Boolean(link.pinned);
    const prevPinnedAt = link.pinnedAt ?? null;
    onLinksChange((prev) => prev.map((item) => (
      item.id === link.id ? { ...item, pinned: nextPinned, pinnedAt: nextPinnedAt } : item
    )));
    try {
      await updateLinkFields(link.id, { pinned: nextPinned, pinnedAt: nextPinnedAt });
      toast.success(nextPinned ? "Bookmark pinned" : "Bookmark unpinned");
    } catch {
      onLinksChange((prev) => prev.map((item) => (
        item.id === link.id ? { ...item, pinned: prevPinned, pinnedAt: prevPinnedAt } : item
      )));
      toast.error(nextPinned ? "Couldn't pin this bookmark." : "Couldn't unpin this bookmark.");
    }
  }

  async function handleBulkPin(ids: string[], pinned: boolean) {
    if (!uid || ids.length === 0) return;
    const targetIds = new Set(ids);
    const previous = new Map<string, { pinned: boolean; pinnedAt: Timestamp | null }>();
    for (const link of links) {
      if (targetIds.has(link.id)) {
        previous.set(link.id, { pinned: Boolean(link.pinned), pinnedAt: link.pinnedAt ?? null });
      }
    }
    const nowMs = Date.now();
    const updates: Array<{ id: string; patch: LinkUpdate }> = [];
    const nextPinnedAtById = new Map<string, Timestamp | null>();
    ids.forEach((id, index) => {
      const existing = previous.get(id);
      if (!existing || existing.pinned === pinned) return;
      const pinnedAt = pinned ? Timestamp.fromMillis(nowMs + index) : null;
      nextPinnedAtById.set(id, pinnedAt);
      updates.push({ id, patch: { pinned, pinnedAt } });
    });
    if (updates.length === 0) {
      toast.info(pinned ? "Selected bookmarks are already pinned." : "Selected bookmarks are already unpinned.");
      return;
    }
    setBusy(true);
    onLinksChange((prev) => prev.map((link) => (
      nextPinnedAtById.has(link.id)
        ? { ...link, pinned, pinnedAt: nextPinnedAtById.get(link.id) ?? null }
        : link
    )));
    try {
      await updateLinksInBatches(uid, updates);
      toast.success(
        pinned
          ? `Pinned ${updates.length} bookmark${updates.length === 1 ? "" : "s"}`
          : `Unpinned ${updates.length} bookmark${updates.length === 1 ? "" : "s"}`,
      );
      setSelected(new Set());
    } catch {
      onLinksChange((prev) => prev.map((link) => {
        const prevPin = previous.get(link.id);
        return prevPin ? { ...link, pinned: prevPin.pinned, pinnedAt: prevPin.pinnedAt } : link;
      }));
      toast.error(pinned ? "Couldn't pin those bookmarks." : "Couldn't unpin those bookmarks.");
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    deleteLink: handleDelete,
    moveToCategory: handleMoveToCategory,
    bulkAddTag: handleBulkTag,
    bulkDelete: handleBulkDelete,
    linkToStep: handleLinkToStep,
    copyLink: handleCopy,
    togglePin: handleTogglePin,
    bulkPin: handleBulkPin,
  };
}
