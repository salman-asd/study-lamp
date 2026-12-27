import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { recentlyRead } from "./documentFilters";

const at = (id: string, ms: number | null) => ({ id, readerProgress: ms === null ? null : { updatedAt: { toMillis: () => ms } } });

describe("recentlyRead", () => {
  it("returns opened documents newest first, up to the limit", () => {
    const result = recentlyRead([at("a", 1), at("b", null), at("c", 9), at("d", 5), at("e", 3)]);
    assert.deepEqual(result.map((item) => item.id), ["c", "d", "e"]);
  });
});
