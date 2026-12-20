"use client";

import * as React from "react";
import { toast } from "sonner";
import { getConnectivityState } from "@/lib/offline/connectivity";
import { useAuth } from "@/components/auth/AuthProvider";
import { usePlan } from "@/components/plan/PlanProvider";
import { useAiLanguage } from "@/hooks/useAiLanguage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createCategory } from "@/lib/firestore/categoriesTags";
import { validateCustomInterestName } from "@/lib/defaultTaxonomy";
import { ClarifyInterestOptions } from "@/app/roadmap/components/ClarifyInterestOptions";
import type { Category } from "@/types";

interface ClarifyOption {
  label: string;
  description: string;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Shared "Add interest" dialog (v13.1 IR5). Used by Settings -> Interests and
 * the Roadmap page shortcut so interests are created in exactly one way.
 */
export function AddInterestDialog({
  open,
  onOpenChange,
  categories,
  onCreated,
  initialName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: Category[];
  onCreated?: (categoryId: string, categoryName: string, created: boolean) => void;
  initialName?: string;
}) {
  const { user } = useAuth();
  const plan = usePlan();
  const { languageForRequest } = useAiLanguage();
  const [name, setName] = React.useState(initialName ?? "");
  const [options, setOptions] = React.useState<ClarifyOption[] | null>(null);
  const [pendingName, setPendingName] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [creating, setCreating] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setName(initialName ?? "");
    setOptions(null);
    setPendingName("");
  }, [open, initialName]);

  async function createInterest(rawName: string) {
    if (!user) return;
    const validation = validateCustomInterestName(rawName);
    if (!validation.valid) {
      toast.error(validation.reason || "Topic name is invalid.");
      return;
    }
    const normalized = validation.normalized;
    setCreating(true);
    try {
      const existing = categories.find(
        (category) => category.name.trim().toLowerCase() === normalized.toLowerCase()
      );
      if (existing) {
        if (plan.data.interests.some((interest) => interest.categoryId === existing.id)) {
          toast.info(`${existing.name} is already in your interests.`);
          onOpenChange(false);
          return;
        }
        const ok = await plan.apply({ type: "add-interest", categoryId: existing.id, level: null });
        if (!ok) return;
        onCreated?.(existing.id, existing.name, false);
        plan.emit({
          type: "interest-added",
          categoryId: existing.id,
          level: null,
          categoryName: existing.name,
        });
        toast.success(`${existing.name} added to your interests.`);
        onOpenChange(false);
        return;
      }

      const categoryId = await createCategory(normalized, user.uid);
      const ok = await plan.apply({ type: "add-interest", categoryId, level: null });
      if (!ok) return;
      onCreated?.(categoryId, normalized, true);
      plan.emit({ type: "interest-added", categoryId, level: null, categoryName: normalized });
      toast.success(`${normalized} added to your interests.`);
      onOpenChange(false);
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Unable to add this topic."));
    } finally {
      setCreating(false);
    }
  }

  async function submitName(rawName: string) {
    if (!user || submitting || creating) return;
    const validation = validateCustomInterestName(rawName);
    if (!validation.valid) {
      toast.error(validation.reason || "Topic name is invalid.");
      return;
    }
    const normalized = validation.normalized;
    if (getConnectivityState() === "online" && (typeof navigator === "undefined" || navigator.onLine)) {
      setSubmitting(true);
      try {
        const idToken = await user.getIdToken();
        const response = await fetch("/api/ai/roadmap/clarify", {
          method: "POST",
          headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ name: normalized, kind: "topic", language: languageForRequest }),
        });
        const result = await response.json().catch(() => ({ ambiguous: false }));
        if (response.ok && result?.ambiguous && Array.isArray(result.options) && result.options.length > 0) {
          setOptions(
            result.options
              .filter((item: unknown): item is ClarifyOption =>
                !!item && typeof item === "object" && typeof (item as ClarifyOption).label === "string"
              )
              .map((item: ClarifyOption) => ({
                label: item.label,
                description: typeof item.description === "string" ? item.description : "",
              }))
          );
          setPendingName(normalized);
          return;
        }
      } catch {
        // Best-effort clarification: fall through and create the interest as typed.
      } finally {
        setSubmitting(false);
      }
    }
    await createInterest(normalized);
  }

  function handlePick(optionName: string) {
    setOptions(null);
    void createInterest(optionName);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add an interest</DialogTitle>
          <DialogDescription>
            Pick the topic you want to learn. It becomes a row on this page and can get its own
            roadmap at Basic, Intermediate or Advanced level.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submitName(name);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="add-interest-name">Topic name</Label>
            <Input
              id="add-interest-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (options) setOptions(null);
              }}
              placeholder="e.g. Product design"
              autoFocus
              disabled={submitting || creating}
            />
            <p className="text-xs text-muted-foreground">
              Existing topics are reused; a new name creates a custom topic in your Categories.
            </p>
          </div>

          {options && options.length > 0 && (
            <ClarifyInterestOptions
              options={options}
              pendingName={pendingName}
              onPick={handlePick}
            />
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting || creating}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!name.trim() || submitting || creating}
              loading={submitting || creating}
              loadingText={submitting ? "Checking..." : "Adding..."}
            >
              Add interest
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
