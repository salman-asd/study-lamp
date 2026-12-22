"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bookmark, Copy, ExternalLink, FolderInput, Link2, MoreHorizontal, PencilLine, Plus, Search, Trash2, Upload, X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  domainOf, letterAvatar, MAX_LINKS, safeOpenHref, searchLinks, sortLinks, uniqueFolders, uniqueTags,
  type LinkGroupBy,
} from "@/lib/links";
import { addLinksInBatches, removeLink, updateLink, updateLinksInBatches, type LinkUpdate } from "@/lib/firestore/links";
import { categoryDisplayName, resolveLinkStep } from "@/lib/linkStepRef";
import type { LearningRoadmap, LinkBookmark } from "@/types";
import { AddLinkDialog, type AddLinkPrefill } from "./AddLinkDialog";
import { ImportBookmarksDialog } from "./ImportBookmarksDialog";
import { SyncDot } from "@/components/pwa/SyncDot";

type SortMode = "newest" | "title" | "domain";
type GroupMode = LinkGroupBy | "none";

const SORT_LABELS: Record<SortMode, string> = { newest: "Newest", title: "Title", domain: "Domain" };
const GROUP_LABELS: Record<Exclude<GroupMode, "none">, string> = { folder: "Group: folder", tag: "Group: tag", domain: "Group: domain", day: "Group: day" };
const GROUP_MODES: Array<Exclude<GroupMode, "none">> = ["folder", "tag", "domain", "day"];

/**
 * The "Links" tab of /saved (v13.2 BK5): search, folder and tag filter chips,
 * sort, row = letter avatar + title + domain + note excerpt + tags, "Open" and
 * a menu (Edit, Move to folder, Link to roadmap step, Copy link, Delete with Undo).
 * Bulk select for tag / folder / delete. "Add link" and "Import from browser".
 */
