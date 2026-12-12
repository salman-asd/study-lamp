import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildForest,
  canMove,
  depthOf,
  effectiveParents,
  flattenForest,
  getOrderBetween,
  validateDepth,
  countDescendants,
  getSubtreeIds,
  indentTarget,
  isEffectivelyHidden,
  needsRebalance,
  orderBetween,
  outdentTarget,
  rebalance,
  subtreeHeight,
  wouldExceedMaxPages,
  MAX_DEPTH,
  MAX_PAGES,
  type PageNode,
  type TreePage,
} from "@/lib/notes/tree";

describe("notes tree logic", () => {
  const samplePages: TreePage[] = [
    { id: "1", parentId: null, order: 0, depth: 1, title: "Root 1", isFavorite: false, status: "active" },
    { id: "2", parentId: "1", order: 0, depth: 2, title: "Child 1.1", isFavorite: false, status: "active" },
    { id: "3", parentId: "1", order: 1000, depth: 2, title: "Child 1.2", isFavorite: false, status: "active" },
    { id: "4", parentId: "2", order: 0, depth: 3, title: "Grandchild 1.1.1", isFavorite: false, status: "active" },
    { id: "5", parentId: null, order: 1000, depth: 1, title: "Root 2", isFavorite: false, status: "active" },
  ];

  it("buildForest groups children by parent", () => {
    const forest = buildForest(samplePages);
    const rootChildren = forest.get("root") ?? [];
    const child1Children = forest.get("1") ?? [];
    
    assert.equal(rootChildren.length, 2);
    assert.equal(rootChildren[0].id, "1");
    assert.equal(rootChildren[1].id, "5");
    assert.equal(child1Children.length, 2);
    assert.equal(child1Children[0].id, "2");
    assert.equal(child1Children[1].id, "3");
  });

  it("flattenForest produces depth-first order", () => {
    const forest = buildForest(samplePages);
    const flat = flattenForest(forest);
    
    assert.equal(flat.length, 5);
    assert.equal(flat[0].id, "1");
    assert.equal(flat[1].id, "2");
    assert.equal(flat[2].id, "4");
    assert.equal(flat[3].id, "3");
    assert.equal(flat[4].id, "5");
  });

  it("getOrderBetween calculates midpoints correctly", () => {
    assert.equal(getOrderBetween(null, null), 0);
    assert.equal(getOrderBetween(null, 1000), 500);
    assert.equal(getOrderBetween(0, 1000), 500);
    assert.equal(getOrderBetween(1000, null), 2000);
    assert.equal(getOrderBetween(0, 500), 250);
  });

  it("validateDepth calculates correct depth", () => {
    assert.equal(validateDepth(samplePages, null), 1);
    assert.equal(validateDepth(samplePages, "1"), 2);
    assert.equal(validateDepth(samplePages, "2"), 3);
    assert.equal(validateDepth(samplePages, "4"), 4);
  });

  it("countDescendants counts all descendants", () => {
    assert.equal(countDescendants(samplePages, "1"), 3); // 2, 3, 4
    assert.equal(countDescendants(samplePages, "2"), 1); // 4
    assert.equal(countDescendants(samplePages, "3"), 0);
    assert.equal(countDescendants(samplePages, "5"), 0);
  });

  it("getSubtreeIds returns all IDs in subtree including root", () => {
    const subtree = getSubtreeIds(samplePages, "1");
    assert.deepEqual(subtree.sort(), ["1", "2", "3", "4"].sort());
    
    const leafSubtree = getSubtreeIds(samplePages, "3");
    assert.deepEqual(leafSubtree, ["3"]);
  });

  it("wouldExceedMaxPages detects limit", () => {
    const manyPages: TreePage[] = Array.from({ length: MAX_PAGES }, (_, i) => ({
      id: String(i), parentId: null, order: i * 1000, depth: 1, title: `Page ${i}`, isFavorite: false, status: "active"
    }));
    assert.equal(wouldExceedMaxPages(manyPages, 0), false);
    assert.equal(wouldExceedMaxPages(manyPages, 1), true);
  });
});

