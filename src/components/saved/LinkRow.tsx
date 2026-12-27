"use client";

import * as React from "react";
import Link from "next/link";
import { Link2, Pin } from "lucide-react";
import { Button } from "@/components/ui/button";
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

/**
 * Compact list row: one line for the title, one for domain, category and
 * tags. Checkboxes appear on the left only while selection mode is active
 * (`anySelected`); clicking anywhere on the row opens the link normally or
 * toggles selection in selection mode.
 */
export function LinkRow({
  link,
  selected,
  anySelected,
  categories,
  categoryNames,
  stepRef,
  onToggle,
  onTogglePin,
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
  onTogglePin: () => void;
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

  return (
    <li
      className={`group relative flex min-w-0 items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2 transition-colors hover:border-ring/40 has-[.row-link:focus-visible]:ring-2 has-[.row-link:focus-visible]:ring-ring ${anySelected ? "cursor-pointer" : ""} ${selected ? "border-primary/60 bg-primary/5" : link.pinned ? "border-accent/50" : "border-border"}`}
    >
      {anySelected && (
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={selected}
          aria-label={selected ? `Deselect ${title}` : `Select ${title}`}
          className="row-link absolute inset-0 z-0 cursor-pointer rounded-lg focus-visible:outline-none"
        />
      )}
      {anySelected && (
        <div className="relative z-10 -ml-1 flex h-(--control-h) w-(--control-h) shrink-0 items-center justify-center">
          <Checkbox
            checked={selected}
            onCheckedChange={() => onToggle()}
            aria-label={`Select ${title}`}
          />
        </div>
      )}
      <LinkSiteIcon url={link.url} size="lg" />

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          {anySelected ? (
            <ClampedTitleTooltip
              title={title}
              lines={1}
              onClick={onToggle}
              className="max-w-full cursor-pointer text-sm font-medium"
            />
          ) : href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="row-link group/title min-w-0 max-w-full focus-visible:outline-none after:absolute after:inset-0 after:content-['']"
            >
              <ClampedTitleTooltip
                title={title}
                lines={1}
                className="text-sm font-medium group-hover/title:underline group-focus-visible/title:underline"
              />
            </a>
          ) : (
            <ClampedTitleTooltip title={title} lines={1} className="max-w-full text-sm font-medium" />
          )}
          <SyncDot kind="link" id={link.id} className="relative z-10 shrink-0" />
        </div>

        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 overflow-hidden text-xs text-muted-foreground">
          {domain && <span className="min-w-0 shrink truncate">{domain}</span>}
          <LinkCategoryChip link={link} categoryNames={categoryNames} className="shrink-0" />
          {stepRef && (
            <Link
              href={stepRef.href}
              tabIndex={anySelected ? -1 : undefined}
              className={`inline-flex min-w-0 shrink items-center gap-0.5 rounded-full border border-accent/40 bg-accent/10 px-1.5 py-px text-xs font-medium text-foreground hover:bg-accent/20 ${anySelected ? "pointer-events-none" : "relative z-10"}`}
            >
              <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate">{stepRef.roadmapLabel} · {stepRef.label}</span>
            </Link>
          )}
          {visibleTags.map((tag) => (
            <button
              key={tag}
              type="button"
              tabIndex={anySelected ? -1 : undefined}
              onClick={() => onTagClick(tag)}
              className={`shrink-0 rounded-full bg-secondary px-1.5 py-px text-xs text-secondary-foreground transition-colors hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${anySelected ? "pointer-events-none" : "relative z-10"}`}
              aria-label={`Filter by tag ${tag}`}
            >
              #{tag}
            </button>
          ))}
          {extraTags > 0 && (
            <AppTooltip label={tags.slice(3).map((tag) => `#${tag}`).join(" ")} disabled={anySelected}>
              <span className="shrink-0 text-xs text-muted-foreground">
                +{extraTags}
              </span>
            </AppTooltip>
          )}
        </div>

        {link.note && (
          <p className="mt-1 hidden truncate text-xs text-muted-foreground sm:block">{link.note}</p>
        )}
      </div>

      <div className="relative z-10 flex shrink-0 items-center">
        {link.pinned && (
          <AppTooltip label="Pinned bookmark — click to unpin" disabled={anySelected}>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              tabIndex={anySelected ? -1 : undefined}
              aria-label={`Unpin ${title}`}
              onClick={onTogglePin}
              className={`text-accent hover:text-accent ${anySelected ? "pointer-events-none" : ""}`}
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
    </li>
  );
}
