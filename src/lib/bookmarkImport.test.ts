import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { planBookmarkImport } from "./bookmarkImport";
import type { ParsedBookmark } from "./bookmarksHtml";

function entry(url: string, folder: string, title = url): ParsedBookmark {
  return { url, folder, title, addDate: null };
}

describe("bookmarkImport: planBookmarkImport", () => {
  it("counts new, duplicate and invalid entries in the file preview", () => {
    const entries = [
      entry("https://example.com/a", "Work"),
      entry("https://example.com/a?utm_source=news", "Work"),
      entry("https://example.com/b", "Work"),
      entry("javascript:alert(1)", "Work"),
    ];
    const plan = planBookmarkImport(entries, {
      existingCount: 0,
      existingKeys: new Set(["https://example.com/b"]),
    });
    assert.equal(plan.preview.newCount, 1);
    assert.equal(plan.preview.duplicateCount, 2);
    assert.equal(plan.preview.invalidCount, 1);
    assert.equal(plan.items.length, 1);
    assert.equal(plan.items[0].url, "https://example.com/a");
    assert.equal(plan.cappedCount, 0);
    const work = plan.preview.folders.find((folder) => folder.name === "Work");
    assert.deepEqual(work, { name: "Work", total: 4, newCount: 1, duplicateCount: 2, invalidCount: 1 });
  });

  it("imports only ticked folders and does not let unticked folders consume the cap or hide URLs", () => {
    const entries = [
      entry("https://example.com/shared", "Later"),
      entry("https://example.com/shared", "Now"),
      entry("https://example.com/now-only", "Now"),
      entry("https://example.com/later-only", "Later"),
    ];
    const plan = planBookmarkImport(entries, {
      folders: ["Now"],
      existingCount: 0,
      existingKeys: new Set(),
    });
    assert.deepEqual(
      plan.items.map((item) => item.url),
      ["https://example.com/shared", "https://example.com/now-only"]
    );
    // Preview still reports the whole file: 2 unique URLs + 1 duplicate.
    assert.equal(plan.preview.newCount, 3);
    assert.equal(plan.preview.duplicateCount, 1);
    // Root-level folders are always addressable by "".
    const root = planBookmarkImport([entry("https://root.example/", "")], {
      folders: [""],
      existingCount: 0,
      existingKeys: new Set(),
    });
    assert.equal(root.items.length, 1);
    assert.equal(root.items[0].folder, "");
  });

  it("deduplicates repeated URLs inside the selected folders", () => {
    const plan = planBookmarkImport(
      [entry("https://example.com/x", "A"), entry("https://example.com/x", "B")],
      { folders: ["A", "B"], existingCount: 0, existingKeys: new Set() }
    );
    assert.equal(plan.items.length, 1);
    assert.equal(plan.items[0].folder, "A");
    assert.equal(plan.preview.newCount, 1);
    assert.equal(plan.preview.duplicateCount, 1);
  });

  it("caps selected new links at the 500-link limit and reports skipped entries", () => {
    const entries = Array.from({ length: 5 }, (_, index) => entry(`https://example.com/${index}`, "Many"));
    const plan = planBookmarkImport(entries, {
      existingCount: 498,
      existingKeys: new Set(),
    });
    assert.equal(plan.items.length, 2);
    assert.equal(plan.cappedCount, 3);
    assert.equal(plan.preview.remaining, 2);
    assert.equal(plan.preview.newCount, 5);

    const full = planBookmarkImport(entries, {
      existingCount: 500,
      existingKeys: new Set(),
    });
    assert.equal(full.items.length, 0);
    assert.equal(full.cappedCount, 5);
    assert.equal(full.preview.remaining, 0);
  });
});
