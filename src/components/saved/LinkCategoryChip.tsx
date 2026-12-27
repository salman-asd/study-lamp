"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { AppTooltip } from "@/components/ui/tooltip";
import { resolveCategoryName } from "@/lib/links";
import type { LinkBookmark } from "@/types";
import { cn } from "@/lib/utils";

/**
 * Category chip for a saved link. A link without a category, or whose category
 * no longer exists, reads "Uncategorized".
 */
export function LinkCategoryChip({
  link,
  categoryNames,
  className,
}: {
  link: Pick<LinkBookmark, "categoryId">;
  categoryNames?: Readonly<Record<string, string | undefined>> | ReadonlyMap<string, string>;
  className?: string;
}) {
  const name = resolveCategoryName(link.categoryId, categoryNames);
  if (name) {
    return (
      <AppTooltip label={name}>
        <Badge variant="secondary" className={cn("max-w-full", className)}>
          <span className="truncate">{name}</span>
        </Badge>
      </AppTooltip>
    );
  }
  return (
    <Badge variant="outline" className={cn("max-w-full text-muted-foreground", className)}>
      Uncategorized
    </Badge>
  );
}
