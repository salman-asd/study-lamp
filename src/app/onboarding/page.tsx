"use client";

import { MobileMenuButton } from "@/components/layout/MobileMenuButton";
import { Page } from "@/components/layout/PageHeader";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { HideBottomNav } from "@/components/layout/AppChromeContext";
import { AiLanguagePicker } from "@/components/ai/AiLanguagePicker";
import { useAiLanguage } from "@/hooks/useAiLanguage";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createCategory, listCategories } from "@/lib/firestore/categoriesTags";
import { getDefaultSubcategoriesForMain, validateCustomInterestName, validateCustomSubtopicName } from "@/lib/defaultTaxonomy";
import { normalizeUserInterests } from "@/lib/userInterests";
import type { Category, OnboardingRoadmapOffer, UserInterest } from "@/types";
import { ChevronRight, Check, SkipForward } from "lucide-react";
import { toast } from "sonner";
import { buildInterestSuggestion } from "@/lib/userInterests";
import { trackLearningEvent } from "@/lib/analytics";
import { usePlan } from "@/components/plan/PlanProvider";
import { getConnectivityState } from "@/lib/offline/connectivity";

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function OnboardingPage() {
  const router = useRouter();
  const { user, completeOnboarding } = useAuth();
  const plan = usePlan();
  const { language, languageForRequest, setLanguage, languageReady } = useAiLanguage();
  const [categories, setCategories] = React.useState<Category[]>([]);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [selectedSubtopics, setSelectedSubtopics] = React.useState<Record<string, string[]>>({});
  const [customSubtopicInputs, setCustomSubtopicInputs] = React.useState<Record<string, string>>({});
  const [subtopicSuggestions, setSubtopicSuggestions] = React.useState<Record<string, string | null>>({});
  const [subtopicSuggestionLoading, setSubtopicSuggestionLoading] = React.useState<Record<string, boolean>>({});
  const [otherInput, setOtherInput] = React.useState("");
  const [otherMode, setOtherMode] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [suggestedName, setSuggestedName] = React.useState<string | null>(null);
  const [suggestedCategoryId, setSuggestedCategoryId] = React.useState<string | null>(null);
  const [suggestionLoading, setSuggestionLoading] = React.useState(false);
  const suggestionTrayRefs = React.useRef<Record<string, HTMLDivElement | null>>({});
  const hydratedRef = React.useRef(false);
  const selectedCategories = React.useMemo(
    () => categories.filter((category) => selected.includes(category.id)),
    [categories, selected]
  );

  React.useEffect(() => {
    if (!user) return;
    listCategories(user.uid)
      .then((nextCategories) => setCategories(nextCategories))
      .catch((error: unknown) => console.error("Unable to load onboarding categories", error));
  }, [user]);

  // Fill the existing selection once from the shared plan snapshot.
  React.useEffect(() => {
    if (!plan.ready || hydratedRef.current) return;
    hydratedRef.current = true;
    const saved = plan.data.interests;
    setSelected(saved.map((item) => item.categoryId));
    setSelectedSubtopics(Object.fromEntries(saved.map((item) => [item.categoryId, item.subtopics ?? []])));
  }, [plan.ready, plan.data.interests]);

  React.useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      for (const [categoryId, ref] of Object.entries(suggestionTrayRefs.current)) {
        if (ref && !ref.contains(event.target as Node)) {
          setSubtopicSuggestions((prev) => ({ ...prev, [categoryId]: null }));
        }
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  async function resolveOtherSuggestion() {
    const trimmed = otherInput.trim();
    if (!user || !trimmed || !languageReady) return;
    if (getConnectivityState() !== "online" || (typeof navigator !== "undefined" && !navigator.onLine)) return;

    const validation = validateCustomInterestName(trimmed);
    if (!validation.valid) {
      toast.error(validation.reason || "Topic name is invalid.");
      return;
    }

    setSuggestionLoading(true);
    setSuggestedName(null);
    setSuggestedCategoryId(null);
    try {
      const response = await fetch("/api/ai/suggest-category-name", {
        method: "POST",
        headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ otherText: validation.normalized, language: languageForRequest }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || "Unable to suggest a category.");

      const suggestion = payload.suggestion ?? {};
      const built = buildInterestSuggestion(String(suggestion.cleanedName ?? validation.normalized), categories);
      setSuggestedName(built.cleanedName || suggestion.cleanedName || validation.normalized);
      setSuggestedCategoryId(built.matchingCategoryId ?? null);

      if (built.isDuplicate && built.matchingCategoryId) {
        toast.info(`This looks like “${built.matchingCategoryName}”. Use that instead.`);
      } else if (suggestion.cleanedName) {
        toast.success(`Did you mean “${suggestion.cleanedName}”?`);
      }
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Unable to suggest a category."));
    } finally {
      setSuggestionLoading(false);
    }
  }

  async function addCustomSubtopic(categoryId: string) {
    if (!languageReady) return;
    const value = customSubtopicInputs[categoryId] ?? "";
    const category = selectedCategories.find((item) => item.id === categoryId);
    const knownSubtopics = category ? getDefaultSubcategoriesForMain(category.name) : [];
    const validation = validateCustomInterestName(value);
    if (!validation.valid) {
      toast.error(validation.reason || "Subtopic name is invalid.");
      return;
    }

    if (knownSubtopics.some((topic) => topic.toLowerCase() === validation.normalized.toLowerCase())) {
      toast.error("Select this subtopic from the suggestions instead of adding a duplicate.");
      return;
    }

    if (getConnectivityState() !== "online" || (typeof navigator !== "undefined" && !navigator.onLine)) {
      const fallback = validateCustomSubtopicName(value, knownSubtopics);
      if (!fallback.valid) {
        toast.error(fallback.reason || "Please correct the subtopic spelling.");
        return;
      }
      setSelectedSubtopics((prev) => ({
        ...prev,
        [categoryId]: Array.from(new Set([...(prev[categoryId] ?? []), validation.normalized])),
      }));
      setCustomSubtopicInputs((prev) => ({ ...prev, [categoryId]: "" }));
      setSubtopicSuggestions((prev) => ({ ...prev, [categoryId]: null }));
      return;
    }

    setSubtopicSuggestionLoading((prev) => ({ ...prev, [categoryId]: true }));
    try {
      const response = await fetch("/api/ai/suggest-category-name", {
        method: "POST",
        headers: { Authorization: `Bearer ${await user!.getIdToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ otherText: validation.normalized, contextName: category?.name, candidateSubtopics: knownSubtopics, language: languageForRequest }),
      });
      const payload = await response.json().catch(() => ({}));
      const suggestion = String(payload?.suggestion?.cleanedName ?? "").trim();
      if (response.ok && suggestion && suggestion.toLowerCase() !== validation.normalized.toLowerCase()) {
        setSubtopicSuggestions((prev) => ({ ...prev, [categoryId]: suggestion }));
        toast.info("Please review the spelling suggestion before adding this subtopic.");
        return;
      }
      if (!response.ok && !validateCustomSubtopicName(value, knownSubtopics).valid) {
        toast.error(validateCustomSubtopicName(value, knownSubtopics).reason || "Please correct the subtopic spelling.");
        return;
      }

      setSelectedSubtopics((prev) => ({
        ...prev,
        [categoryId]: Array.from(new Set([...(prev[categoryId] ?? []), validation.normalized])),
      }));
      setCustomSubtopicInputs((prev) => ({ ...prev, [categoryId]: "" }));
      setSubtopicSuggestions((prev) => ({ ...prev, [categoryId]: null }));
    } catch {
      const fallback = validateCustomSubtopicName(value, knownSubtopics);
      if (!fallback.valid) {
        toast.error(fallback.reason || "Please correct the subtopic spelling.");
        return;
      }
      setSelectedSubtopics((prev) => ({ ...prev, [categoryId]: Array.from(new Set([...(prev[categoryId] ?? []), validation.normalized])) }));
      setCustomSubtopicInputs((prev) => ({ ...prev, [categoryId]: "" }));
    } finally {
      setSubtopicSuggestionLoading((prev) => ({ ...prev, [categoryId]: false }));
    }
  }

  /**
   * Hands off to the roadmap page with the interests the user just picked,
   * as a query param rather than a write. Nothing is generated here: a
   * roadmap costs an AI call and takes real time, and silently generating
   * one (or worse, generating one the user then has to delete) is the
   * surprising behavior. The roadmap page reads this param and shows an
   * explicit "generate this now?" offer.
   */
  function roadmapHandoffHref(interests: UserInterest[]): string {
    if (interests.length === 0) return "/roadmap";

    // The offer only carries ONE category. Rather than arbitrarily picking
    // (which would silently drop the rest of what they just chose), show the
    // prompt only when there's a single clear answer; a multi-interest user
    // lands on the roadmap page with their interests already saved and picks
    // there. They're told so via the toast below.
    if (interests.length > 1) return "/roadmap?from=onboarding";

    const categoryId = interests[0].categoryId;
    const category = categories.find((item) => item.id === categoryId);
    if (!category) return "/roadmap?from=onboarding";

    const offer: OnboardingRoadmapOffer = {
      categoryId,
      categoryName: category.name,
      level: interests[0].level ?? "basic",
    };
    return `/roadmap?from=onboarding&generate=${encodeURIComponent(JSON.stringify(offer))}`;
  }

  /** "Skip for now" — records that onboarding is done so the user isn't sent
   *  back here on every visit, and sends them to the dashboard, where the
   *  existing "choose your learning focus" prompt still lets them set
   *  interests later. Nothing is written to `interests`. */
  async function handleSkip() {
    if (!user) return;
    setSaving(true);
    try {
      await completeOnboarding();
      void trackLearningEvent(user.uid, "onboarding_skipped", {});
      router.replace("/dashboard");
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Unable to skip onboarding right now."));
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    if (!user) return;

    if (otherInput.trim()) {
      const validation = validateCustomInterestName(otherInput);
      if (!validation.valid) {
        toast.error(validation.reason || "Topic name is invalid.");
        return;
      }
    }

    setSaving(true);
    try {
      let customCategoryId: string | null = suggestedCategoryId;
      if (otherInput.trim() && !customCategoryId) {
        const validation = validateCustomInterestName(otherInput);
        customCategoryId = await createCategory(suggestedName || validation.normalized, user.uid);
      }

      const categoryIds = customCategoryId && !selected.includes(customCategoryId)
        ? [...selected, customCategoryId]
        : selected;
      const next = normalizeUserInterests(
        categoryIds.map((categoryId) => ({
          categoryId,
          level: null,
          subtopics: selectedSubtopics[categoryId] ?? [],
        }))
      );
      const previous = plan.data.interests;
      const ok = await plan.apply({ type: "set-interest", interests: next });
      if (!ok) return;
      await completeOnboarding();
      void trackLearningEvent(user.uid, "onboarding_completed", { interestCount: next.length });

      const previousIds = new Set(previous.map((item) => item.categoryId));
      for (const interest of next) {
        if (previousIds.has(interest.categoryId)) continue;
        const category = categories.find((item) => item.id === interest.categoryId);
        plan.emit({
          type: "interest-added",
          categoryId: interest.categoryId,
          level: interest.level ?? null,
          categoryName: category?.name ?? interest.categoryId,
        });
      }

      if (next.length > 1) {
        toast.success(`Saved ${next.length} topics. Pick one on the next screen to build its roadmap.`);
      } else {
        toast.success("Your interests were saved.");
      }
      router.replace(roadmapHandoffHref(next));
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Unable to save your interests."));
    } finally {
      setSaving(false);
    }
  }

  const allSelected = selected.length > 0 || !!otherInput.trim();

  return (
    <AppShell>
      <HideBottomNav />
      <MobileMenuButton className="mb-1" />
      <Page width="content" className="py-8">
        <div className="space-y-2">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-accent">Welcome</p>
          <h1 className="font-display text-lg font-semibold">Choose the topics you want to learn</h1>
          <p className="text-muted-foreground">Pick a few categories so Study Lamp can personalize your dashboard and recommendations.</p>
          <AiLanguagePicker value={language} onChange={setLanguage} disabled={!languageReady || suggestionLoading} />
        </div>

        <Card>
          <CardContent className="space-y-5 p-5">
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {categories.length === 0 && <p className="text-sm text-muted-foreground">No categories are available yet. Add some from settings or create a few to get started.</p>}
                {categories.map((category) => {
                  const active = selected.includes(category.id);
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => setSelected((prev) => active ? prev.filter((id) => id !== category.id) : [...prev, category.id])}
                      className={`rounded-full border px-3 py-2 text-sm transition ${active ? "border-accent bg-accent/10 text-accent" : "border-border bg-background text-foreground hover:border-accent/50"}`}
                    >
                      {active ? <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5" /> {category.name}</span> : category.name}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setOtherMode((prev) => !prev)}
                  className={`rounded-full border px-3 py-2 text-sm transition ${otherMode ? "border-accent bg-accent/10 text-accent" : "border-border bg-background text-foreground hover:border-accent/50"}`}
                >
                  {otherMode ? "Close Other" : "Other"}
                </button>
              </div>

              {selectedCategories.length > 0 && (
                <div className="space-y-3 rounded-xl border border-dashed border-border bg-muted/30 p-3">
                  <p className="text-sm font-medium text-foreground">Suggested subtopics</p>
                  {selectedCategories.map((category) => {
                    const subtopics = getDefaultSubcategoriesForMain(category.name);
                    return (
                      <div key={category.id} className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{category.name}</p>
                        <div className="flex flex-wrap gap-2">
                          {(selectedSubtopics[category.id] ?? []).filter((topic) => !subtopics.includes(topic)).map((topic) => (
                            <button
                              key={`${category.id}-custom-${topic}`}
                              type="button"
                              onClick={() => setSelectedSubtopics((prev) => ({ ...prev, [category.id]: (prev[category.id] ?? []).filter((item) => item !== topic) }))}
                              className="rounded-full border border-accent bg-accent/10 px-2.5 py-1.5 text-xs text-accent"
                              title="Remove custom subtopic"
                            >
                              {topic} ×
                            </button>
                          ))}
                          {subtopics.length === 0 ? (
                            <span className="text-xs text-muted-foreground">No default subtopics for this category yet.</span>
                          ) : (
                            subtopics.map((subtopic) => (
                              <button
                                key={`${category.id}-${subtopic}`}
                                type="button"
                                  onClick={() => setSelectedSubtopics((prev) => {
                                    const current = prev[category.id] ?? [];
                                    return {
                                      ...prev,
                                      [category.id]: current.includes(subtopic)
                                        ? current.filter((item) => item !== subtopic)
                                        : [...current, subtopic],
                                    };
                                  })}
                                  className={`rounded-full border px-2.5 py-1.5 text-xs transition ${selectedSubtopics[category.id]?.includes(subtopic) ? "border-accent bg-accent/10 text-accent" : "border-border bg-background text-foreground hover:border-accent hover:text-accent"}`}
                              >
                                  {selectedSubtopics[category.id]?.includes(subtopic) && <Check className="mr-1 inline h-3 w-3" />}
                                  {subtopic}
                              </button>
                            ))
                          )}
                        </div>
                        <div className="flex gap-2">
                          <Input
                            value={customSubtopicInputs[category.id] ?? ""}
                            onChange={(event) => setCustomSubtopicInputs((prev) => ({ ...prev, [category.id]: event.target.value }))}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                if (!subtopicSuggestionLoading[category.id]) void addCustomSubtopic(category.id);
                              }
                            }}
                            placeholder="Other subtopic"
                          />
                          <Button type="button" variant="outline" onClick={() => void addCustomSubtopic(category.id)} disabled={subtopicSuggestionLoading[category.id]}>
                            {subtopicSuggestionLoading[category.id] ? "Checking…" : "Add"}
                          </Button>
                        </div>
                        {(subtopicSuggestionLoading[category.id] || subtopicSuggestions[category.id]) && (
                          <div
                            ref={(element) => { suggestionTrayRefs.current[category.id] = element; }}
                            className="rounded-md border border-accent/30 bg-accent/5 p-2 text-xs text-accent"
                          >
                            {subtopicSuggestionLoading[category.id] ? "Checking spelling…" : (
                              <button
                                type="button"
                                className="font-medium hover:underline"
                                onClick={() => {
                                  const suggestion = subtopicSuggestions[category.id];
                                  if (!suggestion) return;
                                  setSelectedSubtopics((prev) => ({
                                    ...prev,
                                    [category.id]: Array.from(new Set([...(prev[category.id] ?? []), suggestion])),
                                  }));
                                  setCustomSubtopicInputs((prev) => ({ ...prev, [category.id]: "" }));
                                }}
                              >
                                {selectedSubtopics[category.id]?.includes(subtopicSuggestions[category.id] ?? "")
                                  ? `Added “${subtopicSuggestions[category.id]}”`
                                  : `Add “${subtopicSuggestions[category.id]}” to selected subtopics`}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {otherMode && (
              <div className="space-y-2">
                <label className="text-sm font-medium">Tell us another topic</label>
                <div className="flex gap-2">
                  <Input
                    value={otherInput}
                    onChange={(event) => setOtherInput(event.target.value)}
                    onBlur={() => void resolveOtherSuggestion()}
                    placeholder="e.g. Computer vision"
                  />
                  <Button type="button" variant="secondary" onClick={() => void resolveOtherSuggestion()} disabled={suggestionLoading || !otherInput.trim()}>
                    {suggestionLoading ? "Checking…" : "Check"}
                  </Button>
                </div>
                {suggestedName && (
                  <p className="text-sm text-accent">
                    {suggestedCategoryId ? `This looks like “${suggestedName}” — we’ll use that matching category.` : `Did you mean “${suggestedName}”? This suggestion will be reviewed before becoming a category.`}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button variant="ghost" onClick={() => void handleSkip()} disabled={saving}>
                <SkipForward className="mr-2 h-4 w-4" /> Skip for now
              </Button>
              <Button onClick={() => void handleSave()} disabled={!allSelected || saving} loading={saving}>
                {saving ? "Saving…" : "Continue"}
                <ChevronRight className="ml-2 h-4 w-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      </Page>
    </AppShell>
  );
}
