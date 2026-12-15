import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LEARNING_TAB_ORDER, learningTabHref, parseLearningTab } from "./learningTabs";

describe("parseLearningTab", () => {
  it("keeps every known tab", () => {
    assert.equal(parseLearningTab("continue"), "continue");
    assert.equal(parseLearningTab("watch-later"), "watch-later");
    assert.equal(parseLearningTab("priority"), "priority");
    assert.equal(parseLearningTab("favorites"), "favorites");
  });

  it("falls back to continue for missing or unknown values", () => {
    assert.equal(parseLearningTab(null), "continue");
    assert.equal(parseLearningTab(undefined), "continue");
    assert.equal(parseLearningTab(""), "continue");
    assert.equal(parseLearningTab("bogus"), "continue");
    assert.equal(parseLearningTab("WATCH-LATER"), "continue");
  });

  it("lists the tabs in the planned order", () => {
    assert.deepEqual(LEARNING_TAB_ORDER, ["continue", "watch-later", "priority", "favorites"]);
  });
});

describe("learningTabHref", () => {
  it("builds the canonical URL for each tab", () => {
    assert.equal(learningTabHref("continue"), "/learning");
    assert.equal(learningTabHref("watch-later"), "/learning?tab=watch-later");
    assert.equal(learningTabHref("priority"), "/learning?tab=priority");
    assert.equal(learningTabHref("favorites"), "/learning?tab=favorites");
  });
});
