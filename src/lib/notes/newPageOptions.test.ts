import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getNewPageAvailability, getNewSubpageAvailability } from "./newPageOptions";
import { MAX_DEPTH, MAX_PAGES, type PageNode } from "./tree";

function makePage(id: string, parentId: string | null = null, status: PageNode["status"] = "active"): PageNode {
  return { id, parentId, order: 1000, status };
}

describe("newPageOptions availability", () => {
  it("disables new page and subpage at the page limit", () => {
    const pages: PageNode[] = Array.from({ length: MAX_PAGES }, (_, index) =>
      makePage(`p-${index}`),
    );
    assert.deepEqual(getNewPageAvailability(pages), {
      allowed: false,
      reason: `Page limit (${MAX_PAGES}) reached`,
    });
    assert.deepEqual(getNewSubpageAvailability(pages, "p-0"), {
      allowed: false,
      reason: `Page limit (${MAX_PAGES}) reached`,
    });
  });

  it("requires an active open page for new subpage", () => {
    const pages: PageNode[] = [
      makePage("root", null, "active"),
      makePage("trashed", null, "trashed"),
      makePage("archived", null, "archived"),
      makePage("child-of-trashed", "trashed", "active"),
    ];
    assert.equal(getNewSubpageAvailability(pages, null).allowed, false);
    assert.equal(getNewSubpageAvailability(pages, "missing").allowed, false);
    assert.equal(getNewSubpageAvailability(pages, "trashed").allowed, false);
    assert.equal(getNewSubpageAvailability(pages, "archived").allowed, false);
    assert.equal(getNewSubpageAvailability(pages, "child-of-trashed").allowed, false);
    assert.deepEqual(getNewSubpageAvailability(pages, "root"), {
      allowed: true,
      reason: null,
    });
  });

  it("disables new subpage at max depth 8 and allows depth 7", () => {
    const pages: PageNode[] = [];
    let parentId: string | null = null;
    for (let depth = 1; depth <= MAX_DEPTH; depth += 1) {
      const id = `d-${depth}`;
      pages.push(makePage(id, parentId));
      parentId = id;
    }

    assert.deepEqual(getNewSubpageAvailability(pages, "d-7"), {
      allowed: true,
      reason: null,
    });
    assert.deepEqual(getNewSubpageAvailability(pages, "d-8"), {
      allowed: false,
      reason: `Max depth (${MAX_DEPTH}) reached`,
    });
  });
});
