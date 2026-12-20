"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  MoreHorizontal,
  PencilLine,
  PlayCircle,
  RefreshCw,
  Sparkles,
  Target,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { AiLanguagePicker } from "@/components/ai/AiLanguagePicker";
import { useAiLanguage } from "@/hooks/useAiLanguage";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TourChip } from "@/components/tour/TourChip";
import { usePlan } from "@/components/plan/PlanProvider";
import { PlanSuggestions } from "@/components/plan/PlanSuggestions";
import { PlanHealthBadge } from "@/components/plan/PlanHealth";
import { listCategories } from "@/lib/firestore/categoriesTags";
import { newGoalId } from "@/lib/firestore/goals";
import { offerCalendarReview, offerTasksReview } from "@/lib/calendarGoalHook";
import { parseOnboardingRoadmapOffer, defaultGoalTargetDateForStep } from "@/lib/roadmapGoalUtils";
import {
  estimateFinish,
  hoursLeft,
  MAX_ROADMAP_STEPS,
  newRoadmapStepId,
  phaseProgress,
  resolveStepStatus,
  stepKey,
  stepMatchesLink,
} from "@/lib/roadmapModel";
import { reconcileRoadmapProgress } from "@/lib/roadmapGoalUtils";
import { moveStepToWeek } from "@/lib/roadmapTimeline";
import { developerRoadmapUrl } from "@/lib/roadmapReference";
import type { Category, Goal, LearningRoadmap, RoadmapLevel, RoadmapStep, RoadmapStepStatus } from "@/types";
import { FocusEditor } from "./components/FocusEditor";
import { OnboardingOfferCard } from "./components/OnboardingOfferCard";
import { AddInterestDialog } from "@/components/interests/AddInterestDialog";
import { RoadmapEditor } from "./components/RoadmapEditor";
import { RoadmapPathView } from "./components/RoadmapPathView";
import { RoadmapMapView } from "./components/RoadmapMapView";
import { RoadmapTimelineView } from "./components/RoadmapTimelineView";
import { RoadmapReferenceView } from "./components/RoadmapReferenceView";
import { StepDrawer } from "./components/StepDrawer";
import { ProgressRing } from "./components/ProgressRing";
import { PromptBuilderPanel } from "./components/PromptBuilderPanel";
import { OfflineGuard } from "@/components/pwa/OfflineGuard";
import { OfflineCopyBadge } from "@/components/pwa/OfflineCopyBadge";
import { useConnectivity } from "@/hooks/useConnectivity";

type RoadmapViewMode = "path" | "map" | "timeline" | "reference";

const LEVELS: RoadmapLevel[] = ["basic", "intermediate", "advanced"];
const VIEWS: { id: RoadmapViewMode; label: string }[] = [
  { id: "path", label: "Path" },
  { id: "map", label: "Map" },
  { id: "timeline", label: "Timeline" },
  { id: "reference", label: "Reference" },
];

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function RoadmapPage() {
  return (
    <RequireAuth>
      <RoadmapContent />
    </RequireAuth>
  );
}

