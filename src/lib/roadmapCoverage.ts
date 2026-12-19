/**
 * Pure roadmap reference coverage check (v13.1 IR12).
 *
 * Compares roadmap.sh reference concepts (names only, fetched live by the
 * Reference view) with the student's own plan steps and sub-topics. Matching
 * is fuzzy but deterministic: lower-case tokens, common developer aliases
 * (JS <-> JavaScript, HTML5 <-> HTML, OOP, ...), simple plural stemming and
 * normalized word overlap. No React / Firebase imports.
 */

import type { RoadmapStepStatus } from "@/types";

export interface CoverageStepInput {
  id?: string;
  order?: number;
  title: string;
  status?: RoadmapStepStatus;
}

export interface CoverageMatch {
  concept: string;
  stepKey: string;
  stepTitle: string;
  status: RoadmapStepStatus;
}

export interface RoadmapCoverage {
  covered: number;
  total: number;
  percent: number;
  missing: string[];
  matches: CoverageMatch[];
}

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "with", "from", "by",
  "using", "use", "vs", "your", "my", "you", "basic", "basics", "learn", "learning",
  "introduction", "intro", "tutorial", "guide",
]);

/** Token-level aliases -> canonical token list. Keys are lower-case raw tokens. */
const ALIASES: Record<string, string[]> = {
  js: ["javascript"],
  ecmascript: ["javascript"],
  ts: ["typescript"],
  reactjs: ["react"],
  vuejs: ["vue"],
  angularjs: ["angular"],
  nodejs: ["node"],
  nextjs: ["next"],
  nuxtjs: ["nuxt"],
  k8s: ["kubernetes"],
  ml: ["machine", "learning"],
  oop: ["object", "oriented", "programming"],
  oops: ["object", "oriented", "programming"],
  html5: ["html"],
  css3: ["css"],
  postgres: ["postgresql"],
  mongo: ["mongodb"],
  restful: ["rest"],
};

function normalizeText(input: string): string {
  return (input ?? "")
    .toLowerCase()
    .replace(/\bc\+\+/g, " cpp ")
    .replace(/\bc#/g, " csharp ")
    .replace(/\.net\b/g, " dotnet ")
    // "Node.js" / "Next.js" / "Vue.js" -> "node" / "next" / "vue".
    .replace(/\b([a-z][a-z0-9-]*)\.js\b/g, "$1")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function stem(token: string): string {
  // "APIs" is a plural of the acronym "API"; the -is guard below would miss it.
  if (token === "apis") return "api";
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 4 && /(?:ches|shes|sses|xes|zes)$/.test(token)) return token.slice(0, -2);
  if (
    token.length > 3 &&
    token.endsWith("s") &&
    !token.endsWith("ss") &&
    !token.endsWith("us") &&
    !token.endsWith("is")
  ) {
    return token.slice(0, -1);
  }
  return token;
}

function expandToken(token: string): string[] {
  const alias = ALIASES[token];
  if (alias) return alias.map(stem);
  return [stem(token)];
}

/** Normalized, alias-expanded, stop-word-free tokens for a phrase. */
export function coverageTokens(input: string): string[] {
  const normalized = normalizeText(input);
  if (!normalized) return [];
  const raw = normalized.split(" ").filter(Boolean);
  const tokens: string[] = [];
  for (const token of raw) {
    if (token.length < 2 && token !== "c" && token !== "r") continue;
    if (STOP_WORDS.has(token)) continue;
    tokens.push(...expandToken(token));
  }
  return tokens;
}

interface PreparedText {
  tokens: string[];
  tokenSet: Set<string>;
  normalized: string;
}

// Tokenization is deterministic, so cache it: the Reference view asks for
// node statuses on every render (up to 140 nodes x 60 steps), and coverage()
// compares every reference concept against every plan step.
const PREPARED_CACHE = new Map<string, PreparedText>();
const PREPARED_CACHE_LIMIT = 4000;

function prepare(input: string): PreparedText {
  const key = input ?? "";
  const cached = PREPARED_CACHE.get(key);
  if (cached) return cached;
  const tokens = coverageTokens(key);
  const prepared: PreparedText = {
    tokens,
    tokenSet: new Set(tokens),
    normalized: normalizeText(key),
  };
  if (PREPARED_CACHE.size >= PREPARED_CACHE_LIMIT) PREPARED_CACHE.clear();
  PREPARED_CACHE.set(key, prepared);
  return prepared;
}

function tokensOverlap(a: string, b: string): boolean {
  if (a === b) return true;
  // Light prefix matching for word forms ("test" ~ "testing"), only for
  // reasonably long tokens so short names do not collide.
  return a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a));
}

