"use client";

import * as React from "react";
import { Check, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePlan } from "@/components/plan/PlanProvider";
import type { Proposal } from "@/lib/planSync";

/**
 * Inline sync suggestions (at most 3 at once). Nothing is written until Apply
 * is clicked; Dismiss stays in memory for this session and "Don't suggest
 * again" (rule 12 only) persists in generalPrefs.hiddenSuggestions.
 */
export function PlanSuggestions({
  max = 3,
  className = "",
}: {
  max?: number;
  className?: string;
}) {
  const { suggestions, apply, dismissSuggestion, hideSuggestion } = usePlan();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const visible = suggestions.slice(0, max);
  if (visible.length === 0) return null;

  async function handleApply(proposal: Proposal) {
    setBusyId(proposal.id);
    try {
      await apply(proposal);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className={`space-y-2 rounded-lg border border-accent/30 bg-accent/5 p-3 ${className}`} aria-label="Plan suggestions">
      <div className="flex items-center gap-1.5 text-xs font-medium text-accent">
        <Sparkles className="h-3.5 w-3.5" /> Suggestions to keep your plan in sync
      </div>
      <ul className="space-y-2">
        {visible.map((proposal) => {
          const busy = busyId === proposal.id;
          return (
            <li key={proposal.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-2 text-xs">
              <span className="min-w-0 flex-1">{proposal.message}</span>
              <div className="flex shrink-0 flex-wrap items-center gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                  disabled={busy}
                  onClick={() => void handleApply(proposal)}
                >
                  <Check className="mr-1 h-3 w-3" /> {busy ? "Applying…" : "Apply"}
                </Button>
                {proposal.rule === 12 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    disabled={busy}
                    onClick={() => void hideSuggestion(proposal)}
                  >
                    Don&apos;t suggest again
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-1.5 text-xs"
                  disabled={busy}
                  aria-label="Dismiss suggestion"
                  onClick={() => dismissSuggestion(proposal)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
