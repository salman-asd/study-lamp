import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildInterestSuggestion, hasCompletedInterestSelection, mergeInterestSelection, normalizeUserInterests, setUserInterestLevel, setUserInterestSubtopics } from "./userInterests";
import type { UserInterestLevel } from "./userInterests";

describe("hasCompletedInterestSelection", () => {
  it("treats an empty or missing interest list as not yet onboarded", () => {
    assert.equal(hasCompletedInterestSelection(null), false);
    assert.equal(hasCompletedInterestSelection({ interests: [] }), false);
  });

  it("recognizes a saved selection as completed onboarding", () => {
    assert.equal(hasCompletedInterestSelection({ interests: [{ categoryId: "cat-1", level: null }] }), true);
  });
});

describe("normalizeUserInterests", () => {
  it("trims, deduplicates, and preserves valid entries", () => {
    const result = normalizeUserInterests([
      { categoryId: "  cat-1  ", level: null },
      { categoryId: "cat-1", level: "basic" },
      { categoryId: "cat-2", level: null },
      { categoryId: "", level: null },
    ]);

    assert.deepEqual(result, [
      { categoryId: "cat-1", level: null },
      { categoryId: "cat-2", level: null },
    ]);
  });

  it("trims and deduplicates selected subtopics", () => {
    const result = normalizeUserInterests([{ categoryId: "cat-1", level: null, subtopics: [" React ", "React", "TypeScript"] }]);

    assert.deepEqual(result, [{ categoryId: "cat-1", level: null, subtopics: ["React", "TypeScript"] }]);
  });
});

describe("buildInterestSuggestion", () => {
  it("returns the exact existing category match when the user typed a known category name", () => {
    const result = buildInterestSuggestion("Programming", [
      { id: "cat-1", name: "Programming" },
      { id: "cat-2", name: "Design" },
    ]);

    assert.deepEqual(result, {
      cleanedName: "Programming",
      matchingCategoryId: "cat-1",
      matchingCategoryName: "Programming",
      isDuplicate: true,
    });
  });

  it("normalizes a likely typo into the closest saved category without changing the original user input", () => {
    const result = buildInterestSuggestion("progamming", [
      { id: "cat-1", name: "Programming" },
      { id: "cat-2", name: "Math" },
    ]);

    assert.equal(result.cleanedName, "Programming");
    assert.equal(result.matchingCategoryId, "cat-1");
    assert.equal(result.matchingCategoryName, "Programming");
    assert.equal(result.isDuplicate, true);
  });
});

describe("mergeInterestSelection", () => {
  it("preserves existing levels for selected interests", () => {
    const existingLevels: Record<string, UserInterestLevel> = { "cat-1": "advanced", "cat-2": "basic" };
    const selectedIds = ["cat-1", "cat-2"];
    const subtopicsById = { "cat-1": ["React"], "cat-2": ["CSS"] };

    const result = mergeInterestSelection(existingLevels, selectedIds, subtopicsById);

    assert.deepEqual(result, [
      { categoryId: "cat-1", level: "advanced", subtopics: ["React"] },
      { categoryId: "cat-2", level: "basic", subtopics: ["CSS"] },
    ]);
  });

  it("gives null level to newly selected interests", () => {
    const existingLevels: Record<string, UserInterestLevel> = { "cat-1": "advanced" };
    const selectedIds = ["cat-1", "cat-2"];
    const subtopicsById = { "cat-1": ["React"], "cat-2": ["CSS"] };

    const result = mergeInterestSelection(existingLevels, selectedIds, subtopicsById);

    assert.deepEqual(result, [
      { categoryId: "cat-1", level: "advanced", subtopics: ["React"] },
      { categoryId: "cat-2", level: null, subtopics: ["CSS"] },
    ]);
  });

  it("removes interests that are no longer selected", () => {
    const existingLevels: Record<string, UserInterestLevel> = { "cat-1": "advanced", "cat-2": "basic" };
    const selectedIds = ["cat-1"];
    const subtopicsById = { "cat-1": ["React"] };

    const result = mergeInterestSelection(existingLevels, selectedIds, subtopicsById);

    assert.deepEqual(result, [
      { categoryId: "cat-1", level: "advanced", subtopics: ["React"] },
    ]);
  });

  it("preserves the order of selectedIds", () => {
    const existingLevels: Record<string, UserInterestLevel> = { "cat-1": "advanced", "cat-2": "basic", "cat-3": "intermediate" };
    const selectedIds = ["cat-3", "cat-1", "cat-2"];
    const subtopicsById = { "cat-1": [], "cat-2": [], "cat-3": [] };

    const result = mergeInterestSelection(existingLevels, selectedIds, subtopicsById);

    assert.deepEqual(result.map((r) => r.categoryId), ["cat-3", "cat-1", "cat-2"]);
  });

  it("handles empty inputs", () => {
    const result = mergeInterestSelection({}, [], {});
    assert.deepEqual(result, []);
  });
});

describe("setUserInterestLevel", () => {
  it("updates the level for an existing interest without duplicating it", () => {
    const result = setUserInterestLevel([
      { categoryId: "cat-1", level: null },
      { categoryId: "cat-2", level: "basic" },
    ], "cat-1", "advanced");

    assert.deepEqual(result, [
      { categoryId: "cat-1", level: "advanced" },
      { categoryId: "cat-2", level: "basic" },
    ]);
  });

  it("updates subtopics without changing the selected level", () => {
    const result = setUserInterestSubtopics([{ categoryId: "cat-1", level: "intermediate" }], "cat-1", ["React", "React"]);

    assert.deepEqual(result, [{ categoryId: "cat-1", level: "intermediate", subtopics: ["React"] }]);
  });
});