function hasToken(stepTokens: Set<string>, token: string): boolean {
  if (stepTokens.has(token)) return true;
  for (const candidate of stepTokens) {
    if (tokensOverlap(token, candidate)) return true;
  }
  return false;
}

function matchesTokens(conceptTokens: string[], stepTokens: Set<string>): boolean {
  if (conceptTokens.length === 0) return false;
  let matched = 0;
  for (const token of conceptTokens) {
    if (hasToken(stepTokens, token)) matched += 1;
  }
  if (conceptTokens.length === 1) return matched === 1;
  return matched / conceptTokens.length >= 0.75;
}

function matchesPrepared(concept: PreparedText, title: PreparedText): boolean {
  if (concept.tokens.length === 0 || title.tokenSet.size === 0) return false;
  if (matchesTokens(concept.tokens, title.tokenSet)) return true;
  // Whole normalized phrase containment ("c" vs "c programming" fallback).
  return concept.normalized.length > 0 && title.normalized.includes(concept.normalized);
}

function stepKeyOf(step: CoverageStepInput, index: number): string {
  if (step.id) return step.id;
  if (typeof step.order === "number") return String(step.order);
  return String(index);
}

/** True when a plan step's title covers the reference concept. */
export function conceptMatchesTitle(concept: string, title: string): boolean {
  return matchesPrepared(prepare(concept), prepare(title));
}

/** First plan step that covers the concept, or null. */
export function matchConceptToStep(
  concept: string,
  steps: CoverageStepInput[]
): { step: CoverageStepInput; index: number; key: string } | null {
  const preparedConcept = prepare(concept);
  if (preparedConcept.tokens.length === 0) return null;
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    if (matchesPrepared(preparedConcept, prepare(step.title))) {
      return { step, index, key: stepKeyOf(step, index) };
    }
  }
  return null;
}

/**
 * Compares reference concepts against the student's steps.
 * Returns counts, missing concept names and the matched plan step/status per
 * covered concept. Empty plans cover nothing; empty reference lists are 0%.
 */
export function coverage(
  referenceConcepts: string[],
  steps: CoverageStepInput[]
): RoadmapCoverage {
  const concepts = (referenceConcepts ?? [])
    .map((concept) => String(concept ?? "").trim())
    .filter(Boolean);
  const plan = (steps ?? []).filter((step) => !!step && typeof step.title === "string");
  const preparedPlan = plan.map((step, index) => ({
    step,
    key: stepKeyOf(step, index),
    prepared: prepare(step.title),
  }));
  const matches: CoverageMatch[] = [];
  const missing: string[] = [];

  for (const concept of concepts) {
    const preparedConcept = prepare(concept);
    let hit: { step: CoverageStepInput; key: string } | null = null;
    if (preparedConcept.tokens.length > 0) {
      for (const entry of preparedPlan) {
        if (matchesPrepared(preparedConcept, entry.prepared)) {
          hit = { step: entry.step, key: entry.key };
          break;
        }
      }
    }
    if (!hit) {
      missing.push(concept);
      continue;
    }
    matches.push({
      concept,
      stepKey: hit.key,
      stepTitle: hit.step.title,
      status: hit.step.status ?? "todo",
    });
  }

  const total = concepts.length;
  const covered = matches.length;
  return {
    covered,
    total,
    percent: total === 0 ? 0 : Math.round((covered / total) * 100),
    missing,
    matches,
  };
}
