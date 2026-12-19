"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Plus, RefreshCw, Sparkles, Target, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { AiLanguagePicker } from "@/components/ai/AiLanguagePicker";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { TourChip } from "@/components/tour/TourChip";
import { PageInfo } from "@/components/shared/PageInfo";
import { GuideCard, GuideList, GuideSection } from "@/components/shared/GuideCard";
import { useAiLanguage } from "@/hooks/useAiLanguage";
import { usePlan } from "@/components/plan/PlanProvider";
import { PlanSuggestions } from "@/components/plan/PlanSuggestions";
import { AddInterestDialog } from "@/components/interests/AddInterestDialog";
import { createCategory, listCategories } from "@/lib/firestore/categoriesTags";
import {
  DEFAULT_TAXONOMY,
  getDefaultSubcategoriesForMain,
  validateCustomInterestName,
  validateCustomSubtopicName,
} from "@/lib/defaultTaxonomy";
import { phaseProgress } from "@/lib/roadmapModel";
import type { PlanInterestState } from "@/lib/planState";
import { DEVELOPER_ROADMAP_TOPICS, developerRoadmapUrl, resolveDeveloperRoadmapSlug } from "@/lib/roadmapReference";
import type { Category, RoadmapLevel, UserInterest } from "@/types";

const LEVELS: RoadmapLevel[] = ["basic", "intermediate", "advanced"];
const LEVEL_LABELS: Record<RoadmapLevel, string> = {
  basic: "Basic",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function topicLabel(slug: string | null | undefined): string | null {
  if (!slug) return null;
  return DEVELOPER_ROADMAP_TOPICS.find((topic) => topic.slug === slug)?.label ?? slug;
}

/** What the picker/status shows for an interest: explicit slug, "AI only", or auto-match. */
function effectiveReference(
  interest: UserInterest,
  categoryName: string
): { slug: string | null; label: string; explicit: boolean } {
  if (interest.referenceSlug === null) {
    return { slug: null, label: "None / AI only", explicit: true };
  }
  if (typeof interest.referenceSlug === "string" && interest.referenceSlug.trim()) {
    return {
      slug: interest.referenceSlug,
      label: topicLabel(interest.referenceSlug) ?? interest.referenceSlug,
      explicit: true,
    };
  }
  const auto = resolveDeveloperRoadmapSlug(categoryName, interest.subtopics ?? []);
  if (!auto) return { slug: null, label: "AI only (no roadmap.sh match)", explicit: false };
  return { slug: auto.slug, label: auto.label, explicit: false };
}

export default function InterestsSettingsPage() {
  return (
    <RequireAuth>
      <InterestsContent />
    </RequireAuth>
  );
}

function InterestsContent() {
  const { user } = useAuth();
  const plan = usePlan();
  const { language, languageForRequest, setLanguage, languageReady } = useAiLanguage();
  const [categories, setCategories] = React.useState<Category[]>([]);
  const [categoriesLoading, setCategoriesLoading] = React.useState(true);
  const [addOpen, setAddOpen] = React.useState(false);
  const [generatingId, setGeneratingId] = React.useState<string | null>(null);
  const [removingId, setRemovingId] = React.useState<string | null>(null);
  const [starterLoading, setStarterLoading] = React.useState<string | null>(null);

  const [customSubtopicInputs, setCustomSubtopicInputs] = React.useState<Record<string, string>>({});
  const [subtopicSuggestions, setSubtopicSuggestions] = React.useState<Record<string, string | null>>({});
  const [subtopicSuggestionLoading, setSubtopicSuggestionLoading] = React.useState<Record<string, boolean>>({});

  const [pickerCategoryId, setPickerCategoryId] = React.useState<string | null>(null);
  const [pickerQuery, setPickerQuery] = React.useState("");
  const [savingReference, setSavingReference] = React.useState(false);

  const interests = plan.data.interests;
  const loading = categoriesLoading || plan.loading || !plan.ready;

  const loadCategories = React.useCallback(async (uid: string) => {
    setCategoriesLoading(true);
    try {
      const next = await listCategories(uid);
      setCategories(next);
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Failed to load your interests."));
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      void loadCategories(user.uid);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [user, loadCategories]);

  const categoryById = React.useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories]
  );
  const entryByCategory = React.useMemo(
    () => new Map(plan.state.entries.map((entry) => [entry.interest.categoryId, entry])),
    [plan.state.entries]
  );

  const starters = React.useMemo(() => {
    const topics = DEFAULT_TAXONOMY[0]?.subcategories ?? [];
    return topics.slice(0, 3);
  }, []);

  async function saveLevel(interest: UserInterest, level: RoadmapLevel) {
    if (interest.level === level) return;
    const categoryName = categoryById.get(interest.categoryId)?.name ?? interest.categoryId;
    const ok = await plan.apply({
      type: "set-interest-level",
      categoryId: interest.categoryId,
      level,
    });
    if (!ok) return;
    plan.emit({
      type: "interest-level-changed",
      categoryId: interest.categoryId,
      fromLevel: interest.level ?? null,
      toLevel: level,
      categoryName,
    });
    toast.success(`${categoryName} level set to ${LEVEL_LABELS[level]}.`);
  }

  async function saveSubtopics(interest: UserInterest, subtopics: string[], categoryName: string) {
    const before = interest.subtopics ?? [];
    const ok = await plan.apply({
      type: "set-interest-subtopics",
      categoryId: interest.categoryId,
      subtopics,
    });
    if (!ok) return;
    const beforeSet = new Set(before.map((item) => item.trim()).filter(Boolean));
    const afterSet = new Set(subtopics.map((item) => item.trim()).filter(Boolean));
    for (const added of afterSet) {
      if (!beforeSet.has(added)) {
        plan.emit({ type: "subtopic-added", categoryId: interest.categoryId, subtopic: added });
      }
    }
    for (const removed of beforeSet) {
      if (!afterSet.has(removed)) {
        plan.emit({ type: "subtopic-removed", categoryId: interest.categoryId, subtopic: removed });
      }
    }
    if (categoryName) toast.success("Focus updated.");
  }

  async function addCustomSubtopic(interest: UserInterest, categoryName: string) {
    if (!user || !languageReady) return;
    const categoryId = interest.categoryId;
    const knownSubtopics = getDefaultSubcategoriesForMain(categoryName);
    const value = customSubtopicInputs[categoryId] ?? "";
    const validation = validateCustomInterestName(value);
    if (!validation.valid) {
      toast.error(validation.reason || "Subtopic name is invalid.");
      return;
    }
    if (knownSubtopics.some((topic) => topic.toLowerCase() === validation.normalized.toLowerCase())) {
      toast.error("Select this subtopic from the suggestions instead of adding a duplicate.");
      return;
    }
    const add = async (name: string) => {
      const current = interest.subtopics ?? [];
      if (current.some((topic) => topic.toLowerCase() === name.toLowerCase())) return;
      await saveSubtopics(interest, [...current, name], categoryName);
      setCustomSubtopicInputs((prev) => ({ ...prev, [categoryId]: "" }));
      setSubtopicSuggestions((prev) => ({ ...prev, [categoryId]: null }));
    };

    setSubtopicSuggestionLoading((prev) => ({ ...prev, [categoryId]: true }));
    try {
      const response = await fetch("/api/ai/suggest-category-name", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await user.getIdToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          otherText: validation.normalized,
          contextName: categoryName,
          candidateSubtopics: knownSubtopics,
          language: languageForRequest,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      const suggestion = String(payload?.suggestion?.cleanedName ?? "").trim();
      if (response.ok && suggestion && suggestion.toLowerCase() !== validation.normalized.toLowerCase()) {
        setSubtopicSuggestions((prev) => ({ ...prev, [categoryId]: suggestion }));
        toast.info("Please review the spelling suggestion before adding this subtopic.");
        return;
      }
      if (!response.ok) {
        const fallback = validateCustomSubtopicName(value, knownSubtopics);
        if (!fallback.valid) {
          toast.error(fallback.reason || "Please correct the subtopic spelling.");
          return;
        }
      }
      await add(validation.normalized);
    } catch {
      const fallback = validateCustomSubtopicName(value, knownSubtopics);
      if (!fallback.valid) {
        toast.error(fallback.reason || "Please correct the subtopic spelling.");
        return;
      }
      await add(validation.normalized);
    } finally {
      setSubtopicSuggestionLoading((prev) => ({ ...prev, [categoryId]: false }));
    }
  }

  async function chooseReference(interest: UserInterest, slug: string | null) {
    const categoryName = categoryById.get(interest.categoryId)?.name ?? interest.categoryId;
    setSavingReference(true);
    try {
      const ok = await plan.apply({
        type: "set-interest-reference-slug",
        categoryId: interest.categoryId,
        referenceSlug: slug,
      });
      if (!ok) return;
      if (slug) {
        plan.emit({
          type: "reference-topic-changed",
          categoryId: interest.categoryId,
          fromSlug: interest.referenceSlug ?? null,
          toSlug: slug,
          categoryName,
        });
        toast.success(`Matched roadmap set to ${topicLabel(slug) ?? slug}.`);
      } else {
        toast.success(`${categoryName} will use AI only without a roadmap.sh match.`);
      }
      setPickerCategoryId(null);
    } finally {
      setSavingReference(false);
    }
  }

  async function generateRoadmap(interest: UserInterest, categoryName: string) {
    if (!languageReady || generatingId) return;
    setGeneratingId(interest.categoryId);
    try {
      const level = interest.level ?? "basic";
      const referenceSlug = interest.referenceSlug;
      const result = await plan.applyWithResult({
        type: "generate-roadmap",
        categoryId: interest.categoryId,
        level,
        categoryName,
        subtopics: interest.subtopics ?? [],
        ...(referenceSlug !== undefined ? { referenceSlug } : {}),
        language: languageForRequest,
      });
      if (result.ok) {
        toast.success(`${LEVEL_LABELS[level]} roadmap generated for ${categoryName}.`);
      }
    } finally {
      setGeneratingId(null);
    }
  }

  async function removeInterest(interest: UserInterest, categoryName: string) {
    setRemovingId(interest.categoryId);
    try {
      const ok = await plan.apply({
        type: "remove-interest",
        categoryId: interest.categoryId,
      });
      if (!ok) return;
      plan.emit({ type: "interest-removed", categoryId: interest.categoryId });
      toast.success(`${categoryName} removed from your interests. Its roadmap is archived, not deleted.`);
    } finally {
      setRemovingId(null);
    }
  }

  async function addStarter(topic: string) {
    if (!user || starterLoading) return;
    setStarterLoading(topic);
    try {
      let existing = categories.find((category) => category.name.trim().toLowerCase() === topic.toLowerCase());
      if (!existing) {
        const id = await createCategory(topic, user.uid);
        existing = { id, name: topic, createdBy: user.uid };
        await loadCategories(user.uid);
      }
      const categoryId = existing.id;
      if (plan.data.interests.some((interest) => interest.categoryId === categoryId)) {
        toast.info(`${topic} is already one of your interests.`);
        return;
      }
      const ok = await plan.apply({ type: "add-interest", categoryId, level: null });
      if (!ok) return;
      plan.emit({ type: "interest-added", categoryId, level: null, categoryName: topic });
      toast.success(`${topic} added to your interests.`);
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Unable to add this starter topic."));
    } finally {
      setStarterLoading(null);
    }
  }

  const pickerInterest = interests.find((interest) => interest.categoryId === pickerCategoryId) ?? null;
  const pickerCategoryName = pickerInterest
    ? categoryById.get(pickerInterest.categoryId)?.name ?? pickerInterest.categoryId
    : "";
  const pickerCurrent = pickerInterest ? effectiveReference(pickerInterest, pickerCategoryName) : null;
  const pickerTopics = React.useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return DEVELOPER_ROADMAP_TOPICS;
    return DEVELOPER_ROADMAP_TOPICS.filter((topic) =>
      [topic.label, topic.slug, ...topic.aliases].some((value) => value.toLowerCase().includes(q))
    );
  }, [pickerQuery]);

  function renderRoadmapStatus(interest: UserInterest, entry: PlanInterestState | undefined, categoryName: string) {
    const level = interest.level ?? "basic";
    const roadmap = entry?.roadmap ?? null;
    if (!roadmap || roadmap.steps.length === 0) {
      return (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>No roadmap yet for {LEVEL_LABELS[level]}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            disabled={!languageReady || generatingId !== null}
            loading={generatingId === interest.categoryId}
            loadingText="Generating..."
            onClick={() => void generateRoadmap(interest, categoryName)}
          >
            <Sparkles className="mr-1 h-3 w-3" /> Generate
          </Button>
        </div>
      );
    }
    const progress = phaseProgress(roadmap.steps, entry?.progress ?? null);
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant="outline" className="font-normal">
          {LEVEL_LABELS[roadmap.level]} roadmap
        </Badge>
        <span className="font-medium">
          {progress.done} / {progress.total} done ({progress.percent}%)
        </span>
        <Progress value={progress.percent} className="h-1.5 w-24" aria-label={`${categoryName} roadmap progress`} />
        <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
          <Link href={`/roadmap?category=${encodeURIComponent(interest.categoryId)}`}>Open roadmap</Link>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          disabled={!languageReady || generatingId !== null}
          loading={generatingId === interest.categoryId}
          loadingText="Regenerating..."
          onClick={() => void generateRoadmap(interest, categoryName)}
        >
          <RefreshCw className="mr-1 h-3 w-3" /> Regenerate
        </Button>
      </div>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="font-display text-2xl font-semibold">Interests</h1>
              <PageInfo title="Interests" guideId="interests">
                <p>
                  Interests are the <strong>topics you want to learn</strong>, the one home for
                  your level, focus subtopics and matched roadmap.sh topic. Study Lamp uses them
                  to build your <strong>Roadmap</strong> and recommendations.
                </p>
                <p data-tour="int-save">Changes save as you make them — there is no separate Save button.</p>
              </PageInfo>
            </div>
            <p className="text-sm text-muted-foreground">
              One row per interest: level, focus subtopics, matched roadmap.sh topic and roadmap status.
            </p>
            <TourChip tourId="settings-interests" className="mt-2" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AiLanguagePicker
              label="Language for AI actions on this page"
              value={language}
              onChange={setLanguage}
              disabled={!languageReady}
            />
            <Button type="button" onClick={() => setAddOpen(true)} disabled={!user}>
              <Plus className="mr-1 h-4 w-4" /> Add interest
            </Button>
          </div>
        </div>

        <PlanSuggestions />

        <GuideCard id="interests" title="How interests work" tourAnchor="int-guide" forceOpen={!loading && interests.length === 0}>
          <GuideSection title="What they do">
            <GuideList items={[
              <><strong>Roadmap:</strong> each interest gets its own step-by-step learning path on the <Link href="/roadmap" className="font-medium text-accent hover:underline">Roadmap</Link> page, at Basic, Intermediate or Advanced level.</>,
              <><strong>Matched roadmap.sh topic:</strong> grounds the AI plan and reference diagram. Change it here or choose None / AI only.</>,
              <><strong>Recommendations:</strong> the Dashboard picks videos already in your library that match your interests and roadmap.</>,
            ]} />
          </GuideSection>
          <GuideSection title="Good to know">
            <GuideList items={[
              <>Pick 1–3 focused interests for sharper roadmaps; add more whenever you like.</>,
              <>Changing the level or matched topic offers to generate or regenerate the roadmap and keeps your previous statuses by step title.</>,
              <>Removing an interest archives its roadmap (hidden, restorable) and never deletes your goals.</>,
            ]} />
          </GuideSection>
        </GuideCard>

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading your interests�?�</p>
        ) : interests.length === 0 ? (
          <Card>
            <CardContent className="space-y-4 p-6">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-semibold">No interests yet</h2>
                <p className="text-sm text-muted-foreground">
                  Start with a suggested topic below or add your own. Each becomes a row you can
                  refine with a level, subtopics and a roadmap.sh match.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {starters.map((topic) => (
                  <Button
                    key={topic}
                    type="button"
                    variant="outline"
                    loading={starterLoading === topic}
                    disabled={starterLoading !== null}
                    onClick={() => void addStarter(topic)}
                  >
                    <Target className="mr-1.5 h-3.5 w-3.5" /> {topic}
                  </Button>
                ))}
              </div>
              <Button type="button" data-tour="int-custom" onClick={() => setAddOpen(true)}>
                <Plus className="mr-1 h-4 w-4" /> Add interest
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3" data-tour="int-topics">
            {interests.map((interest) => {
              const category = categoryById.get(interest.categoryId);
              const categoryName = category?.name ?? interest.categoryId;
              const entry = entryByCategory.get(interest.categoryId);
              const selectedSubtopicList = interest.subtopics ?? [];
              const defaultSubtopics = getDefaultSubcategoriesForMain(categoryName);
              const customSubtopics = selectedSubtopicList.filter((topic) => !defaultSubtopics.includes(topic));
              const level: RoadmapLevel = interest.level ?? "basic";
              const reference = effectiveReference(interest, categoryName);
              const suggestion = subtopicSuggestions[interest.categoryId] ?? null;
              const checking = !!subtopicSuggestionLoading[interest.categoryId];

              return (
                <Card key={interest.categoryId} data-tour="int-subtopics">
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-display text-lg font-semibold">{categoryName}</h2>
                          <Badge variant="secondary" className="capitalize">
                            {LEVEL_LABELS[level]}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span>
                            Matched roadmap:{" "}
                            {reference.slug ? (
                              <a
                                href={developerRoadmapUrl(reference.slug)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-medium text-accent hover:underline"
                              >
                                {reference.label}
                              </a>
                            ) : (
                              <span className="font-medium">{reference.label}</span>
                            )}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => {
                              setPickerQuery("");
                              setPickerCategoryId(interest.categoryId);
                            }}
                          >
                            Change
                          </Button>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div
                          className="inline-flex rounded-md border border-border bg-card p-0.5"
                          role="group"
                          aria-label={`${categoryName} level`}
                        >
                          {LEVELS.map((option) => (
                            <Button
                              key={option}
                              type="button"
                              size="sm"
                              variant={level === option ? "secondary" : "ghost"}
                              className="h-7 px-2.5 text-xs"
                              aria-pressed={level === option}
                              onClick={() => void saveLevel(interest, option)}
                            >
                              {LEVEL_LABELS[option]}
                            </Button>
                          ))}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          aria-label={`Remove ${categoryName} interest`}
                          loading={removingId === interest.categoryId}
                          onClick={() => void removeInterest(interest, categoryName)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Focus subtopics</p>
                      <div className="flex flex-wrap gap-1.5">
                        {defaultSubtopics.map((subtopic) => {
                          const active = selectedSubtopicList.includes(subtopic);
                          return (
                            <button
                              key={subtopic}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                const next = active
                                  ? selectedSubtopicList.filter((item) => item !== subtopic)
                                  : [...selectedSubtopicList, subtopic];
                                void saveSubtopics(interest, next, categoryName);
                              }}
                              className={`rounded-full border px-2.5 py-1 text-xs transition ${
                                active
                                  ? "border-accent bg-accent/10 text-accent"
                                  : "border-border bg-background text-foreground hover:border-accent hover:text-accent"
                              }`}
                            >
                              {active && <Check className="mr-1 inline h-3 w-3" />}
                              {subtopic}
                            </button>
                          );
                        })}
                        {customSubtopics.map((subtopic) => (
                          <button
                            key={`custom-${subtopic}`}
                            type="button"
                            title="Remove custom subtopic"
                            onClick={() =>
                              void saveSubtopics(
                                interest,
                                selectedSubtopicList.filter((item) => item !== subtopic),
                                categoryName
                              )
                            }
                            className="rounded-full border border-accent bg-accent/10 px-2.5 py-1 text-xs text-accent"
                          >
                            {subtopic} <X className="ml-1 inline h-3 w-3" />
                          </button>
                        ))}
                        {defaultSubtopics.length === 0 && customSubtopics.length === 0 && (
                          <span className="text-xs text-muted-foreground">
                            No default subtopics for this topic yet.
                          </span>
                        )}
                      </div>
                      <div className="flex max-w-md gap-2">
                        <Input
                          value={customSubtopicInputs[interest.categoryId] ?? ""}
                          onChange={(event) =>
                            setCustomSubtopicInputs((prev) => ({
                              ...prev,
                              [interest.categoryId]: event.target.value,
                            }))
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              if (!checking) void addCustomSubtopic(interest, categoryName);
                            }
                          }}
                          placeholder="Other subtopic"
                          className="h-8 text-sm"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={checking}
                          loading={checking}
                          loadingText="Checking..."
                          onClick={() => void addCustomSubtopic(interest, categoryName)}
                        >
                          Add
                        </Button>
                      </div>
                      {suggestion && (
                        <div className="flex items-center gap-2 rounded-md border border-accent/30 bg-accent/5 p-2 text-xs text-accent">
                          <button
                            type="button"
                            className="font-medium hover:underline"
                            onClick={() => {
                              const next = Array.from(new Set([...selectedSubtopicList, suggestion]));
                              void saveSubtopics(interest, next, categoryName);
                              setCustomSubtopicInputs((prev) => ({ ...prev, [interest.categoryId]: "" }));
                              setSubtopicSuggestions((prev) => ({ ...prev, [interest.categoryId]: null }));
                            }}
                          >
                            Add &quot;{suggestion}&quot; to selected subtopics
                          </button>
                          <button
                            type="button"
                            aria-label="Dismiss spelling suggestion"
                            onClick={() => {
                              setSubtopicSuggestions((prev) => ({ ...prev, [interest.categoryId]: null }));
                              setCustomSubtopicInputs((prev) => ({ ...prev, [interest.categoryId]: "" }));
                            }}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-border pt-2">
                      {renderRoadmapStatus(interest, entry, categoryName)}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          You can also <Link href="/onboarding" className="font-medium text-accent hover:underline">review onboarding</Link> or manage topic names in{" "}
          <Link href="/settings/categories" className="font-medium text-accent hover:underline">Categories</Link>.
        </p>
      </div>

      <AddInterestDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        categories={categories}
        onCreated={(_categoryId, _name, created) => {
          if (created && user) void loadCategories(user.uid);
        }}
      />

      <Dialog open={pickerCategoryId !== null} onOpenChange={(open) => !open && setPickerCategoryId(null)}>
        <DialogContent className="flex max-h-[85dvh] max-w-lg flex-col gap-3 overflow-hidden">
          <DialogHeader>
            <DialogTitle>Match a roadmap.sh topic</DialogTitle>
            <DialogDescription>
              Ground generation and the Reference diagram in a specific roadmap.sh topic. Only
              topic names are used; roadmap.sh content is always fetched live and credited.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={pickerQuery}
            onChange={(event) => setPickerQuery(event.target.value)}
            placeholder="Search topics..."
            aria-label="Search roadmap.sh topics"
          />
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
            <button
              type="button"
              disabled={savingReference}
              onClick={() => pickerInterest && void chooseReference(pickerInterest, null)}
              className={`flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left text-sm transition ${
                pickerCurrent?.slug === null && pickerCurrent.explicit
                  ? "border-accent bg-accent/10 text-accent"
                  : "border-border hover:bg-secondary"
              }`}
            >
              <span>None / AI only</span>
              {pickerCurrent?.slug === null && pickerCurrent.explicit && <Check className="h-4 w-4" />}
            </button>
            {pickerTopics.length === 0 ? (
              <p className="px-1 py-3 text-xs text-muted-foreground">No roadmap.sh topics match that search.</p>
            ) : (
              pickerTopics.map((topic) => {
                const selected = pickerCurrent?.slug === topic.slug;
                return (
                  <button
                    key={topic.slug}
                    type="button"
                    disabled={savingReference}
                    onClick={() => pickerInterest && void chooseReference(pickerInterest, topic.slug)}
                    className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-sm transition ${
                      selected ? "border-accent bg-accent/10 text-accent" : "border-border hover:bg-secondary"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{topic.label}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">{topic.slug}</span>
                    </span>
                    {selected && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