function RoadmapContent() {
  const { user } = useAuth();
  const { isOnline } = useConnectivity();
  const router = useRouter();
  const { language, languageForRequest, setLanguage, languageReady } = useAiLanguage();
  const searchParams = useSearchParams();
  const plan = usePlan();

  const [categories, setCategories] = React.useState<Category[]>([]);
  const [categoriesUid, setCategoriesUid] = React.useState<string | null>(null);
  const [today] = React.useState(() => new Date());

  React.useEffect(() => {
    if (!user) return;
    let cancelled = false;
    listCategories(user.uid)
      .then((next) => {
        if (!cancelled) setCategories(next);
      })
      .catch((error: unknown) => toast.error(errorMessage(error, "Failed to load your roadmap data.")))
      .finally(() => {
        if (!cancelled) setCategoriesUid(user.uid);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const categoriesLoading = !!user && categoriesUid !== user.uid;
  const interests = plan.data.interests;
  const loading = categoriesLoading || plan.loading || !plan.ready;

  const onboardingOffer = React.useMemo(
    () => parseOnboardingRoadmapOffer(searchParams.get("generate")),
    [searchParams]
  );
  const [offerDismissed, setOfferDismissed] = React.useState(false);
  const [offerGenerating, setOfferGenerating] = React.useState(false);

  const categoryParam = searchParams.get("category");
  const [selectedCategoryId, setSelectedCategoryId] = React.useState<string>("");
  const selectedId = React.useMemo(() => {
    if (selectedCategoryId && interests.some((interest) => interest.categoryId === selectedCategoryId)) {
      return selectedCategoryId;
    }
    if (categoryParam && interests.some((interest) => interest.categoryId === categoryParam)) {
      return categoryParam;
    }
    if (onboardingOffer && interests.some((interest) => interest.categoryId === onboardingOffer.categoryId)) {
      return onboardingOffer.categoryId;
    }
    return interests[0]?.categoryId ?? "";
  }, [selectedCategoryId, interests, categoryParam, onboardingOffer]);

  const selectedInterest = interests.find((interest) => interest.categoryId === selectedId) ?? null;
  const selectedCategory = categories.find((category) => category.id === selectedId) ?? null;
  const selectedName = selectedCategory?.name ?? (selectedId || "Your roadmap");
  const selectedLevel: RoadmapLevel = selectedInterest?.level ?? "basic";

  const activeRoadmaps = React.useMemo(
    () =>
      plan.data.roadmaps.filter(
        (roadmap) => roadmap.categoryId === selectedId && !roadmap.archivedAt
      ),
    [plan.data.roadmaps, selectedId]
  );
  const activeRoadmap = React.useMemo(() => {
    if (activeRoadmaps.length === 0) return undefined;
    if (selectedInterest?.level) {
      const match = activeRoadmaps.find((roadmap) => roadmap.level === selectedInterest.level);
      if (match) return match;
    }
    return activeRoadmaps[0];
  }, [activeRoadmaps, selectedInterest]);
  const activeProgress = activeRoadmap ? plan.data.progressByRoadmap[activeRoadmap.id] ?? null : null;
  const effectiveProgress = React.useMemo(
    () => (activeRoadmap ? reconcileRoadmapProgress(activeRoadmap, activeProgress) : null),
    [activeRoadmap, activeProgress]
  );

  const roadmapGoals = React.useMemo(
    () => (activeRoadmap ? plan.data.goals.filter((goal) => goal.roadmapId === activeRoadmap.id) : []),
    [plan.data.goals, activeRoadmap]
  );

  const summary = React.useMemo(
    () => phaseProgress(activeRoadmap?.steps ?? [], effectiveProgress),
    [activeRoadmap, effectiveProgress]
  );
  const [weeklyHours, setWeeklyHours] = React.useState(5);
  const hours = React.useMemo(
    () => hoursLeft(activeRoadmap?.steps ?? [], weeklyHours, effectiveProgress),
    [activeRoadmap, weeklyHours, effectiveProgress]
  );
  const finish = React.useMemo(
    () => estimateFinish(activeRoadmap?.steps ?? [], weeklyHours, today, effectiveProgress),
    [activeRoadmap, weeklyHours, today, effectiveProgress]
  );

  const railEntries = React.useMemo(
    () =>
      interests.map((interest) => {
        const category = categories.find((item) => item.id === interest.categoryId);
        const roadmaps = plan.data.roadmaps.filter(
          (roadmap) => roadmap.categoryId === interest.categoryId && !roadmap.archivedAt
        );
        const roadmap =
          (interest.level ? roadmaps.find((item) => item.level === interest.level) : undefined) ??
          roadmaps[0] ??
          null;
        const stored = roadmap ? plan.data.progressByRoadmap[roadmap.id] ?? null : null;
        const reconciled = roadmap ? reconcileRoadmapProgress(roadmap, stored) : null;
        const progress = phaseProgress(roadmap?.steps ?? [], reconciled);
        return {
          interest,
          categoryName: category?.name ?? interest.categoryId,
          percent: progress.percent,
        };
      }),
    [interests, categories, plan.data.roadmaps, plan.data.progressByRoadmap]
  );

  const nextStepIndex = React.useMemo(() => {
    if (!activeRoadmap || activeRoadmap.steps.length === 0) return -1;
    const index = effectiveProgress?.currentStepIndex ?? 0;
    return Math.max(0, Math.min(index, activeRoadmap.steps.length - 1));
  }, [activeRoadmap, effectiveProgress]);
  const nextStep = nextStepIndex >= 0 ? activeRoadmap?.steps[nextStepIndex] ?? null : null;

  const [view, setView] = React.useState<RoadmapViewMode>("path");
  const [editing, setEditing] = React.useState(false);
  const [openStepKey, setOpenStepKey] = React.useState<string | null>(null);
  const [pendingStepKey, setPendingStepKey] = React.useState<string | null>(null);
  // Deep link from a saved link's step chip: /roadmap?step=<stepKey> opens that step's drawer and selects its interest.
  const stepParam = searchParams.get("step");
  const deepLinkHandledRef = React.useRef<string | null>(null);
  const deepLinkedStep = React.useMemo(() => {
    if (!stepParam) return null;
    for (const roadmap of plan.data.roadmaps) {
      if (roadmap.archivedAt) continue;
      const step = roadmap.steps.find((item) => stepKey(item) === stepParam);
      if (step) return { roadmap, step };
    }
    return null;
  }, [stepParam, plan.data.roadmaps]);
  React.useEffect(() => {
    if (!stepParam) {
      deepLinkHandledRef.current = null;
      return;
    }
    if (!deepLinkedStep || deepLinkHandledRef.current === stepParam) return;
    deepLinkHandledRef.current = stepParam;
    setSelectedCategoryId((current) => current || deepLinkedStep.roadmap.categoryId);
    setOpenStepKey(stepParam);
  }, [stepParam, deepLinkedStep]);
  const drawerRoadmap = React.useMemo(() => {
    if (activeRoadmap?.steps.some((step) => stepKey(step) === openStepKey)) return activeRoadmap;
    if (!openStepKey) return activeRoadmap;
    // A deep link may point at another level's roadmap (e.g. a link attached before a level change).
    if (deepLinkedStep && deepLinkedStep.roadmap.steps.some((step) => stepKey(step) === openStepKey)) return deepLinkedStep.roadmap;
    return activeRoadmap;
  }, [activeRoadmap, openStepKey, deepLinkedStep]);
  const drawerStep =
    drawerRoadmap?.steps.find((step) => stepKey(step) === openStepKey) ?? null;
  const drawerStepIndex = drawerStep
    ? drawerRoadmap?.steps.findIndex((step) => stepKey(step) === openStepKey) ?? null
    : null;
  const drawerGroup = React.useMemo(() => {
    if (!drawerRoadmap || !drawerStep) return undefined;
    const phases = drawerRoadmap.phases ?? [];
    if (phases.length === 0) return "Plan";
    return phases.find((phase) => phase.id === drawerStep.phaseId)?.title ?? "Plan";
  }, [drawerRoadmap, drawerStep]);

  // Prompt dialog
  const [promptOpen, setPromptOpen] = React.useState(false);
  const [promptText, setPromptText] = React.useState<string | null>(null);
  const [promptLoading, setPromptLoading] = React.useState(false);

  // IR14 regenerate-with-keep: steps the AI dropped are reported and the
  // student chooses Keep (re-add them with their statuses) or Drop.
  const [removedReview, setRemovedReview] = React.useState<{
    roadmapId: string;
    categoryId: string;
    level: RoadmapLevel;
    steps: RoadmapStep[];
    linkedGoals: number;
  } | null>(null);

  async function generateOrRegenerate(
    categoryId: string,
    level: RoadmapLevel,
    roadmap: LearningRoadmap | undefined
  ): Promise<boolean> {
    if (!languageReady) return false;
    const category = categories.find((item) => item.id === categoryId);
    const matchedInterest = interests.find((item) => item.categoryId === categoryId);
    const previousSteps = roadmap?.steps ?? [];
    const referenceSlug = matchedInterest?.referenceSlug;
    const action = roadmap
      ? {
          type: "regenerate-roadmap" as const,
          roadmapId: roadmap.id,
          categoryId,
          level,
          categoryName: category?.name || "Learning topic",
          subtopics: matchedInterest?.subtopics ?? [],
          ...(referenceSlug !== undefined ? { referenceSlug } : {}),
          language: languageForRequest,
        }
      : {
          type: "generate-roadmap" as const,
          categoryId,
          level,
          categoryName: category?.name || "Learning topic",
          subtopics: matchedInterest?.subtopics ?? [],
          ...(referenceSlug !== undefined ? { referenceSlug } : {}),
          language: languageForRequest,
        };
    const result = await plan.applyWithResult(action);
    if (!result.ok) return false;
    const generation = result.generations[0];
    if (roadmap && generation && generation.removedSteps.length > 0) {
      const remainingOld = new Set<RoadmapStep>();
      const matchedSteps: RoadmapStep[] = [];
      for (const removed of generation.removedSteps) {
        const oldStep =
          previousSteps.find((step) => removed.id && (step.id === removed.id || stepKey(step) === removed.id)) ??
          previousSteps.find(
            (step) => step.title.trim().toLowerCase() === removed.title.trim().toLowerCase()
          ) ??
          previousSteps.find((step) => step.order === removed.order);
        if (oldStep && !remainingOld.has(oldStep)) {
          remainingOld.add(oldStep);
          matchedSteps.push(oldStep);
        }
      }
      if (matchedSteps.length > 0) {
        const removedMatchesGoal = (goal: Goal) =>
          goal.roadmapId === roadmap.id &&
          goal.roadmapStepId != null &&
          matchedSteps.some((step) => stepMatchesLink(step, goal.roadmapStepId));
        const linkedGoals = plan.data.goals.filter(removedMatchesGoal).length;
        setRemovedReview({
          roadmapId: generation.roadmapId ?? roadmap.id,
          categoryId,
          level,
          steps: matchedSteps,
          linkedGoals,
        });
        toast.info(
          `Removed from plan: ${matchedSteps.length} step${matchedSteps.length === 1 ? "" : "s"}` +
            (linkedGoals > 0 ? ` (goals still linked: ${linkedGoals})` : "")
        );
        return true;
      }
    }
    toast.success(
      roadmap
        ? "Roadmap regenerated."
        : `${level[0].toUpperCase()}${level.slice(1)} roadmap generated.`
    );
    return true;
  }

  async function keepRemovedSteps() {
    if (!removedReview) return;
    const current = plan.data.roadmaps.find((item) => item.id === removedReview.roadmapId);
    if (!current) {
      setRemovedReview(null);
      return;
    }
    const existingIds = new Set(current.steps.map((step) => stepKey(step)));
    const existingTitles = new Set(current.steps.map((step) => step.title.trim().toLowerCase()));
    const phaseIds = new Set((current.phases ?? []).map((phase) => phase.id));
    const toAdd = removedReview.steps
      .filter((step) => !existingIds.has(stepKey(step)) && !existingTitles.has(step.title.trim().toLowerCase()))
      .map((step) => {
        const next: RoadmapStep = { ...step };
        if (next.phaseId && !phaseIds.has(next.phaseId)) delete next.phaseId;
        return next;
      });
    if (toAdd.length === 0) {
      setRemovedReview(null);
      return;
    }
    const ok = await plan.apply({
      type: "update-roadmap-steps",
      roadmapId: current.id,
      steps: [...current.steps, ...toAdd],
    });
    if (ok) {
      setRemovedReview(null);
      toast.success(`Kept ${toAdd.length} removed step${toAdd.length === 1 ? "" : "s"} in your plan.`);
    }
  }

  async function acceptOnboardingOffer() {
    if (!onboardingOffer) return;
    setOfferGenerating(true);
    try {
      const existing = plan.data.roadmaps.find(
        (roadmap) =>
          roadmap.categoryId === onboardingOffer.categoryId &&
          roadmap.level === onboardingOffer.level &&
          !roadmap.archivedAt
      );
      const ok = await generateOrRegenerate(onboardingOffer.categoryId, onboardingOffer.level, existing);
      if (ok) setOfferDismissed(true);
    } finally {
      setOfferGenerating(false);
    }
  }

  async function setActiveLevel(categoryId: string, level: RoadmapLevel) {
    const previous = interests.find((item) => item.categoryId === categoryId)?.level ?? null;
    if (previous === level) return;
    const category = categories.find((item) => item.id === categoryId);
    const ok = await plan.apply({ type: "set-interest-level", categoryId, level });
    if (!ok) return;
    plan.emit({
      type: "interest-level-changed",
      categoryId,
      fromLevel: previous,
      toLevel: level,
      categoryName: category?.name ?? categoryId,
    });
  }

  async function changeStepStatus(roadmap: LearningRoadmap, step: RoadmapStep, status: RoadmapStepStatus) {
    const key = stepKey(step);
    setPendingStepKey(key);
    try {
      const ok = await plan.apply({
        type: "set-step-status",
        roadmapId: roadmap.id,
        stepOrder: step.order,
        status,
      });
      if (ok && status === "done") {
        plan.emit({ type: "step-marked-done", roadmapId: roadmap.id, stepId: key });
      }
    } finally {
      setPendingStepKey((current) => (current === key ? null : current));
    }
  }

  async function saveRoadmapSteps(
    categoryId: string,
    level: RoadmapLevel,
    roadmap: LearningRoadmap | undefined,
    steps: RoadmapStep[],
    announce = true
  ) {
    if (roadmap) {
      const ok = await plan.apply({ type: "update-roadmap-steps", roadmapId: roadmap.id, steps });
      if (ok && announce) toast.success("Roadmap saved.");
      return ok;
    }
    if (steps.length === 0) return false;
    const ok = await plan.apply({
      type: "create-roadmap",
      categoryId,
      level,
      steps,
      source: "imported",
    });
    if (ok && announce) toast.success("Roadmap created.");
    return ok;
  }

  async function reorderSteps(steps: RoadmapStep[]) {
    if (!activeRoadmap || !selectedId) return;
    await saveRoadmapSteps(selectedId, selectedLevel, activeRoadmap, steps, false);
  }

  async function moveStepWeek(step: RoadmapStep, week: number | null): Promise<boolean> {
    if (!activeRoadmap || !selectedId) return false;
    const nextSteps = moveStepToWeek(activeRoadmap.steps, stepKey(step), week);
    if (nextSteps === activeRoadmap.steps) return true;
    const ok = await saveRoadmapSteps(selectedId, selectedLevel, activeRoadmap, nextSteps, false);
    if (ok) {
      toast.success(week === null ? "Step unscheduled." : `Moved to week ${week}.`);
    }
    return ok;
  }

  async function moveGoalDate(goal: Goal, targetDate: string): Promise<boolean> {
    const ok = await plan.apply({
      type: "update-goal",
      goalId: goal.id,
      patch: { targetDate },
    });
    if (ok) plan.emit({ type: "goal-due-date-changed", goalId: goal.id, targetDate });
    return ok;
  }

  async function addTopicToPlan(concept: string): Promise<boolean> {
    if (!activeRoadmap || !selectedId) return false;
    const title = concept.trim().slice(0, 200);
    if (!title) return false;
    if (activeRoadmap.steps.length >= MAX_ROADMAP_STEPS) {
      toast.error(`Plan limit reached (${MAX_ROADMAP_STEPS} steps).`);
      return false;
    }
    if (activeRoadmap.steps.some((step) => step.title.trim().toLowerCase() === title.toLowerCase())) {
      toast.info("That topic is already a step in your plan.");
      return false;
    }
    const phases = activeRoadmap.phases ?? [];
    const currentPhase = phases.find((phase) => phase.id === nextStep?.phaseId) ?? phases[0];
    const step: RoadmapStep = {
      id: newRoadmapStepId(activeRoadmap.steps.map(stepKey)),
      title,
      description: "",
      order: activeRoadmap.steps.length,
      kind: "learn",
      ...(currentPhase ? { phaseId: currentPhase.id } : {}),
      ...(typeof nextStep?.week === "number" && nextStep.week >= 1 ? { week: nextStep.week } : {}),
    };
    return saveRoadmapSteps(selectedId, selectedLevel, activeRoadmap, [...activeRoadmap.steps, step], false);
  }

  async function createGoalFromStep(
    step: RoadmapStep,
    index: number,
    linkedPlaylists: { id: string; title: string }[]
  ) {
    if (!user) return;
    const goalTitle = step.title.trim() || `Step ${index + 1}`;
    const goalId = newGoalId(user.uid);
    const ok = await plan.apply({
      type: "create-goal",
      goalId,
      roadmapId: activeRoadmap?.id ?? null,
      roadmapStepId: activeRoadmap ? stepKey(step) : null,
      withStepLink: Boolean(activeRoadmap),
      input: {
        title: goalTitle,
        notes: step.description?.trim() || `From your roadmap step ${index + 1}.`,
        targetDate: defaultGoalTargetDateForStep(step),
        linkedPlaylists: linkedPlaylists.length > 0 ? linkedPlaylists : undefined,
      },
    });
    if (!ok) return;
    toast.success(`Added "${goalTitle}" to your Goals.`);
    plan.emit({
      type: "goal-created-from-step",
      goalId,
      roadmapId: activeRoadmap?.id ?? "",
      stepId: stepKey(step),
      goalTitle,
    });
    void offerCalendarReview(user, goalId, () => router.push("/goals?calendarReview=1"));
    void offerTasksReview(user, goalId, () => router.push("/goals?tasksReview=1"));
  }

  async function saveFocus(categoryId: string, subtopics: string[]) {
    const before = interests.find((item) => item.categoryId === categoryId)?.subtopics ?? [];
    const ok = await plan.apply({ type: "set-interest-subtopics", categoryId, subtopics });
    if (!ok) return;
    const beforeSet = new Set(before.map((item) => item.trim()).filter(Boolean));
    const afterSet = new Set(subtopics.map((item) => item.trim()).filter(Boolean));
    for (const added of afterSet) {
      if (!beforeSet.has(added)) plan.emit({ type: "subtopic-added", categoryId, subtopic: added });
    }
    for (const removed of beforeSet) {
      if (!afterSet.has(removed)) plan.emit({ type: "subtopic-removed", categoryId, subtopic: removed });
    }
    toast.success("Focus updated.");
  }

  const [addInterestOpen, setAddInterestOpen] = React.useState(false);

  async function openPrompt() {
    if (!user || !selectedId) return;
    setPromptOpen(true);
    if (promptText) return;
    setPromptLoading(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/ai/roadmap/prompt", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          categoryName: selectedCategory?.name ?? selectedId,
          level: selectedLevel,
          subtopics: selectedInterest?.subtopics ?? [],
          language: languageForRequest,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || "Unable to build the prompt.");
      setPromptText(payload.prompt as string);
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Unable to build the prompt."));
      setPromptOpen(false);
    } finally {
      setPromptLoading(false);
    }
  }

  async function copyPrompt() {
    if (!promptText) return;
    try {
      await navigator.clipboard.writeText(promptText);
      toast.success("Prompt copied.");
    } catch {
      toast.error("Couldn't copy automatically â€” select and copy the text manually.");
    }
  }

  async function syncPlan() {
    await plan.refresh();
    toast.success("Plan synced.");
  }

  const selectedEntry = railEntries.find((entry) => entry.interest.categoryId === selectedId);
  const levelHasRoadmap = (level: RoadmapLevel) =>
    activeRoadmaps.some((roadmap) => roadmap.level === level && roadmap.steps.length > 0);
  const referenceSlug = activeRoadmap?.referenceSlug;
  const referenceTitle = activeRoadmap?.referenceTitle ?? (referenceSlug ? referenceSlug : null);
  const linkedGoalCount = roadmapGoals.length;

  function renderInterestRail(compact: boolean) {
    return (
      <div className={compact ? "flex gap-2 overflow-x-auto pb-1" : "space-y-2"}>
        {railEntries.map((entry) => {
          const active = entry.interest.categoryId === selectedId;
          return (
            <button
              key={entry.interest.categoryId}
              type="button"
              onClick={() => {
                setSelectedCategoryId(entry.interest.categoryId);
                setOpenStepKey(null);
                setEditing(false);
              }}
              aria-pressed={active}
              className={`flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm transition ${
                compact ? "min-w-[9.5rem]" : "w-full"
              } ${active ? "border-primary/60 bg-primary/5" : "border-border bg-card hover:bg-muted/40"}`}
            >
              <ProgressRing percent={entry.percent} size={34} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{entry.categoryName}</span>
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <span className="capitalize">{entry.interest.level ?? "no level"}</span>
                  <span aria-hidden>Â·</span>
                  <span>{entry.percent}%</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  const emptyInterestState = (
    <Card>
      <CardContent className="space-y-4 p-6">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-semibold">What do you want to learn?</h2>
          <p className="text-sm text-muted-foreground">
            Add a topic to build a roadmap.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAddInterestOpen(true)}>Add interest</Button>
          <Button asChild variant="outline">
            <Link href="/settings/interests">Manage interests</Link>
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Use the same dialog as{" "}
          <Link href="/settings/interests" className="font-medium text-accent hover:underline">
            {"Settings \u2192 Interests"}
          </Link>{" "}
          to add a topic; its level, subtopics and matched roadmap.sh topic are managed there.
        </p>
      </CardContent>
    </Card>
  );

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-5 pb-10" data-tour="r-header">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-sm font-medium uppercase tracking-[0.2em] text-accent">Roadmap</p>
            <h1 className="flex flex-wrap items-center gap-2 font-display text-3xl font-semibold">
              Your learning path <OfflineCopyBadge fromCache={!loading && !isOnline} />
            </h1>
            <p className="text-sm text-muted-foreground">
              One plan per interest and level — track real statuses across every view.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PlanHealthBadge />
            <AiLanguagePicker
              label="Language for AI actions on this page"
              value={language}
              onChange={setLanguage}
              disabled={!languageReady || offerGenerating}
            />
            <TourChip tourId="roadmap" />
          </div>
        </div>

        <PlanSuggestions />

        {!loading && onboardingOffer && !offerDismissed && (
          <OnboardingOfferCard
            offer={onboardingOffer}
            generating={offerGenerating}
            onAccept={() => void acceptOnboardingOffer()}
            onDismiss={() => setOfferDismissed(true)}
          />
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading roadmap dataâ€¦</p>
        ) : interests.length === 0 ? (
          emptyInterestState
        ) : (
          <>
            <div className="lg:hidden">{renderInterestRail(true)}</div>

            <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
              <aside className="hidden lg:block">
                <div className="sticky top-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">My interests</h2>
                    <Link href="/settings/interests" className="text-xs font-medium text-accent hover:underline">
                      Edit
                    </Link>
                  </div>
                  {renderInterestRail(false)}
                  <Button size="sm" variant="outline" className="w-full" onClick={() => setAddInterestOpen(true)}>
                    Add interest
                  </Button>
                </div>
              </aside>

              <main className="min-w-0 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-2xl font-semibold">{selectedName}</h2>
                      <Badge variant="accent" className="capitalize">
                        {selectedLevel}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {referenceSlug ? (
                        <>
                          Matched with roadmap.sh:{" "}
                          <a
                            href={developerRoadmapUrl(referenceSlug)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-accent hover:underline"
                          >
                            {referenceTitle} <ExternalLink className="inline h-3 w-3" />
                          </a>
                        </>
                      ) : (
                        "No roadmap.sh reference matched"
                      )}{" "}
                      <Link href="/settings/interests" className="font-medium text-accent hover:underline">
                        [Change]
                      </Link>
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {selectedInterest?.subtopics?.length ? (
                        <span>Focus: {selectedInterest.subtopics.join(", ")}</span>
                      ) : null}
                      {selectedInterest && selectedId ? (
                        <FocusEditor
                          categoryName={selectedName}
                          currentSubtopics={selectedInterest.subtopics ?? []}
                          language={languageForRequest}
                          onSave={(subtopics) => void saveFocus(selectedId, subtopics)}
                        />
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!nextStep}
                      onClick={() => nextStep && setOpenStepKey(stepKey(nextStep))}
                    >
                      <PlayCircle className="mr-1 h-3.5 w-3.5" /> Next up
                    </Button>
                    <OfflineGuard reason="Generating roadmaps needs an internet connection">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!languageReady}
                        onClick={() => {
                          if (!activeRoadmap) void generateOrRegenerate(selectedId, selectedLevel, undefined);
                          else void generateOrRegenerate(selectedId, selectedLevel, activeRoadmap);
                        }}
                      >
                        <Sparkles className="mr-1 h-3.5 w-3.5" />
                        {activeRoadmap?.steps.length ? "Regenerate" : "Generate"}
                      </Button>
                    </OfflineGuard>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="sm" variant="outline" aria-label="More roadmap actions">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem disabled={!isOnline} onSelect={() => void syncPlan()}>
                          <RefreshCw className="mr-2 h-3.5 w-3.5" /> Sync
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!isOnline} onSelect={() => void openPrompt()}>
                          <Copy className="mr-2 h-3.5 w-3.5" /> Copy prompt
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setEditing((value) => !value)}>
                          <PencilLine className="mr-2 h-3.5 w-3.5" />
                          {editing ? "Done editing" : "Edit steps"}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-2">
                  <span className="text-xs font-medium text-muted-foreground">Level</span>
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Roadmap level">
                    {LEVELS.map((level) => (
                      <Button
                        key={level}
                        size="sm"
                        variant={selectedLevel === level ? "default" : "outline"}
                        className="h-7 px-2.5 text-xs capitalize"
                        onClick={() => void setActiveLevel(selectedId, level)}
                        title={
                          levelHasRoadmap(level)
                            ? `${level} already has a roadmap`
                            : `No roadmap yet for ${level}`
                        }
                      >
                        {selectedLevel === level && <Check className="mr-1 h-3 w-3" />}
                        {level}
                        {levelHasRoadmap(level) && (
                          <span
                            className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-current opacity-70"
                            aria-label="Roadmap exists"
                          />
                        )}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
                  <div className="rounded-lg border border-border bg-card px-3 py-2">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Progress</p>
                    <p className="mt-0.5 text-sm font-semibold">
                      {summary.done} / {summary.total} done
                    </p>
                    <Progress value={summary.percent} className="mt-1.5 h-1.5" />
                  </div>
                  <div className="rounded-lg border border-border bg-card px-3 py-2">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Hours left</p>
                    <p className="mt-0.5 flex items-center gap-1 text-sm font-semibold">
                      <Clock className="h-3.5 w-3.5 text-muted-foreground" /> {hours.hours}h
                    </p>
                  </div>
                  <label className="rounded-lg border border-border bg-card px-3 py-2">
                    <span className="block text-[11px] uppercase tracking-wide text-muted-foreground">Weekly hours</span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      step={1}
                      value={weeklyHours}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        setWeeklyHours(Number.isFinite(next) && next > 0 ? Math.min(60, next) : 1);
                      }}
                      aria-label="Study hours per week"
                      className="mt-0.5 w-full bg-transparent text-sm font-semibold outline-none"
                    />
                  </label>
                  <div className="rounded-lg border border-border bg-card px-3 py-2">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Est. finish</p>
                    <p className="mt-0.5 text-sm font-semibold">{finish ?? (summary.total > 0 && summary.done >= summary.total ? "Done" : "Set pace")}</p>
                  </div>
                  <div className="rounded-lg border border-border bg-card px-3 py-2">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Goals linked</p>
                    <p className="mt-0.5 flex items-center gap-1 text-sm font-semibold">
                      <Target className="h-3.5 w-3.5 text-muted-foreground" /> {linkedGoalCount}
                    </p>
                  </div>
                  <div className="flex items-center justify-center rounded-lg border border-border bg-card px-3 py-2">
                    <PlanHealthBadge />
                  </div>
                </div>

                {removedReview && (
                  <Card className="border-accent/50 bg-accent/5">
                    <CardContent className="flex flex-wrap items-start justify-between gap-3 p-3">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium">
                          Removed from plan: {removedReview.steps.length} step
                          {removedReview.steps.length === 1 ? "" : "s"}
                          {removedReview.linkedGoals > 0
                            ? ` (goals still linked: ${removedReview.linkedGoals})`
                            : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {removedReview.steps.map((step) => step.title).join(", ")}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Keep puts them back at the end of your plan with their saved progress; Drop
                          accepts the new plan. Goals and links keep working either way.
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <Button size="sm" variant="outline" onClick={() => void keepRemovedSteps()}>
                          Keep steps
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setRemovedReview(null)}>
                          Drop
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {editing ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-lg font-semibold">Customize steps</h3>
                      <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
                        Done
                      </Button>
                    </div>
                    <RoadmapEditor
                      category={
                        selectedCategory ?? {
                          id: selectedId,
                          name: selectedName,
                          createdBy: user?.uid ?? "",
                        }
                      }
                      level={selectedLevel}
                      roadmap={activeRoadmap}
                      onSaveSteps={(steps) => void saveRoadmapSteps(selectedId, selectedLevel, activeRoadmap, steps)}
                      onCreateGoal={async (step, index, playlists) => {
                        await createGoalFromStep(step, index, playlists);
                      }}
                    />
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex rounded-md border border-border bg-card p-0.5" role="group" aria-label="Roadmap view">
                        {VIEWS.map((item) => (
                          <Button
                            key={item.id}
                            size="sm"
                            variant={view === item.id ? "secondary" : "ghost"}
                            className="h-7 px-2.5 text-xs"
                            aria-pressed={view === item.id}
                            onClick={() => setView(item.id)}
                          >
                            {item.label}
                          </Button>
                        ))}
                      </div>
                      {activeRoadmap?.steps.length ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={() => setEditing(true)}
                        >
                          <PencilLine className="mr-1 h-3.5 w-3.5" /> Edit steps
                        </Button>
                      ) : null}
                    </div>

                    {!activeRoadmap || activeRoadmap.steps.length === 0 ? (
                      <Card>
                        <CardContent className="space-y-3 p-6">
                          <div className="space-y-1">
                            <h3 className="font-display text-lg font-semibold">
                              No {selectedLevel} roadmap yet for {selectedName}
                            </h3>
                            <p className="text-sm text-muted-foreground">
                              Generate one grounded in roadmap.sh, or write your own steps.
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <OfflineGuard reason="Generating roadmaps needs an internet connection">
                              <Button
                                disabled={!languageReady}
                                onClick={() => void generateOrRegenerate(selectedId, selectedLevel, activeRoadmap)}
                              >
                                <Sparkles className="mr-1 h-4 w-4" /> Generate roadmap
                              </Button>
                            </OfflineGuard>
                            <Button variant="outline" onClick={() => setEditing(true)}>
                              <PencilLine className="mr-1 h-4 w-4" /> Write my own
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    ) : view === "path" ? (
                      <RoadmapPathView
                        key={activeRoadmap.id}
                        roadmap={activeRoadmap}
                        progress={activeProgress}
                        goals={roadmapGoals}
                        pendingKey={pendingStepKey}
                        today={today}
                        onSetStatus={(step, status) => changeStepStatus(activeRoadmap, step, status)}
                        onOpenStep={(step) => setOpenStepKey(stepKey(step))}
                        onReorderSteps={reorderSteps}
                      />
                    ) : view === "map" ? (
                      <RoadmapMapView
                        key={activeRoadmap.id}
                        roadmap={activeRoadmap}
                        progress={activeProgress}
                        pendingKey={pendingStepKey}
                        onSetStatus={(step, status) => changeStepStatus(activeRoadmap, step, status)}
                        onOpenStep={(step) => setOpenStepKey(stepKey(step))}
                        onShowOutline={() => setView("path")}
                      />
                    ) : view === "timeline" ? (
                      <RoadmapTimelineView
                        key={activeRoadmap.id}
                        roadmap={activeRoadmap}
                        progress={activeProgress}
                        goals={roadmapGoals}
                        today={today}
                        pendingKey={pendingStepKey}
                        onSetStatus={(step, status) => changeStepStatus(activeRoadmap, step, status)}
                        onOpenStep={(step) => setOpenStepKey(stepKey(step))}
                        onMoveStepToWeek={moveStepWeek}
                        onMoveGoalDate={moveGoalDate}
                      />
                    ) : (
                      <RoadmapReferenceView
                        categoryName={selectedCategory?.name ?? selectedName}
                        subtopics={selectedInterest?.subtopics ?? []}
                        roadmap={activeRoadmap}
                        progress={activeProgress}
                        onAddTopic={addTopicToPlan}
                      />
                    )}
                  </>
                )}
              </main>
            </div>
          </>
        )}

        {selectedEntry ? (
          <span className="sr-only">
            Selected interest {selectedEntry.categoryName}, {selectedEntry.percent}% complete.
          </span>
        ) : null}
      </div>

      <StepDrawer
        open={!!drawerStep}
        onOpenChange={(open) => {
          if (!open) setOpenStepKey(null);
        }}
        roadmap={drawerRoadmap}
        step={drawerStep}
        stepIndex={drawerStepIndex}
        phaseTitle={drawerGroup}
        status={drawerStep ? resolveStepStatus(drawerStep, effectiveProgress) : "todo"}
        linkedGoals={
          drawerStep && drawerRoadmap
            ? plan.data.goals.filter((goal) => goal.roadmapId === drawerRoadmap.id && stepMatchesLink(drawerStep, goal.roadmapStepId))
            : []
        }
        linkedStepGoalCount={
          drawerStep && drawerRoadmap
            ? plan.data.goals.filter((goal) => goal.roadmapId === drawerRoadmap.id && stepMatchesLink(drawerStep, goal.roadmapStepId)).length
            : 0
        }
        completedStepCount={summary.done}
        totalStepCount={summary.total}
        busy={!!drawerStep && pendingStepKey === stepKey(drawerStep)}
        onSetStatus={async (status) => {
          if (!drawerStep || !drawerRoadmap) return;
          await changeStepStatus(drawerRoadmap, drawerStep, status);
        }}
        onCreateGoal={async (linkedPlaylists) => {
          if (!drawerStep || drawerStepIndex === null) return;
          await createGoalFromStep(drawerStep, drawerStepIndex, linkedPlaylists);
        }}
        categoryName={selectedName}
      />

      <Dialog open={promptOpen} onOpenChange={setPromptOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Prompt for {selectedName}</DialogTitle>
          </DialogHeader>
          <PromptBuilderPanel
            promptText={promptText}
            loading={promptLoading}
            onCopy={() => void copyPrompt()}
            onClose={() => setPromptOpen(false)}
          />
        </DialogContent>
      </Dialog>

      <AddInterestDialog
        open={addInterestOpen}
        onOpenChange={setAddInterestOpen}
        categories={categories}
        onCreated={(categoryId) => {
          setSelectedCategoryId(categoryId);
          setOpenStepKey(null);
          setEditing(false);
        }}
      />
    </AppShell>
  );
}