describe("v11.2 tree helpers", () => {
  const node = (id: string, parentId: string | null, status: PageNode["status"] = "active", order = 1000): PageNode => ({
    id,
    parentId,
    order,
    status,
  });

  it("treats a self-parent, a cycle and an orphan as roots", () => {
    const pages = [node("a", "a"), node("b", "c"), node("c", "b"), node("d", "missing")];
    const parents = effectiveParents(pages);
    assert.equal(parents.get("a"), null);
    assert.equal(parents.get("b"), null);
    assert.equal(parents.get("c"), null);
    assert.equal(parents.get("d"), null);
  });

  it("computes depth from the tree and caps it", () => {
    const pages = [node("1", null), node("2", "1"), node("3", "2"), node("4", "3")];
    assert.equal(depthOf(pages, "1"), 1);
    assert.equal(depthOf(pages, "4"), 4);
    assert.equal(subtreeHeight(pages, "1"), 4);
    assert.equal(subtreeHeight(pages, "4"), 1);
  });

  it("refuses self, cycle and too-deep moves", () => {
    const chain = Array.from({ length: 8 }, (_, index) => node(String(index + 1), index === 0 ? null : String(index)));
    assert.deepEqual(canMove(chain, "1", "1"), { ok: false, reason: "self" });
    assert.deepEqual(canMove(chain, "1", "8"), { ok: false, reason: "cycle" });
    assert.deepEqual(canMove(chain, "1", "7"), { ok: false, reason: "cycle" });
    assert.deepEqual(canMove(chain, "1", null), { ok: true });
    assert.deepEqual(canMove(chain, "1", "missing"), { ok: false, reason: "missing" });

    // A 3-level subtree cannot fit under a depth-6 parent (6 + 3 > MAX_DEPTH).
    const branch = [node("b1", null), node("b2", "b1"), node("b3", "b2")];
    const deep = [...chain, ...branch];
    assert.deepEqual(canMove(deep, "b1", "6"), { ok: false, reason: "depth" });
    assert.deepEqual(canMove(deep, "b1", "5"), { ok: true });
  });

  it("inherits trash and archive state from ancestors", () => {
    const pages = [node("root", null), node("child", "root", "trashed"), node("grandchild", "child")];
    assert.equal(isEffectivelyHidden(pages, "grandchild", ["trashed"]), true);
    assert.equal(isEffectivelyHidden(pages, "root", ["trashed"]), false);
    assert.equal(isEffectivelyHidden([node("root", null, "archived"), node("child", "root")], "child", ["archived"]), true);
  });

  it("orders between neighbours and exposes rebalance", () => {
    assert.equal(orderBetween(null, null), 1000);
    assert.equal(orderBetween(null, 1000), 500);
    assert.equal(orderBetween(1000, null), 2000);
    assert.equal(orderBetween(1000, 2000), 1500);
    assert.equal(needsRebalance([1000, 1000]), true);
    assert.equal(needsRebalance([1000, 2000]), false);
    assert.deepEqual(rebalance(["a", "b"]), [
      { id: "a", order: 1000 },
      { id: "b", order: 2000 },
    ]);
  });

  it("computes indent and outdent targets", () => {
    const siblings = [node("a", null, "active", 1000), node("b", null, "active", 2000)];
    assert.deepEqual(indentTarget(siblings, "b"), { parentId: "a", order: 2000 });
    assert.equal(indentTarget(siblings, "a"), null);

    const pages = [
      node("root", null, "active", 1000),
      node("parent", "root", "active", 2000),
      node("child", "parent", "active", 1000),
      node("after", "root", "active", 3000),
    ];
    assert.deepEqual(outdentTarget(pages, "child"), { parentId: "root", order: 2500 });
    assert.equal(outdentTarget(pages, "root"), null);
  });
});