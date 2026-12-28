import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bookmarkFolderOptions, legacyLinkCategories } from "@/lib/bookmarkFolders";

const all = [
  { id: "video", name: "Programming", createdBy: "u" },
  { id: "unused", name: "Physics", createdBy: "u" },
  { id: "folder", name: "Recipes", createdBy: "u", scope: "bookmark" as const },
];

describe("bookmark folders", () => {
  it("offers only bookmark folders when nothing is filed under a video category", () => {
    assert.deepEqual(bookmarkFolderOptions(all, []).map((c) => c.id), ["folder"]);
    assert.deepEqual(legacyLinkCategories(all, [{ id: "1", categoryId: "folder" }]), []);
  });

  it("keeps a video category visible while a bookmark still uses it", () => {
    const links = [{ id: "1", categoryId: "video" }, { id: "2", categoryId: "" }, { id: "3", categoryId: "gone" }];
    assert.deepEqual(bookmarkFolderOptions(all, links).map((c) => c.id), ["folder", "video"]);
    assert.deepEqual(legacyLinkCategories(all, links).map((c) => c.id), ["video"]);
  });
});
