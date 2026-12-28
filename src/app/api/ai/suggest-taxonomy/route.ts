import { NextResponse } from "next/server";
import { AiServiceError, generateAiText } from "@/lib/ai/aiService";
import { AI_OPTIONS } from "@/lib/ai/generateOptions";
import { buildTaxonomyPrompt, parseTaxonomyRequest, parseTaxonomyResponse } from "@/lib/ai/taxonomySuggestion";
import { resolveAiLanguage } from "@/lib/server/aiPreferences";
import { withAiConnection } from "@/lib/server/resolveAiConnection";
import { aiErrorResponse, readJsonObject, withAuthedRoute } from "@/lib/server/routeHelpers";

// Calls an AI model; adjust to the deployment plan limit.
export const maxDuration = 60;

/** Suggests a category and tags from a title/description. Saves nothing: the student picks what to apply. */
export const POST = withAuthedRoute(async ({ uid, req }) => {
  const json = await readJsonObject(req);
  if (!json.ok) return json.response;
  const input = parseTaxonomyRequest(json.body);
  if (!input) return NextResponse.json({ error: "A title is required." }, { status: 400 });

  try {
    const language = await resolveAiLanguage(uid, json.body.language);
    if (!language) return NextResponse.json({ error: "language must be en or bn." }, { status: 400 });

    const suggestion = await withAiConnection(uid, async (apiKey, provider, model) => {
      const text = await generateAiText(
        { provider, apiKey, model, language },
        buildTaxonomyPrompt(input),
        { ...AI_OPTIONS.jsonObject, maxOutputTokens: 400 },
      );
      const parsed = parseTaxonomyResponse(text, input);
      if (!parsed) throw new AiServiceError("invalid_request", "The AI returned an unusable suggestion. Try again.");
      return parsed;
    });

    return NextResponse.json({ suggestion }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err: unknown) {
    return aiErrorResponse(err, { fallbackMessage: "Couldn't get a suggestion.", logLabel: "Failed to suggest taxonomy" });
  }
});
