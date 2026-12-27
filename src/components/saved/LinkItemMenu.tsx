"use client";

import * as React from "react";
import { CheckSquare, Copy, FolderInput, Link2, MoreHorizontal, PencilLine, Pin, PinOff, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Category, LinkBookmark } from "@/types";

/**
 * The "⋯" actions shared by grid cards and list rows: edit, move to a
 * category (or Uncategorized), link to a roadmap step (searchable dialog),
 * copy and delete.
 */
export function LinkItemMenu({
  link,
  selected,
  categories,
  onToggleSelect,
  onTogglePin,
  onEdit,
  onMoveToCategory,
  onOpenStepDialog,
  onUnlinkStep,
  onCopy,
  onDelete,
  triggerClassName,
}: {
  link: LinkBookmark;
  selected: boolean;
  categories: Category[];
  onToggleSelect: () => void;
  onTogglePin: () => void;
  onEdit: () => void;
  onMoveToCategory: (categoryId: string | null) => void;
  onOpenStepDialog: () => void;
  onUnlinkStep: () => void;
  onCopy: () => void;
  onDelete: () => void;
  triggerClassName?: string;
}) {
  const linkedToStep = Boolean(link.stepId || link.roadmapId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={`Actions for ${link.title || link.url}`}
          className={`relative z-10 ${triggerClassName ?? ""}`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={onToggleSelect}>
          <CheckSquare className="h-4 w-4" /> {selected ? "Deselect" : "Select"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onTogglePin}>
          {link.pinned ? (
            <>
              <PinOff className="h-4 w-4" /> Unpin
            </>
          ) : (
            <>
              <Pin className="h-4 w-4" /> Pin to top
            </>
          )}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onEdit}>
          <PencilLine className="h-4 w-4" /> Edit
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <FolderInput className="h-4 w-4" /> Move to category
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-72 w-56 max-w-[calc(100vw-1rem)] overflow-y-auto">
            <DropdownMenuItem onSelect={() => onMoveToCategory(null)}>
              <span className="min-w-0 flex-1 truncate">Uncategorized</span>
              {!link.categoryId && <span className="text-xs text-muted-foreground">current</span>}
            </DropdownMenuItem>
            {categories.length > 0 && <DropdownMenuSeparator />}
            {categories.length === 0 && <DropdownMenuItem disabled>No categories yet</DropdownMenuItem>}
            {categories.map((category) => (
              <DropdownMenuItem key={category.id} onSelect={() => onMoveToCategory(category.id)}>
                <span className="min-w-0 flex-1 truncate">{category.name}</span>
                {link.categoryId === category.id && <span className="text-xs text-muted-foreground">current</span>}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onSelect={onOpenStepDialog}>
          <Link2 className="h-4 w-4" /> Link to roadmap step
        </DropdownMenuItem>
        {linkedToStep && (
          <DropdownMenuItem onSelect={onUnlinkStep}>
            <X className="h-4 w-4" /> Unlink from step
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onCopy}>
          <Copy className="h-4 w-4" /> Copy link
        </DropdownMenuItem>
        <DropdownMenuItem className="text-destructive" onSelect={onDelete}>
          <Trash2 className="h-4 w-4" /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
