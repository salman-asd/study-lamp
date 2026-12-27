"use client";

import * as React from "react";
import Link from "next/link";
import { Link2, Pin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { AppTooltip } from "@/components/ui/tooltip";
import { SyncDot } from "@/components/pwa/SyncDot";
import { domainOf, safeOpenHref } from "@/lib/links";
import type { LinkStepRef } from "@/lib/linkStepRef";
import type { Category, LinkBookmark } from "@/types";
import { ClampedTitleTooltip } from "./ClampedTitleTooltip";
import { LinkCategoryChip } from "./LinkCategoryChip";
import { LinkItemMenu } from "./LinkItemMenu";
import { LinkSiteIcon } from "./LinkSiteIcon";

interface LinkCardProps {
  link: LinkBookmark;
  selected: boolean;
  anySelected: boolean;
  categories: Category[];
  categoryNames?: Readonly<Record<string, string | undefined>>;
  stepRef: LinkStepRef | null;
  onToggle: () => void;
  onTogglePin: () => void;
  onEdit: () => void;
  onMoveToCategory: (categoryId: string | null) => void;
  onOpenStepDialog: () => void;
  onUnlinkStep: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onTagClick: (tag: string) => void;
}

/**
 * Compact grid card for one saved link. Normally clicking the card opens the
 * bookmark; once at least one bookmark is checked (`anySelected`), clicking
 * anywhere on a card toggles its selection instead.
 */
export function LinkCard({
  link, selected, anySelected, categories, categoryNames, stepRef,
  onToggle, onTogglePin, onEdit, onMoveToCategory, onOpenStepDialog, onUnlinkStep, onCopy, onDelete, onTagClick,
}: LinkCardProps) {
  const title = link.title || link.url;
  const href = safeOpenHref(link.url);
  const domain = domainOf(link.url);
  const tags = link.tags ?? [];
  const visibleTags = tags.slice(0, 3);
  const extraTags = tags.length - visibleTags.length;
  const hasTags = visibleTags.length > 0;
  const hasNote = Boolean(link.note);
  const reserveCheckboxSpace = anySelected ? "pr-8" : "";

  return (
    <Card
      className={`group relative flex h-full min-w-0 flex-col p-2.5 transition-[border-color,box-shadow,background-color] duration-150 hover:border-ring/50 hover:shadow-sm has-[.card-link:focus-visible]:ring-2 has-[.card-link:focus-visible]:ring-ring ${anySelected ? "cursor-pointer" : ""} ${selected ? "border-primary/60 bg-primary/5" : link.pinned ? "border-accent/50" : ""}`}
    >
      {anySelected && (
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={selected}
          aria-label={selected ? `Deselect ${title}` : `Select ${title}`}
          className="card-link absolute inset-0 z-0 cursor-pointer rounded-lg focus-visible:outline-none"
        />
      )}

      <div className="flex min-w-0 items-center gap-2">
        <LinkSiteIcon url={link.url} size="md" />
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {anySelected ? (
            <ClampedTitleTooltip
              title={title}
              lines={2}
              onClick={onToggle}
              className="flex-1 cursor-pointer text-[13px] font-medium leading-snug"
            />
          ) : href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="card-link group/title min-w-0 flex-1 focus-visible:outline-none after:absolute after:inset-0 after:content-['']"
            >
              <ClampedTitleTooltip
                title={title}
                lines={2}
                className="text-[13px] font-medium leading-snug group-hover/title:underline group-focus-visible/title:underline"
              />
            </a>
          ) : (
            <ClampedTitleTooltip
              title={title}
              lines={2}
              className="flex-1 text-[13px] font-medium leading-snug"
            />
          )}
          <SyncDot kind="link" id={link.id} className="relative z-10 shrink-0" />
        </div>
        <div className="-mr-1 flex shrink-0 items-center">
          {link.pinned && (
            <AppTooltip label="Pinned bookmark — click to unpin" disabled={anySelected}>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                tabIndex={anySelected ? -1 : undefined}
                aria-label={`Unpin ${title}`}
                onClick={onTogglePin}
                className={`relative z-10 text-accent hover:text-accent ${anySelected ? "pointer-events-none" : ""}`}
              >
                <Pin className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              </Button>
            </AppTooltip>
          )}
          <LinkItemMenu
            link={link}
            selected={selected}
            categories={categories}
            onToggleSelect={onToggle}
            onTogglePin={onTogglePin}
            onEdit={onEdit}
            onMoveToCategory={onMoveToCategory}
            onOpenStepDialog={onOpenStepDialog}
            onUnlinkStep={onUnlinkStep}
            onCopy={onCopy}
            onDelete={onDelete}
          />
        </div>
      </div>

      <div className="mt-1.5 flex min-w-0 flex-1 flex-col">
        {domain && <p className="truncate text-xs text-muted-foreground">{domain}</p>}
        <div className={`mt-1.5 flex flex-wrap items-center gap-1 ${!hasNote && !hasTags ? reserveCheckboxSpace : ""}`}>
          <LinkCategoryChip link={link} categoryNames={categoryNames} />
          {stepRef && (
            <Link
              href={stepRef.href}
              tabIndex={anySelected ? -1 : undefined}
              className={`inline-flex max-w-full items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-1.5 py-px text-xs leading-4 font-medium text-foreground hover:bg-accent/20 ${anySelected ? "pointer-events-none" : "relative z-10"}`}
            >
              <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">Roadmap: {stepRef.roadmapLabel} · {stepRef.label}</span>
            </Link>
          )}
        </div>

        {(hasNote || hasTags) && (
          <div className="mt-auto space-y-1.5 pt-1.5">
            {link.note && (
              <p className={`line-clamp-2 text-xs text-muted-foreground ${!hasTags ? reserveCheckboxSpace : ""}`}>
                {link.note}
              </p>
            )}
            {hasTags && (
              <div className={`flex flex-wrap items-center gap-1 ${reserveCheckboxSpace} ${anySelected ? "pointer-events-none" : "relative z-10"}`}>
                {visibleTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    tabIndex={anySelected ? -1 : undefined}
                    onClick={() => onTagClick(tag)}
                    className="max-w-full truncate rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground transition-colors hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Filter by tag ${tag}`}
                  >
                    #{tag}
                  </button>
                ))}
                {extraTags > 0 && (
                  <AppTooltip label={tags.slice(3).map((tag) => `#${tag}`).join(" ")} disabled={anySelected}>
                    <span className="rounded-full border border-border px-1.5 py-0.5 text-xs text-muted-foreground">
                      +{extraTags}
                    </span>
                  </AppTooltip>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {anySelected && (
        <div className="absolute bottom-1.5 right-1.5 z-10 flex h-(--control-h) w-(--control-h) items-center justify-center">
          <Checkbox
            checked={selected}
            onCheckedChange={onToggle}
            aria-label={`Select ${title}`}
          />
        </div>
      )}
    </Card>
  );
}
