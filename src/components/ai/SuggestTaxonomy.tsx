"use client";

import * as React from "react";
import { Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import type { TaxonomySuggestion } from "@/lib/ai/taxonomySuggestion";

/**
 * "Suggest with AI" for a category/folder and tags. Nothing is created or selected until the
 * student taps a suggestion. A suggestion disappears once it has been applied.
 */
export function SuggestTaxonomy({
  title, description = "", categoryNames, tagNames, categoryLabel = "Category",
  selectedCategory, selectedTags, onPickCategory, onPickTag,
}: {
  title: string;
  description?: string;
  categoryNames: string[];
  tagNames: string[];
  categoryLabel?: string;
  selectedCategory?: string | null;
  selectedTags: string[];
  onPickCategory: (name: string) => Promise<void> | void;
  onPickTag: (name: string) => Promise<void> | void;
}) {
  const { user } = useAuth();
  const [loading, setLoading] = React.useState(false);
  const [applying, setApplying] = React.useState(false);
  const [result, setResult] = React.useState<{ title: string; suggestion: TaxonomySuggestion } | null>(null);
  // A suggestion made for a different title is stale.
  const suggestion = result && result.title === title ? result.suggestion : null;

  async function suggest() {
    if (!user || loading) return;
    setLoading(true);
    try {
      const response = await fetch("/api/ai/suggest-taxonomy", {
        method: "POST",
        headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title, description, categories: categoryNames, tags: tagNames }),
      });
      const payload = (await response.json().catch(() => null)) as { suggestion?: TaxonomySuggestion; error?: string } | null;
      if (!response.ok || !payload?.suggestion) throw new Error(payload?.error || "Couldn't get a suggestion.");
      setResult({ title, suggestion: payload.suggestion });
      if (!payload.suggestion.category && payload.suggestion.tags.length === 0) toast.info("No suggestion for this title.");
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Couldn't get a suggestion.");
    } finally {
      setLoading(false);
    }
  }

  async function apply(action: () => Promise<void> | void) {
    setApplying(true);
    try {
      await action();
    } catch (error: unknown) {
      toast.error(error instanceof Error && error.message ? error.message : "Couldn't apply that suggestion.");
    } finally {
      setApplying(false);
    }
  }

  const has = (list: string[], name: string) => list.some((item) => item.toLowerCase() === name.toLowerCase());
  const category = suggestion?.category && suggestion.category.toLowerCase() !== (selectedCategory ?? "").toLowerCase()
    ? suggestion.category
    : null;
  const tags = suggestion?.tags.filter((tag) => !has(selectedTags, tag)) ?? [];

  return (
    <div className="space-y-1.5">
      <Button type="button" variant="outline" size="sm" onClick={suggest} disabled={!title.trim()} loading={loading} loadingText="Thinking…">
        <Sparkles /> Suggest with AI
      </Button>
      {!title.trim() && <p className="text-xs text-muted-foreground">Add a title first.</p>}
      {(category || tags.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Suggestions, tap to apply">
          {category && (
            <Button type="button" variant="secondary" size="sm" disabled={applying} onClick={() => apply(() => onPickCategory(category))}>
              <Plus /> {categoryLabel}: {category}{has(categoryNames, category) ? "" : " (new)"}
            </Button>
          )}
          {tags.map((tag) => (
            <Button key={tag} type="button" variant="secondary" size="sm" disabled={applying} onClick={() => apply(() => onPickTag(tag))}>
              <Plus /> #{tag}{has(tagNames, tag) ? "" : " (new)"}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
