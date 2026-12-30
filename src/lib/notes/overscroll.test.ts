import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { overscrollStretch } from "./overscroll";

describe("overscrollStretch", () => {
  it("resists overscroll and converges on a 40px stretch", () => {
    assert.equal(overscrollStretch(0), 0);
    assert.equal(overscrollStretch(-10), 0);
    assert.ok(overscrollStretch(20) > 0);
    assert.ok(overscrollStretch(20) < overscrollStretch(80));
    assert.ok(overscrollStretch(80) < 40);
    assert.equal(overscrollStretch(100000), 40);
  });
});
