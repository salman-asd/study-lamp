"use client";

import * as React from "react";
import Link from "next/link";
import { Link2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { SyncDot } from "@/components/pwa/SyncDot";
import { domainOf, letterAvatar, safeOpenHref } from "@/lib/links";
import type { LinkStepRef } from "@/lib/linkStepRef";
import type { Category, LinkBookmark } from "@/types";
import { LinkCategoryChip } from "./LinkCategoryChip";
import { LinkItemMenu } from "./LinkItemMenu";

interface LinkCardProps {
  link: LinkBookmark;
  selected: boolean;
  anySelected: boolean;
  categories: Category[];
  categoryNames?: Readonly<Record<string, string | undefined>>;
  stepRef: LinkStepRef | null;
  onToggle: () => void;
  onEdit: () => void;
  onMoveToCategory: (categoryId: string | null) => void;
  onOpenStepDialog: () => void;
  onUnlinkStep: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onTagClick: (tag: string) => void;
}

/** Grid card for one saved link. The title link stretches over the whole card. */
export function LinkCard({
  link, selected, anySelected, categories, categoryNames, stepRef,
  onToggle, onEdit, onMoveToCategory, onOpenStepDialog, onUnlinkStep, onCopy, onDelete, onTagClick,
}: LinkCardProps) {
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
    <Card
      className={`group relative flex h-full min-w-0 flex-col p-3 transition-[border-color,box-shadow,background-color] duration-150 hover:border-ring/50 hover:shadow-sm ${selected ? "border-primary/60 bg-primary/5" : ""}`}
    >
      <div className="flex items-center gap-2">
        <div className={`relative z-10 flex h-(--control-h) w-(--control-h) shrink-0 items-center justify-center transition-opacity ${checkboxClass}`}>
          <Checkbox
            checked={selected}
            onCheckedChange={onToggle}
            aria-label={`Select ${title}`}
          />
        </div>
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-secondary font-display text-base font-semibold text-foreground"
        >
          {letterAvatar(link.url)}
        </span>
        <div className="ml-auto -mr-1.5">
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
      </div>

      <div className="mt-2 flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-start gap-1.5">
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 break-words text-sm font-medium line-clamp-2 after:absolute after:inset-0 after:content-[''] hover:underline"
            >
              {title}
            </a>
          ) : (
            <span className="min-w-0 break-words text-sm font-medium line-clamp-2">{title}</span>
          )}
          <SyncDot kind="link" id={link.id} className="relative z-10 mt-1" />
        </div>
        {domain && <p className="mt-0.5 truncate text-xs text-muted-foreground">{domain}</p>}
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <LinkCategoryChip link={link} categoryNames={categoryNames} />
          {stepRef && (
            <Link
              href={stepRef.href}
              className="relative z-10 inline-flex max-w-full items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-1.5 py-px text-xs leading-4 font-medium text-foreground hover:bg-accent/20"
            >
              <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">Roadmap: {stepRef.roadmapLabel} · {stepRef.label}</span>
            </Link>
          )}
        </div>

        <div className="mt-auto space-y-1.5 pt-2">
          {link.note && <p className="line-clamp-2 text-xs text-muted-foreground">{link.note}</p>}
          {visibleTags.length > 0 && (
            <div className="relative z-10 flex flex-wrap items-center gap-1">
              {visibleTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onTagClick(tag)}
                  className="max-w-full truncate rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground transition-colors hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`Filter by tag ${tag}`}
                >
                  #{tag}
                </button>
              ))}
              {extraTags > 0 && (
                <span
                  className="rounded-full border border-border px-1.5 py-0.5 text-xs text-muted-foreground"
                  title={tags.slice(3).map((tag) => `#${tag}`).join(" ")}
                >
                  +{extraTags}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