export function LinksTab({
  uid,
  links,
  loading,
  roadmaps,
  categoryNames,
  onLinksChange,
}: {
  uid: string | undefined;
  links: LinkBookmark[];
  loading: boolean;
  /** Roadmaps for the "Link to roadmap step" menu and the step chip on a row. */
  roadmaps: LearningRoadmap[];
  /** categoryId → display name, for roadmap chips and the step menu. */
  categoryNames?: Readonly<Record<string, string>>;
  onLinksChange: (updater: (prev: LinkBookmark[]) => LinkBookmark[]) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [folderFilter, setFolderFilter] = React.useState("all");
  const [tagFilter, setTagFilter] = React.useState("all");
  const [sort, setSort] = React.useState<SortMode>("newest");
  const [group, setGroup] = React.useState<GroupMode>("none");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [addOpen, setAddOpen] = React.useState(false);
  const [addPrefill, setAddPrefill] = React.useState<AddLinkPrefill | undefined>(undefined);
  const [editLink, setEditLink] = React.useState<LinkBookmark | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);
  const [bulkTag, setBulkTag] = React.useState("");
  const [bulkFolder, setBulkFolder] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const folders = React.useMemo(() => uniqueFolders(links), [links]);
  const tags = React.useMemo(() => uniqueTags(links), [links]);

  const filtered = React.useMemo(() => {
    const searched = searchLinks(links, query);
    const byFacets = searched.filter((link) => {
      if (folderFilter !== "all" && (link.folder ?? "") !== (folderFilter === "__none" ? "" : folderFilter)) return false;
      if (tagFilter !== "all" && !(link.tags ?? []).some((tag) => tag.toLowerCase() === tagFilter.toLowerCase())) return false;
      return true;
    });
    return sortLinks(byFacets, sort);
  }, [links, query, folderFilter, tagFilter, sort]);

  const grouped = React.useMemo(() => {
    if (group === "none") return null;
    const groups = new Map<string, { key: string; label: string; items: LinkBookmark[] }>();
    for (const link of filtered) {
      const keys: Array<{ key: string; label: string }> = [];
      if (group === "folder") {
        const folder = link.folder?.trim();
        keys.push({ key: folder || "__none", label: folder || "No folder" });
      } else if (group === "domain") {
        const domain = domainOf(link.url) || "Other";
        keys.push({ key: domain, label: domain });
      } else if (group === "tag") {
        const linkTags = link.tags?.length ? link.tags : ["Untagged"];
        for (const tag of linkTags) keys.push({ key: tag.toLowerCase(), label: tag });
      } else {
        const created = link.createdAt as { toDate?: () => Date } | Date | null | undefined;
        const date = created instanceof Date ? created : created?.toDate?.();
        const key = date ? date.toISOString().slice(0, 10) : "unknown";
        keys.push({ key, label: date ? date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Unknown date" });
      }
      for (const { key, label } of keys) {
        const existing = groups.get(key);
        if (existing) existing.items.push(link);
        else groups.set(key, { key, label, items: [link] });
      }
    }
    return Array.from(groups.values()).sort((a, b) => {
      if (group === "day") return a.key === "unknown" ? 1 : b.key === "unknown" ? -1 : b.key.localeCompare(a.key);
      return a.label.localeCompare(b.label);
    });
  }, [filtered, group]);

  const allSelected = filtered.length > 0 && filtered.every((link) => selected.has(link.id));

  function toggleSelected(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function updateLinkFields(id: string, patch: LinkUpdate) {
    if (!uid) return;
    await updateLink(uid, id, patch);
  }

  async function handleDelete(link: LinkBookmark) {
    if (!uid) return;
    const index = links.findIndex((item) => item.id === link.id);
    onLinksChange((prev) => prev.filter((item) => item.id !== link.id));
    setSelected((current) => { const next = new Set(current); next.delete(link.id); return next; });
    try {
      await removeLink(uid, link.id);
    } catch {
      // Roll back the optimistic removal.
      onLinksChange((prev) => [...prev.slice(0, index), link, ...prev.slice(index)]);
      toast.error("Couldn't delete this link.");
      return;
    }
    toast("Link deleted", {
      action: {
        label: "Undo",
        onClick: () => {
          void (async () => {
            try {
              const [restored] = await addLinksInBatches(uid, [{
                url: link.url, title: link.title, note: link.note ?? "", folder: link.folder ?? "", tags: link.tags ?? [],
              }], new Set());
              if (restored) {
                // Restore the step link too; updateLink only touches editable keys.
                if (link.roadmapId || link.stepId) {
                  await updateLink(uid, restored.id, { roadmapId: link.roadmapId ?? null, stepId: link.stepId ?? null }).catch(() => { });
                }
                onLinksChange((prev) => [restored, ...prev]);
              }
            } catch {
              toast.error("Couldn't restore this link.");
            }
          })();
        },
      },
    });
  }

  async function handleMoveToFolder(ids: string[], folder: string | null) {
    if (!uid || ids.length === 0) return;
    const previous = new Map(links.map((link) => [link.id, link.folder ?? null]));
    setBusy(true);
    onLinksChange((prev) => prev.map((link) => (ids.includes(link.id) ? { ...link, folder } : link)));
    try {
      await updateLinksInBatches(uid, ids.map((id) => ({ id, patch: { folder } })));
      toast.success(folder ? `Moved to "${folder}"` : "Removed from folder");
      setSelected(new Set());
    } catch {
      onLinksChange((prev) => prev.map((link) => (previous.has(link.id) ? { ...link, folder: previous.get(link.id) } : link)));
      toast.error("Couldn't move those links.");
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkTag() {
    const tag = bulkTag.trim().replace(/^#/, "").slice(0, 30);
    if (!uid || !tag || selected.size === 0) return;
    const ids = Array.from(selected);
    const updates: Array<{ id: string; patch: LinkUpdate }> = [];
    const nextTagsById = new Map<string, string[]>();
    for (const id of ids) {
      const link = links.find((item) => item.id === id);
      if (!link) continue;
      const nextTags = Array.from(new Set([...(link.tags ?? []), tag])).slice(0, 5);
      nextTagsById.set(id, nextTags);
      updates.push({ id, patch: { tags: nextTags } });
    }
    if (updates.length === 0) return;
    setBusy(true);
    try {
      await updateLinksInBatches(uid, updates);
      onLinksChange((prev) => prev.map((item) => {
        const nextTags = nextTagsById.get(item.id);
        return nextTags ? { ...item, tags: nextTags } : item;
      }));
      toast.success(`Tagged ${updates.length} link${updates.length === 1 ? "" : "s"} with "${tag}"`);
      setBulkTag("");
      setSelected(new Set());
    } catch {
      toast.error("Couldn't tag those links.");
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkDelete() {
    if (!uid || selected.size === 0) return;
    const ids = Array.from(selected);
    const removed = links.filter((link) => ids.includes(link.id));
    onLinksChange((prev) => prev.filter((link) => !ids.includes(link.id)));
    setSelected(new Set());
    try {
      for (const id of ids) await removeLink(uid, id);
      toast.success(`Deleted ${removed.length} link${removed.length === 1 ? "" : "s"}`);
    } catch {
      onLinksChange((prev) => [...removed, ...prev]);
      toast.error("Some links could not be deleted.");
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
      onLinksChange((prev) => prev.map((item) => (item.id === link.id ? { ...item, roadmapId: link.roadmapId ?? null, stepId: link.stepId ?? null } : item)));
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

  function openAdd(prefill?: AddLinkPrefill) {
    setEditLink(null);
    setAddPrefill(prefill);
    setAddOpen(true);
  }

  function renderRow(link: LinkBookmark) {
    const href = safeOpenHref(link.url);
    const stepRef = resolveLinkStep(link, roadmaps, categoryNames);
    const domain = domainOf(link.url);
    const checked = selected.has(link.id);
    const stepOptions = roadmaps.filter((roadmap) => roadmap.steps.length > 0).slice(0, 6);
    return (
      <li key={link.id} className={`flex items-start gap-2 rounded-lg border border-border bg-card p-2.5 transition-colors ${checked ? "border-primary/60 bg-primary/5" : ""}`}>
        <label className="-ml-2.5 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center sm:h-9 sm:w-9">
          <input
            type="checkbox"
            checked={checked}
            onChange={() => toggleSelected(link.id)}
            aria-label={`Select ${link.title}`}
            className="h-4 w-4 rounded border-border text-primary"
          />
        </label>
        <span aria-hidden="true" className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-secondary font-display text-base font-semibold text-foreground">
          {letterAvatar(link.url)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-1.5">
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className="line-clamp-2 text-sm font-medium hover:underline">
                {link.title || link.url}
              </a>
            ) : (
              <span className="line-clamp-2 text-sm font-medium">{link.title || link.url}</span>
            )}
            <SyncDot kind="link" id={link.id} className="mt-1" />
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
            <span className="truncate">{domain}</span>
            {link.folder && <span>· {link.folder}</span>}
            {stepRef && (
              <Link href={stepRef.href} className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-1.5 text-[11px] font-medium text-foreground hover:bg-accent/20">
                <Link2 className="h-3 w-3" aria-hidden="true" /> Roadmap: {stepRef.roadmapLabel} · {stepRef.label}
              </Link>
            )}
          </p>
          {link.note && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{link.note}</p>}
          {(link.tags ?? []).length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {(link.tags ?? []).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => { setTagFilter(tag); }}
                  className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground hover:bg-accent/20"
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {href && (
            <Button asChild size="sm" variant="outline" className="h-11 px-3 sm:h-9 sm:px-2.5">
              <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${link.title}`}>
                Open <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost" className="h-11 w-11 sm:h-9 sm:w-9" aria-label={`Actions for ${link.title}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => { setEditLink(link); setAddPrefill(undefined); window.setTimeout(() => setAddOpen(true), 0); }}>
                <PencilLine className="h-4 w-4" /> Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Move to folder</DropdownMenuLabel>
              {folders.length === 0 && <DropdownMenuItem disabled>No folders yet</DropdownMenuItem>}
              {folders.map((folder) => (
                <DropdownMenuItem key={folder} onSelect={() => void handleMoveToFolder([link.id], folder)}>
                  <FolderInput className="h-4 w-4" /> {folder}
                </DropdownMenuItem>
              ))}
              {link.folder && (
                <DropdownMenuItem onSelect={() => void handleMoveToFolder([link.id], null)}>
                  <X className="h-4 w-4" /> Remove from folder
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Link to roadmap step</DropdownMenuLabel>
              {stepOptions.length === 0 && <DropdownMenuItem disabled>No roadmap steps yet</DropdownMenuItem>}
              {stepOptions.map((roadmap) =>
                roadmap.steps.slice(0, 12).map((step) => (
                  <DropdownMenuItem key={`${roadmap.id}:${step.id ?? step.order}`} onSelect={() => void handleLinkToStep(link, roadmap.id, step.id || String(step.order))}>
                    <Link2 className="h-4 w-4" /> {categoryDisplayName(roadmap.categoryId, categoryNames)}: {step.title}
                  </DropdownMenuItem>
                ))
              )}
              {(link.stepId || link.roadmapId) && (
                <DropdownMenuItem onSelect={() => void handleLinkToStep(link, null, null)}>
                  <X className="h-4 w-4" /> Unlink from step
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void handleCopy(link)}>
                <Copy className="h-4 w-4" /> Copy link
              </DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onSelect={() => void handleDelete(link)}>
                <Trash2 className="h-4 w-4" /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </li>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
        <div className="flex flex-col gap-2 md:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search title, note, tag or domain"
              className="h-11 pl-8 sm:h-9"
              aria-label="Search saved links"
            />
          </div>
          <Select value={sort} onValueChange={(value) => setSort(value as SortMode)}>
            <SelectTrigger className="h-11 md:h-9 md:w-36" aria-label="Sort links"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(SORT_LABELS) as SortMode[]).map((mode) => <SelectItem key={mode} value={mode}>{SORT_LABELS[mode]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={group} onValueChange={(value) => setGroup(value === "none" ? "none" : (value as Exclude<GroupMode, "none">))}>
            <SelectTrigger className="h-11 md:h-9 md:w-44" aria-label="Group links"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No grouping</SelectItem>
              {GROUP_MODES.map((mode) => <SelectItem key={mode} value={mode}>{GROUP_LABELS[mode]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={folderFilter} onValueChange={setFolderFilter}>
            <SelectTrigger className="h-11 w-40 sm:h-9" aria-label="Filter by folder"><SelectValue placeholder="All folders" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All folders</SelectItem>
              {folders.length > 0 && <SelectItem value="__none">No folder</SelectItem>}
              {folders.map((folder) => <SelectItem key={folder} value={folder}>{folder}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={tagFilter} onValueChange={setTagFilter}>
            <SelectTrigger className="h-11 w-36 sm:h-9" aria-label="Filter by tag"><SelectValue placeholder="All tags" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All tags</SelectItem>
              {tags.map((tag) => <SelectItem key={tag} value={tag}>{tag}</SelectItem>)}
            </SelectContent>
          </Select>
          {(query || folderFilter !== "all" || tagFilter !== "all") && (
            <Button size="sm" variant="ghost" className="h-11 sm:h-8" onClick={() => { setQuery(""); setFolderFilter("all"); setTagFilter("all"); }}>
              <X className="h-3.5 w-3.5" /> Clear filters
            </Button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" className="h-11 sm:h-9" onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" /> Import from browser
            </Button>
            <Button size="sm" className="h-11 sm:h-9" onClick={() => openAdd()}>
              <Plus className="h-4 w-4" /> Add link
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {links.length} of {MAX_LINKS} links saved{links.length >= MAX_LINKS ? " — limit reached; delete a link to add more." : ""}
        </p>
      </div>

      {selected.size > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-card p-2.5 shadow-sm">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setSelected(allSelected ? new Set() : new Set(filtered.map((link) => link.id)))}>
            {allSelected ? "Clear selection" : `Select all ${filtered.length}`}
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Input value={bulkTag} onChange={(event) => setBulkTag(event.target.value)} placeholder="Add tag" className="h-8 w-32 text-xs" aria-label="Tag to add to selected links" />
            <Button size="sm" variant="outline" className="h-8 text-xs" disabled={!bulkTag.trim() || busy} onClick={() => void handleBulkTag()}>Tag</Button>
            <Input value={bulkFolder} onChange={(event) => setBulkFolder(event.target.value)} placeholder="Move to folder" className="h-8 w-36 text-xs" aria-label="Folder for selected links" />
            <Button size="sm" variant="outline" className="h-8 text-xs" disabled={busy} onClick={() => void handleMoveToFolder(Array.from(selected), bulkFolder.trim() || null)}>Move</Button>
            <Button size="sm" variant="outline" className="h-8 text-xs text-destructive" disabled={busy} onClick={() => void handleBulkDelete()}>
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, index) => <div key={index} className="h-16 animate-pulse rounded-lg bg-muted" />)}
        </div>
      ) : links.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-6 text-center">
          <Bookmark className="mx-auto mb-2 h-7 w-7 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium">No saved links yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            A saved link is a web page you want to keep: an article, a docs page, a tutorial, a tool. Add one with
            &ldquo;Add link&rdquo; or import your browser bookmarks.
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <Button size="sm" onClick={() => openAdd()}><Plus className="h-4 w-4" /> Add link</Button>
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}><Upload className="h-4 w-4" /> Import from browser</Button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          No links match these filters.
        </div>
      ) : grouped ? (
        <div className="space-y-4">
          {grouped.map((section) => (
            <section key={section.key} className="space-y-2">
              <h3 className="text-sm font-semibold">
                {section.label} <span className="font-normal text-muted-foreground">({section.items.length})</span>
              </h3>
              <ul className="space-y-2">{section.items.map(renderRow)}</ul>
            </section>
          ))}
        </div>
      ) : (
        <ul className="space-y-2">{filtered.map(renderRow)}</ul>
      )}

      <AddLinkDialog
        open={addOpen}
        onOpenChange={(next) => { setAddOpen(next); if (!next) { setEditLink(null); setAddPrefill(undefined); } }}
        uid={uid}
        existing={links}
        editLink={editLink}
        prefill={addPrefill}
        onSaved={(outcome) => {
          if (outcome.isNew) {
            onLinksChange((prev) => [outcome.link, ...prev]);
          } else {
            onLinksChange((prev) => prev.map((item) => (item.id === outcome.link.id ? { ...item, title: outcome.link.title, note: outcome.link.note, tags: outcome.link.tags, folder: outcome.link.folder } : item)));
          }
        }}
      />
      <ImportBookmarksDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        uid={uid}
        existing={links}
        onImported={(created) => onLinksChange((prev) => [...created, ...prev])}
      />
    </div>
  );
}
