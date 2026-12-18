"use client";

import * as React from "react";
import { AlertTriangle, Info, ShieldCheck, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { usePlan } from "@/components/plan/PlanProvider";

/** Optional clickable fix per issue, backed by plan.apply(fix). */
export function PlanHealthList({
  limit = 5,
  className = "",
}: {
  limit?: number;
  className?: string;
}) {
  const { state, apply } = usePlan();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const issues = state.issues.slice(0, limit);
  if (issues.length === 0) return null;

  async function applyFix(issueId: string) {
    const issue = state.issues.find((item) => item.id === issueId);
    if (!issue) return;
    setBusyId(issueId);
    try {
      await apply(issue.fix);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ul className={`space-y-2 ${className}`}>
      {issues.map((issue) => {
        const info = issue.severity === "info";
        const Icon = info ? Info : AlertTriangle;
        const hasFix = issue.fix.apply.length > 0;
        const busy = busyId === issue.id;
        return (
          <li key={issue.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs">
            <span className="flex min-w-0 flex-1 items-start gap-2">
              <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${info ? "text-muted-foreground" : "text-amber-600 dark:text-amber-400"}`} />
              <span>{issue.message}</span>
            </span>
            {hasFix && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 shrink-0 px-2 text-xs"
                disabled={busy}
                onClick={() => void applyFix(issue.id)}
              >
                <Wrench className="mr-1 h-3 w-3" /> {busy ? "Applying…" : "Fix"}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Roadmap header badge; expandable to the compact fix list. */
export function PlanHealthBadge() {
  const { state, loading } = usePlan();
  if (loading) return null;
  const issues = state.issues;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  return (
    <details className="group relative">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted/50">
        <ShieldCheck className={`h-3.5 w-3.5 ${warnings > 0 ? "text-amber-600 dark:text-amber-400" : "text-accent"}`} />
        Plan health
        <Badge variant={warnings > 0 ? "secondary" : "outline"} className="h-5 px-1.5 text-[10px]">
          {issues.length}
        </Badge>
      </summary>
      <div className="absolute right-0 z-30 mt-2 w-80 max-w-[90vw] rounded-lg border border-border bg-card p-3 shadow-lg">
        {issues.length === 0 ? (
          <p className="text-xs text-muted-foreground">Your interests, roadmap and goals agree.</p>
        ) : (
          <PlanHealthList limit={8} />
        )}
      </div>
    </details>
  );
}
