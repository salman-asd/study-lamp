import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Timestamp } from "firebase/firestore";

import { pagesReducer } from "./pagesState";
import type { NotePageMeta } from "@/types";

function page(id: string, overrides: Partial<NotePageMeta> = {}): NotePageMeta {
  return {
    id,
    parentId: null,
    order: 1000,
    depth: 1,
    titleCiphertext: `title-${id}`,
    tagsCiphertext: `tags-${id}`,
    excerptCiphertext: `excerpt-${id}`,
    status: "active",
    isFavorite: false,
    isTemplate: false,
    createdAt: Timestamp.fromMillis(0),
    updatedAt: Timestamp.fromMillis(0),
    ...overrides,
  };
}

describe("pages reducer", () => {
  it("sets, adds, patches and removes pages", () => {
    const first = page("a");
    assert.deepEqual(pagesReducer([], { type: "set", pages: [first] }), [first]);

    const second = page("b");
    const added = pagesReducer([first], { type: "add", page: second });
    assert.deepEqual(added.map((item) => item.id), ["a", "b"]);

    const patched = pagesReducer(added, { type: "patch", id: "b", patch: { isFavorite: true } });
    assert.equal(patched[1].isFavorite, true);

    const removed = pagesReducer(patched, { type: "remove", ids: ["a"] });
    assert.deepEqual(removed.map((item) => item.id), ["b"]);
  });

  it("makes add idempotent and never mutates the input array", () => {
    const first = page("a");
    const original = [first];
    const result = pagesReducer(original, { type: "add", page: page("a", { isFavorite: true }) });
    assert.equal(result, original);
    assert.equal(original[0].isFavorite, false);
  });

  it("applies many patches at once and ignores unknown ids", () => {
    const pages = [page("a"), page("b"), page("c")];
    const result = pagesReducer(pages, {
      type: "patchMany",
      patches: [
        { id: "a", patch: { status: "archived" } },
        { id: "c", patch: { order: 2000 } },
        { id: "missing", patch: { order: 9999 } },
      ],
    });
    assert.equal(result[0].status, "archived");
    assert.equal(result[1].status, "active");
    assert.equal(result[2].order, 2000);
    assert.equal(result.length, 3);
  });
});
