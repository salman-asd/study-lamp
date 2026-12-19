import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  conceptMatchesTitle,
  coverage,
  coverageTokens,
  matchConceptToStep,
  type CoverageStepInput,
} from "./roadmapCoverage";

function step(title: string, order: number, status: CoverageStepInput["status"] = "todo"): CoverageStepInput {
  return { id: `s${order}`, order, title, status };
}

describe("roadmapCoverage: tokens and aliases", () => {
  it("normalizes developer aliases (JS / JavaScript, HTML5 / HTML, OOP)", () => {
    assert.deepEqual(coverageTokens("JS"), coverageTokens("JavaScript"));
    assert.deepEqual(coverageTokens("TypeScript"), coverageTokens("TS"));
    assert.deepEqual(coverageTokens("HTML5"), coverageTokens("HTML"));
    assert.deepEqual(coverageTokens("Node.js"), coverageTokens("Node"));
    assert.deepEqual(coverageTokens("Next.js"), coverageTokens("Next"));
    assert.deepEqual(coverageTokens("OOP"), coverageTokens("Object Oriented Programming"));
    assert.ok(conceptMatchesTitle("JS", "JavaScript fundamentals"));
    assert.ok(conceptMatchesTitle("JavaScript", "Learn JS basics"));
    assert.ok(conceptMatchesTitle("HTML5", "HTML"));
    assert.ok(conceptMatchesTitle("C++", "Modern C++"));
  });

  it("handles plural forms and light word forms", () => {
    assert.ok(conceptMatchesTitle("React Hooks", "React hook patterns"));
    assert.ok(conceptMatchesTitle("Arrays", "Array methods"));
    assert.ok(conceptMatchesTitle("Variables", "Variable scoping"));
    assert.ok(conceptMatchesTitle("Libraries", "Library basics"));
    assert.ok(conceptMatchesTitle("Testing", "Unit test strategies"));
    assert.ok(conceptMatchesTitle("APIs", "REST API design"));
  });

  it("does not match unrelated or partially unrelated concepts", () => {
    assert.equal(conceptMatchesTitle("React Native", "React hooks"), false);
    assert.equal(conceptMatchesTitle("Docker", "Kubernetes basics"), false);
    assert.equal(conceptMatchesTitle("GraphQL", "SQL joins"), false);
    assert.equal(conceptMatchesTitle("", "Anything"), false);
  });
});

describe("roadmapCoverage: coverage()", () => {
  it("reports covered, missing and percent for a plan", () => {
    const steps = [
      step("JavaScript fundamentals", 0, "done"),
      step("React hooks and state", 1, "learning"),
      step("HTML basics", 2, "todo"),
    ];
    const result = coverage(
      ["JavaScript", "React Hooks", "HTML", "CSS Grid", "TypeScript", "Node.js"],
      steps
    );
    assert.equal(result.total, 6);
    assert.equal(result.covered, 3);
    assert.equal(result.percent, 50);
    assert.deepEqual(result.missing, ["CSS Grid", "TypeScript", "Node.js"]);
    assert.equal(result.matches.length, 3);
    assert.equal(result.matches[0].stepKey, "s0");
    assert.equal(result.matches[0].status, "done");
    assert.equal(result.matches[1].status, "learning");
  });

  it("returns nothing covered for an empty plan", () => {
    const result = coverage(["JavaScript", "React"], []);
    assert.equal(result.covered, 0);
    assert.equal(result.total, 2);
    assert.equal(result.percent, 0);
    assert.deepEqual(result.missing, ["JavaScript", "React"]);
    assert.deepEqual(result.matches, []);
  });

  it("returns 0% for an empty reference list and ignores blank concepts", () => {
    assert.deepEqual(coverage([], [step("React", 0)]), {
      covered: 0,
      total: 0,
      percent: 0,
      missing: [],
      matches: [],
    });
    const result = coverage(["React", "  ", ""], [step("React", 0)]);
    assert.equal(result.total, 1);
    assert.equal(result.covered, 1);
    assert.equal(result.percent, 100);
  });

  it("matches sub-topic steps (child titles) as normal steps", () => {
    const result = coverage(
      ["Closures", "Event Loop", "Promises"],
      [step("Async JavaScript", 0), step("Closures", 1, "done"), step("Promises", 2, "learning")]
    );
    assert.equal(result.covered, 2);
    assert.deepEqual(result.missing, ["Event Loop"]);
  });

  it("handles 140 concepts quickly and deterministically", () => {
    const concepts = Array.from({ length: 140 }, (_, index) => `Topic ${index + 1}`);
    const steps = Array.from({ length: 140 }, (_, index) =>
      step(`Topic ${index + 1}`, index, index % 4 === 0 ? "done" : "todo")
    );
    const started = Date.now();
    const result = coverage(concepts, steps);
    const elapsed = Date.now() - started;
    assert.equal(result.covered, 140);
    assert.equal(result.missing.length, 0);
    assert.equal(result.percent, 100);
    assert.ok(elapsed < 1000, `coverage took ${elapsed}ms`);
  });

  it("finds the first matching step via matchConceptToStep", () => {
    const steps = [step("React", 0, "todo"), step("React Hooks", 1, "learning")];
    const hit = matchConceptToStep("React Hooks", steps);
    assert.equal(hit?.key, "s1");
    assert.equal(hit?.step.status, "learning");
    assert.equal(matchConceptToStep("Vue", steps), null);
  });
});
