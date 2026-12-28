import { NextResponse } from "next/server";
import { adminDb } from "@/lib/server/firebase-admin";
import { withAiConnection } from "@/lib/server/resolveAiConnection";
import { generateRoadmapV2WithFallback, type RoadmapPromptReference } from "@/lib/ai/aiService";
import { applyFocusSubtopics, mergeRegenerated, validateRoadmapV2 } from "@/lib/roadmapModel";
import { getRoadmapReference, getRoadmapReferenceBySlug } from "@/lib/server/developerRoadmap";
import { DEVELOPER_ROADMAP_TOPICS } from "@/lib/roadmapReference";
import type { RoadmapLevel, RoadmapStep } from "@/types";
import admin from "firebase-admin";
import { resolveAiLanguage } from "@/lib/server/aiPreferences";
import { aiErrorResponse, withAuthedRoute } from "@/lib/server/routeHelpers";

// Calls an AI model; adjust to the deployment plan limit.
export const maxDuration = 60;

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item.length > 0);
}

function parseReferenceChoice(value: unknown): { kind: "auto" } | { kind: "none" } | { kind: "slug"; slug: string } | { kind: "invalid" } {
  if (value === undefined) return { kind: "auto" };
  if (value === null) return { kind: "none" };
  if (typeof value !== "string") return { kind: "invalid" };
  const slug = value.trim();
  if (!slug) return { kind: "none" };
  if (!DEVELOPER_ROADMAP_TOPICS.some((topic) => topic.slug === slug)) return { kind: "invalid" };
  return { kind: "slug", slug };
}

export const POST = withAuthedRoute(async ({ uid, req }) => {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const body = recordOf(rawBody);

  const categoryId = String(body.categoryId ?? "").trim();
  const categoryName = String(body.categoryName ?? "").trim();
  const level = body.level as RoadmapLevel;
  const subtopics = stringList(body.subtopics);
  const roadmapId = String(body.roadmapId ?? "").trim() || null;
  const language = await resolveAiLanguage(uid, body.language);
  if (!language) return NextResponse.json({ error: "language must be en or bn." }, { status: 400 });

  const referenceChoice = parseReferenceChoice(body.referenceSlug);
  if (referenceChoice.kind === "invalid") {
    return NextResponse.json({ error: "Unknown roadmap.sh topic." }, { status: 400 });
  }

  if (!categoryId && !categoryName) return NextResponse.json({ error: "A categoryId or categoryName is required." }, { status: 400 });
  if (!["basic", "intermediate", "advanced"].includes(level)) return NextResponse.json({ error: "A valid level is required." }, { status: 400 });

  try {
    const categorySnap = await adminDb.collection("users").doc(uid).collection("categories").get();
    const categories = categorySnap.docs.filter((c) => c.data().scope !== "bookmark").map((c) => ({ id: c.id, name: String(c.data().name || "") }));
    const resolvedCategory = categories.find((c) => c.id === categoryId) || categories.find((c) => c.name.trim().toLowerCase() === categoryName.toLowerCase());
    const resolvedName = resolvedCategory?.name || categoryName || "Learning topic";
    const targetCategoryId = categoryId || resolvedCategory?.id || resolvedName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "learning-topic";

    // Ground the plan in developer-roadmap / roadmap.sh data when the
    // category maps to one of its topics (or the student chose an explicit
    // topic). Best-effort: a missing match or unreachable roadmap.sh must
    // never block generation.
    const reference =
      referenceChoice.kind === "none"
        ? null
        : referenceChoice.kind === "slug"
          ? await getRoadmapReferenceBySlug(referenceChoice.slug)
          : await getRoadmapReference(resolvedName, subtopics);
    const promptReference: RoadmapPromptReference | undefined = reference
      ? {
          title: reference.graph.title,
          sourceUrl: reference.graph.sourceUrl || "https://roadmap.sh",
          concepts: reference.concepts,
        }
      : undefined;

    const generated = await withAiConnection(uid, (apiKey, provider, model) =>
      generateRoadmapV2WithFallback(
        { provider, apiKey, model, language },
        { categoryName: resolvedName, level, subtopics, reference: promptReference },
      )
    );

    const roadmapsRef = adminDb.collection("users").doc(uid).collection("learningRoadmaps");

    // Every category+level has exactly one roadmap per user - this route
    // upserts it, whether the caller is "Generate" (no roadmap yet),
    // "Regenerate" (roadmapId supplied), or a level that already has a
    // roadmap but no roadmapId was passed (fall back to finding it by
    // categoryId+level so we never create a second doc for the same slot).
    let targetRef = roadmapId ? roadmapsRef.doc(roadmapId) : null;
    let existingSteps: RoadmapStep[] = [];

    if (targetRef) {
      const snap = await targetRef.get();
      const data = snap.data() as { categoryId?: string; level?: RoadmapLevel; steps?: RoadmapStep[] } | undefined;
      if (!snap.exists || data?.categoryId !== targetCategoryId || data?.level !== level) {
        return NextResponse.json({ error: "This roadmap could not be found for regeneration." }, { status: 404 });
      }
      existingSteps = Array.isArray(data?.steps) ? data.steps : [];
    } else {
      const existingSnap = await roadmapsRef.where("categoryId", "==", targetCategoryId).where("level", "==", level).limit(1).get();
      if (!existingSnap.empty) {
        targetRef = existingSnap.docs[0].ref;
        const data = existingSnap.docs[0].data() as { steps?: RoadmapStep[] } | undefined;
        existingSteps = Array.isArray(data?.steps) ? data.steps : [];
      }
    }

    // IR14 regenerate-with-keep: match by id, then by title; keep old ids,
    // status/doneAt/targetDate on matched steps, and report removed steps so
    // the UI can offer Keep / Drop without silently deleting work.
    const merged = existingSteps.length > 0
      ? mergeRegenerated({ steps: existingSteps }, { steps: generated.steps })
      : { steps: generated.steps, removed: [] as RoadmapStep[] };

    const withFocus = applyFocusSubtopics(generated.phases, merged.steps, subtopics);
    const validated = validateRoadmapV2({ phases: withFocus.phases, steps: withFocus.steps });
    const phases = validated.ok ? validated.phases : generated.phases;
    const steps = validated.ok ? validated.steps : generated.steps;

    const referenceFields = {
      referenceSlug: reference?.match.slug ?? null,
      referenceTitle: reference?.graph.title ?? null,
    };

    let finalRoadmapId: string;
    if (targetRef) {
      await targetRef.update({
        phases,
        steps,
        source: "generated",
        ...referenceFields,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      finalRoadmapId = targetRef.id;
    } else {
      const created = await roadmapsRef.add({
        categoryId: targetCategoryId,
        level,
        phases,
        steps,
        source: "generated",
        adoptedFromTemplateAt: null,
        ...referenceFields,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      finalRoadmapId = created.id;
    }

    return NextResponse.json(
      {
        categoryId: targetCategoryId,
        categoryName: resolvedName,
        level,
        phases,
        steps,
        removedSteps: merged.removed.map((step) => ({
          id: step.id ?? null,
          title: step.title,
          order: step.order,
          phaseId: step.phaseId ?? null,
          kind: step.kind ?? "learn",
        })),
        roadmapId: finalRoadmapId,
        referenceSlug: referenceFields.referenceSlug,
        referenceTitle: referenceFields.referenceTitle,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err: unknown) {
    return aiErrorResponse(err, { fallbackMessage: "Something went wrong generating a roadmap.", logLabel: "Failed to generate roadmap" });
  }
});
