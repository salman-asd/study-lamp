import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  HIGHLIGHT_COLORS,
  TEXT_COLORS,
  colorFor,
  colorLabelFor,
  customHighlightValue,
  normalizeHex,
  sanitizeNoteColor,
} from "./noteColors";
import { NOTE_PALETTES, contrastRatio } from "./noteThemes";
import { parseRecent, pushRecent, serializeRecent } from "./recentColors";

// Mirrors the CSS custom properties in src/app/note-editor.css (:root and .dark).
const TEXT_TOKEN_HSL: Record<string, { light: string; dark: string }> = {
  gray: { light: "220 8% 42%", dark: "220 10% 68%" },
  red: { light: "2 66% 46%", dark: "2 80% 68%" },
  orange: { light: "24 84% 37%", dark: "26 88% 64%" },
  gold: { light: "42 85% 30%", dark: "45 90% 62%" },
  green: { light: "150 45% 30%", dark: "145 45% 62%" },
  teal: { light: "180 60% 26%", dark: "176 55% 60%" },
  blue: { light: "214 70% 44%", dark: "212 85% 70%" },
  purple: { light: "268 50% 44%", dark: "268 70% 76%" },
  pink: { light: "330 70% 40%", dark: "330 85% 72%" },
  brown: { light: "25 45% 33%", dark: "28 50% 62%" },
};

describe("note colours (N3, v11.4 P2)", () => {
  it("has 10 unique ids and token values for each palette", () => {
    for (const list of [TEXT_COLORS, HIGHLIGHT_COLORS]) {
      assert.equal(list.length, 10);
      assert.equal(new Set(list.map((color) => color.id)).size, 10);
      for (const color of list) assert.match(color.value, /^var\(--note-[ch]-[a-z]+\)$/);
    }
  });

  it("recognises tokens and reports old hex values as Custom", () => {
    assert.equal(colorLabelFor("var(--note-c-red)"), "Red");
    assert.equal(colorLabelFor("#111827"), "Custom");
    assert.equal(colorLabelFor(""), "Default");
    assert.equal(colorFor("var(--note-c-blue)")?.label, "Blue");
    assert.equal(colorFor("#fff"), null);
  });

  it("keeps every text colour readable (>= 4.5:1) on all 7 palettes in light and dark", () => {
    for (const color of TEXT_COLORS) {
      const channels = TEXT_TOKEN_HSL[color.id];
      assert.ok(channels, `missing HSL channels for ${color.id}`);
      for (const palette of NOTE_PALETTES) {
        const lightRatio = contrastRatio(channels.light, palette.light);
        assert.ok(
          lightRatio >= 4.5,
          `${color.id} light contrast on ${palette.key} is ${lightRatio.toFixed(2)} (< 4.5)`
        );
        const darkRatio = contrastRatio(channels.dark, palette.dark);
        assert.ok(
          darkRatio >= 4.5,
          `${color.id} dark contrast on ${palette.key} is ${darkRatio.toFixed(2)} (< 4.5)`
        );
      }
    }
  });

  it("validates stored colours with sanitizeNoteColor (D67)", () => {
    assert.equal(sanitizeNoteColor("var(--note-c-red)"), "var(--note-c-red)");
    assert.equal(sanitizeNoteColor("var(--note-h-teal)"), "var(--note-h-teal)");
    assert.equal(sanitizeNoteColor("#abc"), "#abc");
    assert.equal(sanitizeNoteColor("#aabbcc"), "#aabbcc");
    assert.equal(sanitizeNoteColor("rgb(1 2 3 / .4)"), "rgb(1 2 3 / .4)");
    assert.equal(sanitizeNoteColor("rgba(10, 20, 30, 0.5)"), "rgba(10, 20, 30, 0.5)");

    assert.equal(sanitizeNoteColor("red; position:fixed"), null);
    assert.equal(sanitizeNoteColor("url(x)"), null);
    assert.equal(sanitizeNoteColor("expression(1)"), null);
    assert.equal(sanitizeNoteColor("red"), null);
    assert.equal(sanitizeNoteColor("hsl(0 50% 50%)"), null);
    assert.equal(sanitizeNoteColor(""), null);
    assert.equal(sanitizeNoteColor("   "), null);
    assert.equal(sanitizeNoteColor(null), null);
    assert.equal(sanitizeNoteColor(`#${"a".repeat(60)}`), null);
  });

  it("normalizes hex and builds safe translucent custom highlights", () => {
    assert.equal(normalizeHex(" #AbC "), "#aabbcc");
    assert.equal(normalizeHex("#1D4ED8"), "#1d4ed8");
    assert.equal(normalizeHex("bad"), null);

    const hl = customHighlightValue("#ff0000");
    assert.equal(hl, "rgb(255 0 0 / 0.4)");
    assert.equal(sanitizeNoteColor(hl), hl);
    assert.equal(customHighlightValue("not-hex"), null);
  });

  it("keeps max 8 unique valid colours in recent list", () => {
    let list: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const hex = `#00000${i.toString(16)}`;
      list = pushRecent(list, hex);
    }
    assert.equal(list.length, 8);
    assert.equal(list[0], "#00000a");
    assert.equal(list[7], "#000003");

    // Re-picking an existing item moves it to the front without duplicating.
    list = pushRecent(list, "#000005");
    assert.equal(list.length, 8);
    assert.equal(list[0], "#000005");
    assert.equal(list.filter((x) => x === "#000005").length, 1);

    // Invalid colours are ignored.
    const unchanged = pushRecent(list, "expression(1)");
    assert.deepEqual(unchanged, list);

    // Parse drops invalid entries and caps at 8.
    const parsed = parseRecent(JSON.stringify(["#111111", "red; evil", "#111111", "#222222"]));
    assert.deepEqual(parsed, ["#111111", "#222222"]);
    assert.equal(serializeRecent(parsed), '["#111111","#222222"]');
    assert.deepEqual(parseRecent("not-json"), []);
  });
});
