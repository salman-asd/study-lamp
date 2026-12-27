"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SyncDot } from "@/components/pwa/SyncDot";
import { domainOf, letterAvatar, safeOpenHref } from "@/lib/links";
import type { LinkStepRef } from "@/lib/linkStepRef";
import type { Category, LinkBookmark } from "@/types";
import { LinkCategoryChip } from "./LinkCategoryChip";
import { LinkItemMenu } from "./LinkItemMenu";

/**
 * Compact list row: one line for the title, one for domain, category and
 * tags. The note is hidden on phones and "Open" becomes an icon-only button.
 */
export function LinkRow({
  link,
  selected,
  anySelected,
  categories,
  categoryNames,
  stepRef,
  onToggle,
  onEdit,
  onMoveToCategory,
  onOpenStepDialog,
  onUnlinkStep,
  onCopy,
  onDelete,
  onTagClick,
}: {
  link: LinkBookmark;
  selected: boolean;
  anySelected: boolean;
  categories: Category[];
  categoryNames?: Readonly<Record<string, string | undefined>> | ReadonlyMap<string, string>;
  stepRef: LinkStepRef | null;
  onToggle: () => void;
  onEdit: () => void;
  onMoveToCategory: (categoryId: string | null) => void;
  onOpenStepDialog: () => void;
  onUnlinkStep: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onTagClick: (tag: string) => void;
}) {
  const title = link.title || link.url;
  const href = safeOpenHref(link.url);
  const domain = domainOf(link.url);
  const tags = link.tags ?? [];
  const visibleTags = tags.slice(0, 3);
  const extraTags = tags.length - visibleTags.length;
  const showCheckbox = selected || anySelected;
  const checkboxClass = showCheckbox
    ? "opacity-100"
    : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100";

  return (
    <li
      className={`group flex min-w-0 items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 transition-colors hover:border-ring/40 ${selected ? "border-primary/60 bg-primary/5" : ""}`}
    >
      <div className={`-ml-1 flex h-(--control-h) w-(--control-h) shrink-0 items-center justify-center transition-opacity ${checkboxClass}`}>
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggle()}
          aria-label={`Select ${title}`}
        />
      </div>
      <span
        aria-hidden="true"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary font-display text-sm font-semibold text-foreground"
      >
        {letterAvatar(link.url)}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 truncate text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {title}
            </a>
          ) : (
            <span className="min-w-0 truncate text-sm font-medium">{title}</span>
          )}
          <SyncDot kind="link" id={link.id} className="shrink-0" />
        </div>

        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 overflow-hidden text-xs text-muted-foreground">
          {domain && <span className="min-w-0 shrink truncate">{domain}</span>}
          <LinkCategoryChip link={link} categoryNames={categoryNames} className="shrink-0" />
          {stepRef && (
            <Link
              href={stepRef.href}
              className="inline-flex min-w-0 shrink items-center gap-0.5 rounded-full border border-accent/40 bg-accent/10 px-1.5 py-px text-xs font-medium text-foreground hover:bg-accent/20"
            >
              <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate">{stepRef.roadmapLabel} · {stepRef.label}</span>
            </Link>
          )}
          {visibleTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => onTagClick(tag)}
              className="shrink-0 rounded-full bg-secondary px-1.5 py-px text-xs text-secondary-foreground transition-colors hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Filter by tag ${tag}`}
            >
              #{tag}
            </button>
          ))}
          {extraTags > 0 && (
            <span
              className="shrink-0 text-xs text-muted-foreground"
              title={tags.slice(3).map((tag) => `#${tag}`).join(" ")}
            >
              +{extraTags}
            </span>
          )}
        </div>

        {link.note && (
          <p className="mt-1 hidden truncate text-xs text-muted-foreground sm:block">{link.note}</p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {href && (
          <Button asChild variant="outline" size="icon" className="sm:w-auto sm:px-3">
            <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${title}`}>
              <span className="hidden sm:inline">Open</span>
              <ExternalLink />
            </a>
          </Button>
        )}
        <LinkItemMenu
          link={link}
          categories={categories}
          onEdit={onEdit}
          onMoveToCategory={onMoveToCategory}
          onOpenStepDialog={onOpenStepDialog}
          onUnlinkStep={onUnlinkStep}
          onCopy={onCopy}
          onDelete={onDelete}
        />
      </div>
    </li>
  );
}
