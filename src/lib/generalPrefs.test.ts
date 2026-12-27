import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_GENERAL_PREFS, generalPrefsSize, MAX_GENERAL_PREFS_BYTES, MAX_HIDDEN_SUGGESTIONS, mergeGeneralPrefs,
  sanitizeGeneralPrefs, sanitizeHiddenSuggestions, sanitizePartialPrefs,
} from "./generalPrefs";

describe("generalPrefs", () => {
  it("drops unknown keys and bad enum values", () => {
    assert.deepEqual(sanitizePartialPrefs({ studyViewMode: "list", evil: 1, viewerPdf: "viewer?url=", studyDock: "left" }), { studyViewMode: "list" });
  });
  it("rejects non-objects", () => {
    assert.deepEqual(sanitizePartialPrefs(null), {});
    assert.deepEqual(sanitizePartialPrefs([1]), {});
    assert.deepEqual(sanitizePartialPrefs("x"), {});
  });
  it("accepts null for studyDock", () => {
    assert.deepEqual(sanitizePartialPrefs({ studyDock: null }), { studyDock: null });
  });
  it("falls back to defaults", () => {
    assert.deepEqual(sanitizeGeneralPrefs({ readerZoom: "huge" }), DEFAULT_GENERAL_PREFS);
    assert.deepEqual(sanitizeGeneralPrefs(undefined), DEFAULT_GENERAL_PREFS);
  });
  it("merges only the sent keys", () => {
    const stored = { studyViewMode: "list", viewerPdf: "drive-preview" };
    assert.deepEqual(mergeGeneralPrefs(stored, { studySort: "title" }), {
      ...DEFAULT_GENERAL_PREFS, studyViewMode: "list", viewerPdf: "drive-preview", studySort: "title",
    });
  });
  it("stays well under 1 KB", () => {
    const biggest = sanitizeGeneralPrefs({ studyViewMode: "list", studySort: "title", studyDock: "bottom", readerZoom: "fit-page", viewerPdf: "drive-preview", viewerGoogleDoc: "google-preview", viewerGoogleSheet: "google-preview", viewerOffice: "drive-preview" });
    assert.ok(generalPrefsSize(biggest) < MAX_GENERAL_PREFS_BYTES);
  });
  it("fits the note appearance keys with their longest values", () => {
    const biggest = sanitizeGeneralPrefs({
      noteBg: "blush", noteFont: "serif", noteWidth: "narrow",
      studyViewMode: "grid", studySort: "recent", studyDock: null, readerZoom: "fit-width",
      viewerPdf: "drive-preview", viewerGoogleDoc: "google-preview", viewerGoogleSheet: "google-preview",
      viewerOffice: "drive-preview", notesLargeBodies: "keep",
    });
    assert.ok(generalPrefsSize(biggest) < MAX_GENERAL_PREFS_BYTES);
  });
  it("accepts savedViewMode grid/list and rejects unknown values", () => {
    assert.equal(DEFAULT_GENERAL_PREFS.savedViewMode, "grid");
    assert.deepEqual(sanitizePartialPrefs({ savedViewMode: "list" }), { savedViewMode: "list" });
    assert.deepEqual(sanitizePartialPrefs({ savedViewMode: "grid" }), { savedViewMode: "grid" });
    assert.deepEqual(sanitizePartialPrefs({ savedViewMode: "table" }), {});
    assert.deepEqual(sanitizePartialPrefs({ savedViewMode: 1 }), {});
    assert.equal(sanitizeGeneralPrefs({ savedViewMode: "masonry" }).savedViewMode, "grid");
  });
  it("defaults and rejects an unknown note background", () => {
    assert.equal(DEFAULT_GENERAL_PREFS.noteBg, "paper");
    assert.deepEqual(sanitizePartialPrefs({ noteBg: "neon" }), {});
    assert.deepEqual(sanitizePartialPrefs({ noteBg: "sage" }), { noteBg: "sage" });
  });
  it("sanitizes hiddenSuggestions: trims, dedupes, caps at 20, drops bad entries", () => {
    assert.equal(sanitizeHiddenSuggestions("nope"), undefined);
    assert.deepEqual(sanitizeHiddenSuggestions([" a ", "a", 1, "", "b"]), ["a", "b"]);
    const many = Array.from({ length: 30 }, (_, i) => `video-step:r:${i}:v`);
    assert.equal(sanitizeHiddenSuggestions(many)?.length, MAX_HIDDEN_SUGGESTIONS);
    const long = "x".repeat(161);
    assert.deepEqual(sanitizeHiddenSuggestions([long, "ok"]), ["ok"]);
  });
  it("round-trips sanitized hiddenSuggestions through sanitizePartialPrefs and merge", () => {
    const partial = sanitizePartialPrefs({ hiddenSuggestions: ["one", "two", "one"], studyViewMode: "list" });
    assert.deepEqual(partial, { studyViewMode: "list", hiddenSuggestions: ["one", "two"] });
    const merged = mergeGeneralPrefs({ studyViewMode: "grid" }, { hiddenSuggestions: ["three"] });
    assert.deepEqual(merged.hiddenSuggestions, ["three"]);
    assert.equal(merged.studyViewMode, "grid");
  });
  it("fits all 20 max-length hidden suggestion ids under the cap", () => {
    const hiddenSuggestions = Array.from({ length: MAX_HIDDEN_SUGGESTIONS }, (_, i) =>
      `${i}`.padEnd(160, "x")
    );
    const biggest = sanitizeGeneralPrefs({
      studyViewMode: "list", studySort: "title", studyDock: "bottom", readerZoom: "fit-page",
      viewerPdf: "drive-preview", viewerGoogleDoc: "google-preview", viewerGoogleSheet: "google-preview",
      viewerOffice: "drive-preview", notesLargeBodies: "keep", noteBg: "blush", noteFont: "serif",
      noteWidth: "narrow", hiddenSuggestions,
    });
    assert.equal(biggest.hiddenSuggestions.length, MAX_HIDDEN_SUGGESTIONS);
    assert.ok(generalPrefsSize(biggest) < MAX_GENERAL_PREFS_BYTES);
    assert.ok(generalPrefsSize(biggest) > 3000);
  });
});
