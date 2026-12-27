import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isEmbedAllowed } from "./viewerCapability";

describe("isEmbedAllowed", () => {
  const desktop = { standalone: false, coarsePointer: false, width: 1440 };
  it("allows a desktop browser tab", () => assert.equal(isEmbedAllowed(desktop), true));
  it("refuses the installed app, touch devices and narrow windows", () => {
    assert.equal(isEmbedAllowed({ ...desktop, standalone: true }), false);
    assert.equal(isEmbedAllowed({ ...desktop, coarsePointer: true }), false);
    assert.equal(isEmbedAllowed({ ...desktop, width: 1023 }), false);
  });
});
