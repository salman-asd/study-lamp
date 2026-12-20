import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clampNotesSidebarWidth,
  computeDropMove,
  dropPositionFor,
  MIN_ORDER_GAP,
  NOTES_SIDEBAR_DEFAULT_PX,
  NOTES_SIDEBAR_MAX_PX,
  NOTES_SIDEBAR_MIN_PX,
  resolveTreeRowDropPosition,
} from "@/lib/notes/treeDrop";
import type { PageNode } from "@/lib/notes/tree";

const page = (id: string, parentId: string | null, order: number, status: PageNode["status"] = "active"): PageNode => ({
  id,
  parentId,
  order,
  status,
});

describe("notes tree drag-and-drop", () => {
  const pages: PageNode[] = [
    page("a", null, 1000),
    page("b", null, 2000),
    page("c", null, 3000),
    page("a1", "a", 1000),
    page("a2", "a", 2000),
    page("b1", "b", 1000),
  ];

  it("drops before a sibling at the midpoint", () => {
    const plan = computeDropMove(pages, "c", "b", "before");
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.parentId, null);
    assert.equal(plan.order, 1500);
    assert.deepEqual(plan.orders, [{ id: "c", order: 1500 }]);
    assert.equal(plan.rebalanced, false);
  });

  it("drops after a sibling at the midpoint", () => {
    const plan = computeDropMove(pages, "a", "b", "after");
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.parentId, null);
    assert.equal(plan.order, 2500);
  });

  it("drops inside a page as its last child", () => {
    const plan = computeDropMove(pages, "c", "b", "inside");
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.parentId, "b");
    assert.equal(plan.depth, 2);
    assert.equal(plan.order, 2000);
  });

  it("refuses to drop a page inside its own subpage", () => {
    const plan = computeDropMove(pages, "a", "a1", "inside");
    assert.deepEqual(plan, { ok: false, reason: "cycle" });
  });

  it("refuses to drop onto itself", () => {
    assert.deepEqual(computeDropMove(pages, "a", "a", "before"), { ok: false, reason: "self" });
  });

  it("returns noop when the page is already in place", () => {
    assert.deepEqual(computeDropMove(pages, "b", "a", "after"), { ok: false, reason: "noop" });
  });

  it("rebalances the whole level when the midpoint is too tight", () => {
    const tight: PageNode[] = [
      page("x", null, 1000),
      page("y", null, 1000 + MIN_ORDER_GAP / 2),
      page("z", null, 3000),
    ];
    const plan = computeDropMove(tight, "z", "y", "before");
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.rebalanced, true);
    assert.deepEqual(plan.orders, [
      { id: "x", order: 1000 },
      { id: "z", order: 2000 },
      { id: "y", order: 3000 },
    ]);
    assert.equal(plan.order, 2000);
  });

  it("maps pointer thirds to before/inside/after", () => {
    assert.equal(dropPositionFor(0.1), "before");
    assert.equal(dropPositionFor(0.5), "inside");
    assert.equal(dropPositionFor(0.9), "after");
  });

  it("rejects a missing target", () => {
    assert.deepEqual(computeDropMove(pages, "a", "nope", "before"), { ok: false, reason: "missing" });
  });

  it("keeps placeholder drop zones stable without flickering", () => {
    assert.equal(
      resolveTreeRowDropPosition({ pointerY: 90, rowTop: 100, rowBottom: 132, currentPosition: "before" }),
      "before",
    );
    assert.equal(
      resolveTreeRowDropPosition({ pointerY: 145, rowTop: 100, rowBottom: 132, currentPosition: "inside" }),
      "inside",
    );
    assert.equal(
      resolveTreeRowDropPosition({ pointerY: 145, rowTop: 100, rowBottom: 132, currentPosition: "after" }),
      "after",
    );
    assert.equal(
      resolveTreeRowDropPosition({ pointerY: 116, rowTop: 100, rowBottom: 132, currentPosition: null }),
      "inside",
    );
  });

  it("clamps notes sidebar width within allowed bounds", () => {
    assert.equal(clampNotesSidebarWidth(Number.NaN), NOTES_SIDEBAR_DEFAULT_PX);
    assert.equal(clampNotesSidebarWidth(100), NOTES_SIDEBAR_MIN_PX);
    assert.equal(clampNotesSidebarWidth(900), NOTES_SIDEBAR_MAX_PX);
    assert.equal(clampNotesSidebarWidth(342.4), 342);
  });
});
