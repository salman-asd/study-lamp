"use client";

import * as React from "react";
import { Link2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { categoryDisplayName, stepRefFor } from "@/lib/linkStepRef";
import type { LearningRoadmap, LinkBookmark } from "@/types";

interface StepOption {
  roadmapId: string;
  stepId: string;
  roadmapLabel: string;
  stepTitle: string;
  stepKind?: string;
}

/**
 * Searchable roadmap-step picker. The old dropdown silently cut off after 6
 * roadmaps × 12 steps; this dialog lists every step and filters as you type.
 */
export function StepLinkDialog({
  open,
  onOpenChange,
  link,
  roadmaps,
  categoryNames,
  busy,
  onSelect,
  onUnlink,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  link: Pick<LinkBookmark, "id" | "title" | "roadmapId" | "stepId"> | null;
  roadmaps: LearningRoadmap[];
  categoryNames?: Readonly<Record<string, string | undefined>> | ReadonlyMap<string, string>;
  busy?: boolean;
  onSelect: (roadmapId: string, stepId: string) => void;
  onUnlink: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-1rem)] max-w-lg overflow-hidden p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Link to roadmap step</DialogTitle>
          <DialogDescription>
            Pick a step for &ldquo;{link?.title || "this link"}&rdquo;. You can change or remove it later.
          </DialogDescription>
        </DialogHeader>
        {open && link && (
          <StepLinkBody
            key={link.id}
            link={link}
            roadmaps={roadmaps}
            categoryNames={categoryNames}
            busy={busy}
            onSelect={onSelect}
            onUnlink={onUnlink}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function StepLinkBody({
  link,
  roadmaps,
  categoryNames,
  busy,
  onSelect,
  onUnlink,
  onClose,
}: {
  link: Pick<LinkBookmark, "id" | "title" | "roadmapId" | "stepId">;
  roadmaps: LearningRoadmap[];
  categoryNames?: Readonly<Record<string, string | undefined>> | ReadonlyMap<string, string>;
  busy?: boolean;
  onSelect: (roadmapId: string, stepId: string) => void;
  onUnlink: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = React.useState("");
  const deferredQuery = React.useDeferredValue(query);

  const options = React.useMemo<StepOption[]>(() => {
    const list: StepOption[] = [];
    for (const roadmap of roadmaps) {
      const roadmapLabel = categoryDisplayName(roadmap.categoryId, categoryNames);
      for (const step of roadmap.steps) {
        list.push({
          roadmapId: roadmap.id,
          stepId: stepRefFor(step),
          roadmapLabel,
          stepTitle: step.title,
          stepKind: step.kind,
        });
      }
    }
    return list;
  }, [roadmaps, categoryNames]);

  const filtered = React.useMemo(() => {
    const words = deferredQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return options;
    return options.filter((option) => {
      const haystack = `${option.roadmapLabel} ${option.stepTitle} ${option.stepKind ?? ""}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }, [options, deferredQuery]);

  const current = React.useMemo(() => {
    if (!link.roadmapId || link.stepId == null || link.stepId === "") return null;
    return options.find((option) => option.roadmapId === link.roadmapId && option.stepId === link.stepId) ?? null;
  }, [link, options]);

  return (
    <>
      {current && (
        <p className="rounded-md border border-accent/40 bg-accent/10 px-2.5 py-1.5 text-xs">
          Linked to {current.roadmapLabel}: {current.stepTitle}
        </p>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search roadmaps or steps"
          aria-label="Search roadmap steps"
          className="pl-8"
          autoFocus
        />
      </div>
      <div className="max-h-[50vh] space-y-1 overflow-y-auto rounded-md border border-border p-1.5">
        {filtered.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">
            {options.length === 0 ? "No roadmap steps yet." : "No roadmap steps match your search."}
          </p>
        ) : (
          filtered.map((option) => {
            const active = current?.roadmapId === option.roadmapId && current?.stepId === option.stepId;
            return (
              <button
                key={`${option.roadmapId}:${option.stepId}`}
                type="button"
                disabled={busy}
                aria-pressed={active}
                onClick={() => onSelect(option.roadmapId, option.stepId)}
                className={`flex min-h-(--control-h) w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${active ? "bg-secondary" : ""}`}
              >
                <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{option.stepTitle}</span>
                  <span className="block truncate text-xs text-muted-foreground">{option.roadmapLabel}</span>
                </span>
              </button>
            );
          })
        )}
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        {(link.stepId || link.roadmapId) ? (
          <Button type="button" variant="outline" onClick={onUnlink} disabled={busy}>
            <X /> Unlink from step
          </Button>
        ) : <span />}
        <Button type="button" variant="outline" onClick={onClose}>Close</Button>
      </div>
    </>
  );
}
