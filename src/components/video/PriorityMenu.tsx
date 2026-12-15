"use client";

import { Flag } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import type { PriorityLevel } from "@/types";

const OPTIONS: { level: Exclude<PriorityLevel, null>; label: string; color: string }[] = [
  { level: "high", label: "High priority", color: "text-priorityHigh" },
  { level: "medium", label: "Medium priority", color: "text-priorityMedium" },
  { level: "low", label: "Low priority", color: "text-priorityLow" },
];

/**
 * Shared priority menu items so every video surface (row, card, playlist row)
 * offers the same choices and never drifts apart.
 */
export function PriorityMenuItems({
  priority,
  onSetPriority,
}: {
  priority: PriorityLevel | undefined;
  onSetPriority: (p: PriorityLevel) => void;
}) {
  return (
    <>
      {OPTIONS.map(({ level, label, color }) => (
        <DropdownMenuItem key={level} onClick={() => onSetPriority(level)}>
          <Flag className={`h-3.5 w-3.5 fill-current ${color}`} aria-hidden="true" /> {label}
        </DropdownMenuItem>
      ))}
      {priority && (
        <DropdownMenuItem onClick={() => onSetPriority(null)}>Clear priority</DropdownMenuItem>
      )}
    </>
  );
}
