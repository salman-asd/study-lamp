import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { columnWidths } from "./documentViewerUtils";

describe("columnWidths", () => {
  it("follows the content, within limits, and ignores placeholder headings", () => {
    const widths = columnWidths({ columns: ["Column 1", "Qty", "Note"], rows: [["Sergel 20 tablets", "7", "x".repeat(100)]] });
    assert.deepEqual(widths, [162, 56, 280]);
  });
});
