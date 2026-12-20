"use client";

import * as React from "react";
import { useNotesStore } from "./notesStore";
import { useConnectivity } from "@/hooks/useConnectivity";
import { cn } from "@/lib/utils";
import { Search, FileText, ChevronRight } from "lucide-react";
import type { NoteSearchHit } from "@/types";

function scoreHit(hit: NoteSearchHit, needle: string): number {
  let score = 0;
  if (hit.title.toLowerCase().includes(needle)) score += 3;
  if (hit.tags.some((tag) => tag.toLowerCase().includes(needle))) score += 2;
  if (hit.excerpt.toLowerCase().includes(needle)) score += 1;
  return score;
}

function snippet(text: string, needle: string, radius = 70): string {
  if (!text) return "";
  const index = text.toLowerCase().indexOf(needle);
  if (index < 0) return text.slice(0, radius * 2);
  const start = Math.max(0, index - radius);
  return `${start > 0 ? "…" : ""}${text.slice(start, start + radius * 2)}${start + radius * 2 < text.length ? "…" : ""}`;
}

export function SearchResults({ uid, query }: { uid: string; query: string }) {
  const { performSearch, setSelectedPageId, setView, setSearchQuery, pages, meta } = useNotesStore();
  const { isOffline } = useConnectivity();
  const [hits, setHits] = React.useState<NoteSearchHit[]>([]);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [searching, setSearching] = React.useState(false);
  const requestRef = React.useRef(0);
  const listRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const requestId = ++requestRef.current;
    const needle = query.trim().toLowerCase();
    if (!needle) return;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void performSearch(uid, query)
        .then((results) => {
          if (requestRef.current !== requestId) return; // stale result: ignore
          const sorted = [...results].sort((a, b) => scoreHit(b, needle) - scoreHit(a, needle) || b.updatedAt - a.updatedAt);
          setHits(sorted);
          setActiveIndex(0);
        })
        .catch(() => {
          if (requestRef.current === requestId) setHits([]);
        })
        .finally(() => {
          if (requestRef.current === requestId) setSearching(false);
        });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [uid, query, performSearch]);

  const parents = React.useMemo(() => {
    const map = new Map<string, string | null>();
    for (const page of pages) map.set(page.id, page.parentId);
    return map;
  }, [pages]);

  const breadcrumbOf = (pageId: string): string => {
    const parts: string[] = [];
    let current = parents.get(pageId) ?? null;
    for (let guard = 0; current && guard < 10; guard += 1) {
      const info = meta.get(current);
      if (info) parts.unshift(info.title);
      current = parents.get(current) ?? null;
    }
    return parts.join(" / ");
  };

  const open = (hit: NoteSearchHit | undefined) => {
    if (!hit) return;
    setSelectedPageId(hit.pageId);
    setView("tree");
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(hits.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      open(hits[activeIndex]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setSearchQuery("");
      setView("tree");
    }
  };

  React.useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-hit-index="${activeIndex}"]`);
    row?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  if (!query.trim()) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-muted-foreground/50">
        <Search className="mb-2 h-12 w-12 opacity-30" />
        <p className="text-sm">Enter a search query</p>
      </div>
    );
  }

  if (!searching && hits.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-muted-foreground/50">
        <Search className="mb-2 h-12 w-12 opacity-30" />
        <p className="text-sm">No results for &ldquo;{query}&rdquo;</p>
      </div>
    );
  }

  return (
    <div
      ref={listRef}
      className="flex-1 overflow-y-auto p-2"
      role="listbox"
      aria-label="Search results"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-1 px-2 text-xs text-muted-foreground">
        <span className="font-semibold uppercase tracking-wide">
          {hits.length} result{hits.length === 1 ? "" : "s"} for &ldquo;{query}&rdquo;
        </span>
        {isOffline && (
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
            Searching offline copies
          </span>
        )}
        {searching && <span>Searching…</span>}
      </div>
      {hits.map((hit, index) => {
        const breadcrumb = breadcrumbOf(hit.pageId);
        return (
          <button
            key={hit.pageId}
            type="button"
            role="option"
            aria-selected={index === activeIndex}
            data-hit-index={index}
            onClick={() => open(hit)}
            onMouseEnter={() => setActiveIndex(index)}
            className={cn(
              "group flex w-full cursor-pointer items-start gap-3 rounded-md px-2 py-2 text-left transition-colors",
              index === activeIndex ? "bg-secondary" : "hover:bg-secondary/60"
            )}
          >
            <FileText className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{hit.title}</p>
              {breadcrumb && <p className="truncate text-[10px] text-muted-foreground">{breadcrumb}</p>}
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{snippet(hit.excerpt, query.trim().toLowerCase())}</p>
              {hit.tags.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {hit.tags.slice(0, 5).map((tag) => (
                    <span key={tag} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">#{tag}</span>
                  ))}
                </div>
              )}
            </div>
            <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/50" />
          </button>
        );
      })}
    </div>
  );
}
