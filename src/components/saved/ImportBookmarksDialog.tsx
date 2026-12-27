"use client";

import * as React from "react";
import { Check, Copy, FileText, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { parseBookmarksHtml, type ParsedBookmark } from "@/lib/bookmarksHtml";
import {
  parsePastedLinks, planBookmarkImport, type ImportFolderPreview, type ImportPlanItem,
} from "@/lib/bookmarkImport";
import { addLinksInBatches } from "@/lib/firestore/links";
import { createCategoryIfMissing } from "@/lib/firestore/categoriesTags";
import { findCategoryByName, MAX_LINKS, normalizeUrl } from "@/lib/links";
import type { Category, LinkBookmark } from "@/types";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const NONE = "__none__";
const CREATE_NEW = "__new__";

type BrowserId = "chrome" | "edge" | "firefox" | "safari" | "brave" | "other";

interface BrowserGuide {
  id: BrowserId;
  name: string;
  initials: string;
  steps: string[];
  /** Internal address to copy (a website cannot open chrome://, edge:// or brave:// itself). */
  address?: string;
  helpUrl?: string;
  screenshot: string;
  screenshotAlt: string;
}

const BROWSERS: BrowserGuide[] = [
  {
    id: "chrome",
    name: "Chrome",
    initials: "C",
    steps: [
      "Open the menu (⋮) → Bookmarks and lists → Bookmark Manager.",
      "Click More (⋮) at the top of the Bookmark Manager → Export bookmarks.",
      "Choose where to save the HTML file — usually the Downloads folder.",
    ],
    address: "chrome://bookmarks",
    helpUrl: "https://support.google.com/chrome/answer/96816",
    screenshot: "/import/bookmarks-chrome.svg",
    screenshotAlt: "Chrome Bookmark Manager with More menu and Export bookmarks highlighted",
  },
  {
    id: "edge",
    name: "Edge",
    initials: "E",
    steps: [
      "Open the address bar and go to edge://favorites.",
      "Click the three dots (⋯) → Export favorites.",
      "Choose where to save the HTML file — usually the Downloads folder.",
    ],
    address: "edge://favorites",
    screenshot: "/import/bookmarks-edge.svg",
    screenshotAlt: "Microsoft Edge favorites page with Export favorites highlighted",
  },
  {
    id: "firefox",
    name: "Firefox",
    initials: "F",
    steps: [
      "Press Ctrl+Shift+O (Cmd+Shift+O on Mac) to open the Library.",
      "Click Import and Backup → Export Bookmarks to HTML…",
      "Choose where to save the HTML file — usually the Downloads folder.",
    ],
    helpUrl: "https://support.mozilla.org/kb/export-firefox-bookmarks-to-backup-or-transfer",
    screenshot: "/import/bookmarks-firefox.svg",
    screenshotAlt: "Firefox Library window with Export Bookmarks to HTML highlighted",
  },
  {
    id: "safari",
    name: "Safari",
    initials: "S",
    steps: [
      "In Safari (Mac), choose File → Export → Bookmarks….",
      "Pick a location — usually Downloads — and save the HTML file.",
      "If your Safari version uses different wording, look under File → Export.",
    ],
    screenshot: "/import/bookmarks-safari.svg",
    screenshotAlt: "Safari File menu with Export Bookmarks highlighted",
  },
  {
    id: "brave",
    name: "Brave",
    initials: "B",
    steps: [
      "Open the address bar and go to brave://bookmarks.",
      "Click the ⋮ menu → Export bookmarks.",
      "Choose where to save the HTML file — usually the Downloads folder.",
    ],
    address: "brave://bookmarks",
    screenshot: "/import/bookmarks-brave.svg",
    screenshotAlt: "Brave bookmarks manager with Export bookmarks highlighted",
  },
  {
    id: "other",
    name: "Other",
    initials: "?",
    steps: [
      "Open your browser's bookmark manager or settings.",
      "Look for Export bookmarks, Export favorites or Backup bookmarks as HTML.",
      "Save the HTML file — usually in the Downloads folder.",
    ],
    screenshot: "/import/bookmarks-other.svg",
    screenshotAlt: "Generic bookmark export menu highlighted",
  },
];

function detectBrowser(): BrowserId {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return "edge";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/OPR\//.test(ua)) return "other";
  if (/Chrome\//.test(ua)) return "chrome";
  if (/Safari\//.test(ua)) return "safari";
  return "other";
}

function leafName(folder: string): string {
  const parts = folder.split(" / ").map((part) => part.trim()).filter(Boolean);
  return parts[parts.length - 1] ?? folder.trim();
}

function matchedCategoryId(folder: string, categories: Category[]): string | null {
  if (!folder) return null;
  const match = findCategoryByName(categories, folder)
    ?? findCategoryByName(categories, leafName(folder));
  return match?.id ?? null;
}

interface FolderTreeNode {
  key: string;
  label: string;
  /** Full path used for searching and aria labels. */
  pathLabel: string;
  /** Exact folder name from the export; null for an intermediate path segment. */
  folder: string | null;
  children: FolderTreeNode[];
}

function buildFolderTree(folders: ImportFolderPreview[]): FolderTreeNode[] {
  const roots: FolderTreeNode[] = [];
  for (const preview of folders) {
    const folder = (preview.name ?? "").trim();
    if (!folder) {
      roots.push({
        key: "\u0000root",
        label: "Top level (no folder)",
        pathLabel: "Top level (no folder)",
        folder: "",
        children: [],
      });
      continue;
    }
    const segments = folder.split(" / ").map((part) => part.trim()).filter(Boolean);
    let level = roots;
    let path = "";
    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index];
      path = path ? `${path} / ${segment}` : segment;
      let node = level.find((item) => item.key === path && item.folder !== "");
      if (!node) {
        node = { key: path, label: segment, pathLabel: path, folder: null, children: [] };
        level.push(node);
      }
      if (index === segments.length - 1) {
        node.folder = folder;
        node.pathLabel = folder;
      }
      level = node.children;
    }
  }
  return roots;
}

function collectFolders(node: FolderTreeNode): string[] {
  const result: string[] = [];
  if (node.folder !== null) result.push(node.folder);
  for (const child of node.children) result.push(...collectFolders(child));
  return result;
}

function filterTree(nodes: FolderTreeNode[], query: string): FolderTreeNode[] {
  if (!query) return nodes;
  const result: FolderTreeNode[] = [];
  for (const node of nodes) {
    const selfMatch = node.pathLabel.toLowerCase().includes(query) || node.label.toLowerCase().includes(query);
    const children = filterTree(node.children, query);
    if (selfMatch || children.length > 0) {
      result.push({ ...node, children: selfMatch ? node.children : children });
    }
  }
  return result;
}

function subtreeStats(
  node: FolderTreeNode,
  byFolder: Map<string, ImportFolderPreview>,
): { newCount: number; duplicateCount: number; invalidCount: number } {
  const own = node.folder !== null ? byFolder.get(node.folder) : undefined;
  let newCount = own?.newCount ?? 0;
  let duplicateCount = own?.duplicateCount ?? 0;
  let invalidCount = own?.invalidCount ?? 0;
  for (const child of node.children) {
    const stats = subtreeStats(child, byFolder);
    newCount += stats.newCount;
    duplicateCount += stats.duplicateCount;
    invalidCount += stats.invalidCount;
  }
  return { newCount, duplicateCount, invalidCount };
}

/**
 * "Import bookmarks" wizard (Phase 5):
 * 1. Pick the browser whose bookmarks you exported (preselected from the UA).
 * 2. Browser-specific export instructions, a Copy address button for internal
 *    pages, and where the file goes.
 * 3. Drop/choose the HTML file (or paste links on any device), then preview the
 *    full searchable folder tree with per-folder category mapping.
 *
 * Nothing leaves the browser until the Import button writes new links in
 * batches of 400, keeping the bookmark's original date (B8/D4).
 */
export function ImportBookmarksDialog({
  open,
  onOpenChange,
  uid,
  existing,
  categories,
  onCategoriesRefresh,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uid: string | undefined;
  existing: Array<Pick<LinkBookmark, "id" | "url" | "urlKey" | "title">>;
  categories: Category[];
  onCategoriesRefresh: () => Promise<void> | void;
  onImported: (created: LinkBookmark[]) => void;
}) {
  const isPhone = useMediaQuery("(max-width: 639px)");
  const fileInputId = React.useId();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const browserTouched = React.useRef(false);

  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [browserId, setBrowserId] = React.useState<BrowserId>(() => detectBrowser());
  const [entries, setEntries] = React.useState<ParsedBookmark[] | null>(null);
  const [sourceKind, setSourceKind] = React.useState<"file" | "paste" | null>(null);
  const [fileName, setFileName] = React.useState("");
  const [pastedInvalid, setPastedInvalid] = React.useState(0);
  const [selectedFolders, setSelectedFolders] = React.useState<Set<string>>(new Set());
  const [folderMap, setFolderMap] = React.useState<Record<string, string>>({});
  const [newCategoryNames, setNewCategoryNames] = React.useState<Record<string, string>>({});
  const [folderQuery, setFolderQuery] = React.useState("");
  const [pasteText, setPasteText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [errorIsNotBookmarks, setErrorIsNotBookmarks] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);

  const sortedCategories = React.useMemo(
    () => [...categories].sort((a, b) => a.name.localeCompare(b.name)),
    [categories],
  );

  React.useEffect(() => {
    if (!open) {
      browserTouched.current = false;
      return;
    }
    const detected = detectBrowser();
    if (!browserTouched.current) setBrowserId(detected);
    const nav = navigator as Navigator & { brave?: { isBrave?: () => Promise<boolean> } };
    if (detected === "chrome" && nav.brave?.isBrave) {
      let cancelled = false;
      void nav.brave.isBrave()
        .then((isBrave) => {
          if (!cancelled && isBrave && !browserTouched.current) setBrowserId("brave");
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
  }, [open]);

  const guide = BROWSERS.find((item) => item.id === browserId) ?? BROWSERS[BROWSERS.length - 1];

  const existingKeys = React.useMemo(
    () => new Set(existing.map((link) => link.urlKey || normalizeUrl(link.url))),
    [existing],
  );

  // Keep the caller's folder mapping for categories that still exist even if
  // a folder was pre-mapped to a deleted category id.
  const folderCategories = React.useMemo(() => {
    const map: Record<string, string | null> = {};
    for (const folder of Object.keys(folderMap)) {
      const picked = folderMap[folder] ?? NONE;
      map[folder] = picked === NONE || picked === CREATE_NEW ? null : picked;
    }
    return map;
  }, [folderMap]);

  const selectedFolderList = React.useMemo(() => Array.from(selectedFolders), [selectedFolders]);
  const plan = React.useMemo(
    () => (entries
      ? planBookmarkImport(entries, {
        folders: selectedFolderList,
        existingCount: existing.length,
        existingKeys,
        folderCategories,
      })
      : null),
    [entries, selectedFolderList, existing.length, existingKeys, folderCategories],
  );

  const previewByFolder = React.useMemo(() => {
    const map = new Map<string, ImportFolderPreview>();
    for (const folder of plan?.preview.folders ?? []) map.set(folder.name, folder);
    return map;
  }, [plan]);

  const tree = React.useMemo(
    () => buildFolderTree(plan?.preview.folders ?? []),
    [plan],
  );
  const visibleTree = React.useMemo(
    () => filterTree(tree, folderQuery.trim().toLowerCase()),
    [tree, folderQuery],
  );

  const pasteInvalidSelected = sourceKind === "paste" && selectedFolders.has("") ? pastedInvalid : 0;
  const cannotImportCount = (plan?.selected.invalidCount ?? 0) + pasteInvalidSelected;
  const allFoldersSelected = !!plan
    && plan.preview.folders.length > 0
    && plan.preview.folders.every((folder) => selectedFolders.has(folder.name));
  const cappedAtLimit = !!plan && plan.cappedCount > 0;
  const fillsLimit = !!plan && !cappedAtLimit && plan.items.length > 0 && existing.length + plan.items.length >= MAX_LINKS;

  function reset() {
    setStep(1);
    setEntries(null);
    setSourceKind(null);
    setFileName("");
    setPastedInvalid(0);
    setSelectedFolders(new Set());
    setFolderMap({});
    setNewCategoryNames({});
    setFolderQuery("");
    setPasteText("");
    setError(null);
    setErrorIsNotBookmarks(false);
    setImporting(false);
    setDragging(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  function handleOpenChange(next: boolean) {
    if (!next && importing) return;
    onOpenChange(next);
    if (!next) reset();
  }

  function clearFileInput() {
    if (inputRef.current) inputRef.current.value = "";
  }

  function applyParsed(
    parsed: ParsedBookmark[],
    source: "file" | "paste",
    name: string,
    invalidLines: number,
  ) {
    const folderNames = Array.from(new Set(parsed.map((entry) => (entry.folder ?? "").trim())));
    const nextSelected = new Set(folderNames);
    const nextMap: Record<string, string> = {};
    const nextNewNames: Record<string, string> = {};
    for (const folder of folderNames) {
      nextMap[folder] = matchedCategoryId(folder, categories) ?? NONE;
      nextNewNames[folder] = leafName(folder) || "Bookmarks";
    }
    setEntries(parsed);
    setSourceKind(source);
    setFileName(name);
    setPastedInvalid(invalidLines);
    setSelectedFolders(nextSelected);
    setFolderMap(nextMap);
    setNewCategoryNames(nextNewNames);
    setFolderQuery("");
    setError(null);
    setErrorIsNotBookmarks(false);
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    // Choosing a new file replaces any old preview, even if the new file is rejected.
    setError(null);
    setErrorIsNotBookmarks(false);
    setEntries(null);
    setSourceKind(null);
    setFileName("");
    setPastedInvalid(0);
    if (file.size > MAX_FILE_BYTES) {
      setError("That file is larger than 10 MB. Export only the folders you need and try again.");
      clearFileInput();
      return;
    }
    try {
      const html = await file.text();
      const parsed = parseBookmarksHtml(html);
      if (parsed.length === 0) {
        setError("This is not a bookmarks file.");
        setErrorIsNotBookmarks(true);
        clearFileInput();
        return;
      }
      applyParsed(parsed, "file", file.name, 0);
    } catch {
      setError("Couldn't read that file. Choose the bookmark HTML export from your browser.");
      setErrorIsNotBookmarks(true);
      clearFileInput();
    }
  }

  function handlePastePreview() {
    const { entries: parsed, invalidLines } = parsePastedLinks(pasteText);
    if (parsed.length === 0) {
      if (invalidLines.length > 0) {
        setError(`None of those lines are http(s) links (${invalidLines.length} invalid), so they cannot be imported. Paste one full URL per line.`);
      } else {
        setError("Paste at least one link, one URL per line.");
      }
      return;
    }
    applyParsed(parsed, "paste", "Pasted links", invalidLines.length);
  }

  function clearPreview() {
    setEntries(null);
    setSourceKind(null);
    setFileName("");
    setPastedInvalid(0);
    setSelectedFolders(new Set());
    setFolderMap({});
    setNewCategoryNames({});
    setFolderQuery("");
    setError(null);
    setErrorIsNotBookmarks(false);
    clearFileInput();
  }

  function toggleFolders(folders: string[], checked: boolean) {
    setSelectedFolders((current) => {
      const next = new Set(current);
      for (const folder of folders) {
        if (checked) next.add(folder);
        else next.delete(folder);
      }
      return next;
    });
  }

  async function copyAddress(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      toast.success(`Copied ${address} — paste it into a new tab's address bar.`);
    } catch {
      toast.error("Couldn't copy the address. Select it and copy it manually.");
    }
  }

  async function handleImport() {
    if (!uid || !plan || plan.items.length === 0 || importing) return;
    setError(null);

    // Only folders that actually have links to write need a category.
    const importedFolders = Array.from(new Set(plan.items.map((item) => item.folder)));
    const createRequests = new Map<string, string>();
    for (const folder of importedFolders) {
      if (folderMap[folder] !== CREATE_NEW) continue;
      const clean = (newCategoryNames[folder] ?? "").trim();
      if (!clean) {
        setError(`Enter a name for the new category for "${folder || "Top level"}".`);
        return;
      }
      const key = clean.toLowerCase();
      if (!createRequests.has(key)) createRequests.set(key, clean);
    }

    setImporting(true);
    try {
      const createdByKey = new Map<string, string>();
      for (const [key, name] of createRequests) {
        const id = await createCategoryIfMissing(name, uid);
        createdByKey.set(key, id);
      }
      if (createdByKey.size > 0) await onCategoriesRefresh();

      const writes = plan.items.map((item: ImportPlanItem) => {
        const picked = folderMap[item.folder] ?? NONE;
        let categoryId: string | null = null;
        if (picked === CREATE_NEW) {
          const clean = (newCategoryNames[item.folder] ?? "").trim().toLowerCase();
          categoryId = createdByKey.get(clean) ?? null;
        } else if (picked !== NONE) {
          categoryId = picked;
        }
        return {
          url: item.url,
          title: item.title,
          addDate: item.addDate,
          categoryId,
        };
      });

      const created = await addLinksInBatches(uid, writes, existingKeys);
      onImported(created);
      const cappedNote = plan.cappedCount > 0
        ? ` ${plan.cappedCount} more were skipped at the ${MAX_LINKS}-link limit.`
        : "";
      toast.success(`Imported ${created.length} link${created.length === 1 ? "" : "s"}.${cappedNote}`);
      reset();
      onOpenChange(false);
    } catch (caught) {
      // Keep the preview and choices so the import can be retried.
      const message = caught instanceof Error && caught.message
        ? caught.message
        : "Import failed. Nothing was saved — try again.";
      setError(message);
      toast.error(message);
    } finally {
      setImporting(false);
    }
  }

  function renderFolderNode(node: FolderTreeNode, depth: number): React.ReactNode {
    const subtreeFolders = collectFolders(node);
    const selectedInSubtree = subtreeFolders.filter((folder) => selectedFolders.has(folder)).length;
    const checked: boolean | "indeterminate" = subtreeFolders.length > 0 && selectedInSubtree === subtreeFolders.length
      ? true
      : selectedInSubtree > 0 ? "indeterminate" : false;
    const stats = subtreeStats(node, previewByFolder);
    const picked = node.folder !== null ? folderMap[node.folder] ?? NONE : NONE;
    const rowLabel = node.pathLabel || "Top level (no folder)";

    return (
      <div key={node.key} style={{ paddingLeft: depth > 0 ? depth * 14 : 0 }}>
        <div className="rounded-md px-1 py-1 hover:bg-secondary/50">
          <div className="flex min-w-0 items-center gap-2">
            <Checkbox
              checked={checked}
              onCheckedChange={(value) => toggleFolders(subtreeFolders, value === true)}
              disabled={importing}
              aria-label={`Include folder ${rowLabel}`}
            />
            <span className="min-w-0 flex-1 truncate text-sm font-medium" title={rowLabel}>
              {node.label}
            </span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {stats.newCount} new, {stats.duplicateCount} saved, {stats.invalidCount} skipped
            </span>
          </div>
          {node.folder !== null && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-6">
              <span className="text-xs text-muted-foreground">Category</span>
              <Select
                value={picked}
                onValueChange={(value) => setFolderMap((current) => ({ ...current, [node.folder as string]: value }))}
                disabled={importing}
              >
                <SelectTrigger
                  className="w-44 max-w-full"
                  aria-label={`Category for folder ${rowLabel}`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No category</SelectItem>
                  {sortedCategories.map((category) => (
                    <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>
                  ))}
                  <SelectItem value={CREATE_NEW}>Create new category…</SelectItem>
                </SelectContent>
              </Select>
              {picked === CREATE_NEW && (
                <Input
                  className="w-40 max-w-full"
                  value={newCategoryNames[node.folder] ?? ""}
                  onChange={(event) => setNewCategoryNames((current) => ({
                    ...current,
                    [node.folder as string]: event.target.value,
                  }))}
                  placeholder="New category name"
                  aria-label={`New category name for folder ${rowLabel}`}
                  maxLength={60}
                  disabled={importing}
                />
              )}
            </div>
          )}
        </div>
        {node.children.length > 0 && (
          <div className="space-y-0.5">
            {node.children.map((child) => renderFolderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  }

  const hasPreview = !!entries && !!plan;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-1rem)] max-w-xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <p className="text-xs font-medium text-muted-foreground">Step {step} of 3</p>
          <DialogTitle className="font-display text-lg">Import bookmarks</DialogTitle>
          <DialogDescription>
            Bring bookmarks from your browser into Bookmarks. The file is read on this device and nothing is uploaded
            until you press Import.
          </DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold">Which browser has your bookmarks?</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Pick the browser you export from. Study Lamp cannot see which browsers are installed.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Browser">
              {BROWSERS.map((browser) => {
                const active = browser.id === browserId;
                return (
                  <button
                    key={browser.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      browserTouched.current = true;
                      setBrowserId(browser.id);
                    }}
                    className={`flex min-h-14 min-w-0 items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card hover:bg-secondary"}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${active ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}
                    >
                      {browser.initials}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{browser.name}</span>
                    {active && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Export bookmarks from {guide.name}</h3>
            {/* Local SVG guide images are small and static; next/image optimization is unnecessary. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={guide.screenshot}
              alt={guide.screenshotAlt}
              className="h-auto w-full rounded-md border border-border bg-muted"
              loading="lazy"
            />
            <ol className="list-decimal space-y-1.5 pl-5 text-sm">
              {guide.steps.map((line) => <li key={line}>{line}</li>)}
            </ol>
            {guide.address && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/40 p-2">
                <button
                  type="button"
                  onClick={() => void copyAddress(guide.address as string)}
                  title="Copy address to paste in a new tab"
                  className="min-w-0 flex-1 truncate text-left font-mono text-xs text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {guide.address}
                </button>
                <Button type="button" variant="outline" size="sm" onClick={() => void copyAddress(guide.address as string)}>
                  <Copy /> Copy address
                </Button>
              </div>
            )}
            <p className="rounded-md border border-border bg-muted/30 p-2.5 text-xs text-muted-foreground">
              The exported file usually goes to your Downloads folder and ends in <code>.html</code>. Browsers block
              websites from opening internal pages like <code>edge://</code> or <code>chrome://</code> directly —
              click <strong>Copy address</strong> and paste it into a new tab&apos;s address bar.
            </p>
            {guide.helpUrl && (
              <a
                href={guide.helpUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-xs font-medium text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Official {guide.name} help
              </a>
            )}
          </div>
        )}

        {step === 3 && !hasPreview && (
          <div className="space-y-3">
            {isPhone && (
              <div className="rounded-md border border-accent/40 bg-accent/10 p-3 text-xs">
                <p className="font-medium">On a phone? Export on a computer and import here.</p>
                <p className="mt-1 text-muted-foreground">
                  Your links appear on your phone after sync. You can also paste links below, or use
                  &ldquo;Share to Study Lamp&rdquo; from your browser&apos;s share menu when Study Lamp is installed.
                </p>
              </div>
            )}

            <div className="space-y-2">
              <div>
                <h3 className="text-sm font-semibold">Paste links</h3>
                <p className="text-xs text-muted-foreground">
                  One URL per line. Works on every device; titles start as the domain name.
                </p>
                <p className="text-xs text-muted-foreground">
                  Tip: in a supporting browser with Study Lamp installed, use Share → Share to Study Lamp.
                </p>
              </div>
              <Textarea
                value={pasteText}
                onChange={(event) => setPasteText(event.target.value)}
                placeholder={"https://example.com/article\nhttps://docs.example.com/guide"}
                rows={3}
                aria-label="Paste links, one URL per line"
                disabled={importing}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handlePastePreview}
                disabled={!pasteText.trim() || importing}
              >
                Preview pasted links
              </Button>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Or choose a bookmarks file</h3>
              <input
                ref={inputRef}
                type="file"
                accept=".html,.htm,text/html"
                className="sr-only"
                id={fileInputId}
                onChange={(event) => void handleFile(event.target.files?.[0])}
                disabled={importing}
              />
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!importing) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  if (!importing) void handleFile(event.dataTransfer.files?.[0]);
                }}
                className={`rounded-lg border-2 border-dashed p-4 text-center transition-colors ${dragging ? "border-primary bg-primary/10" : "border-border bg-muted/30"}`}
              >
                <FileText className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
                <p className="mt-1.5 text-sm font-medium">
                  {fileName ? `Loaded ${fileName}` : "Drop a bookmarks HTML file here"}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">HTML exports from Chrome, Edge, Firefox, Safari, Brave or other browsers.</p>
                <label
                  htmlFor={fileInputId}
                  className={`mt-2 inline-flex h-(--control-h) cursor-pointer items-center justify-center gap-1.5 rounded-md border border-input bg-background px-3 text-(length:--control-text) font-medium transition-colors hover:bg-secondary focus-within:ring-2 focus-within:ring-ring ${importing ? "pointer-events-none opacity-60" : ""}`}
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Choose bookmark HTML file
                </label>
              </div>
            </div>

            {error && (
              <div className="space-y-1" role="alert">
                <p className="text-sm text-destructive">{error}</p>
                {errorIsNotBookmarks && (
                  <button
                    type="button"
                    onClick={() => {
                      setStep(2);
                      setError(null);
                      setErrorIsNotBookmarks(false);
                    }}
                    className="text-xs font-medium text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Back to export instructions
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {step === 3 && hasPreview && plan && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">
                  Preview {sourceKind === "paste" ? "pasted links" : fileName || "bookmarks"}
                </h3>
                <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                  {plan.selected.newCount} new, {plan.selected.duplicateCount} already saved, {cannotImportCount} cannot be imported
                </p>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={clearPreview} disabled={importing}>
                {sourceKind === "paste" ? "Edit pasted links" : "Choose another file"}
              </Button>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold">Folders to include</h4>
                {plan.preview.folders.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={importing}
                    onClick={() => setSelectedFolders(
                      allFoldersSelected ? new Set() : new Set(plan.preview.folders.map((folder) => folder.name)),
                    )}
                  >
                    {allFoldersSelected ? "Clear all" : "Select all"}
                  </Button>
                )}
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={folderQuery}
                  onChange={(event) => setFolderQuery(event.target.value)}
                  placeholder="Search folders"
                  aria-label="Search folders"
                  className="pl-8"
                  disabled={importing}
                />
              </div>
              <div className="max-h-64 overflow-y-auto rounded-md border border-border p-1.5">
                {visibleTree.length === 0 ? (
                  <p className="px-2 py-3 text-sm text-muted-foreground">No folders match your search.</p>
                ) : visibleTree.map((node) => renderFolderNode(node, 0))}
              </div>
            </div>

            {selectedFolders.size === 0 && (
              <p className="text-xs text-muted-foreground" role="status">Tick at least one folder to import.</p>
            )}

            {cappedAtLimit && plan.cappedCount > 0 && (
              <p className="rounded-md border border-accent/40 bg-accent/5 p-2.5 text-xs">
                Only {plan.items.length} link{plan.items.length === 1 ? "" : "s"} can be added: the limit is {MAX_LINKS} saved links (you have {existing.length}). {plan.cappedCount} selected new link{plan.cappedCount === 1 ? "" : "s"} will be skipped.
              </p>
            )}
            {fillsLimit && (
              <p className="rounded-md border border-accent/40 bg-accent/5 p-2.5 text-xs">
                You have {existing.length} of {MAX_LINKS} links — this import fills the limit.
              </p>
            )}
          </div>
        )}

        {error && (step !== 3 || hasPreview) && (
          <p className="text-sm text-destructive" role="alert">{error}</p>
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          {step === 1 && (
            <>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={importing}>
                Cancel
              </Button>
              <Button type="button" variant="outline" onClick={() => setStep(3)}>
                Paste links
              </Button>
              <Button type="button" onClick={() => setStep(2)}>Next</Button>
            </>
          )}
          {step === 2 && (
            <>
              <Button type="button" variant="outline" onClick={() => setStep(1)} disabled={importing}>Back</Button>
              <Button type="button" onClick={() => setStep(3)}>Next</Button>
            </>
          )}
          {step === 3 && !hasPreview && (
            <Button type="button" variant="outline" onClick={() => setStep(2)} disabled={importing}>Back</Button>
          )}
          {step === 3 && hasPreview && (
            <>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={importing}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => void handleImport()}
                disabled={!plan || plan.items.length === 0 || importing}
                loading={importing}
                loadingText="Importing…"
              >
                {plan && plan.items.length > 0
                  ? `Import ${plan.items.length} link${plan.items.length === 1 ? "" : "s"}`
                  : "Import"}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
