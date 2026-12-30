import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  NOTE_FOREGROUND_DARK,
  NOTE_FOREGROUND_LIGHT,
  NOTE_PALETTES,
  NOTE_BG_KEYS,
  contrastRatio,
  isNoteBg,
  isNoteFont,
  isNoteWidth,
  notePalette,
} from "./noteThemes";

describe("note appearance themes (N2)", () => {
  it("has seven unique palettes with Paper as the default", () => {
    assert.equal(NOTE_PALETTES.length, 7);
    assert.equal(new Set(NOTE_BG_KEYS).size, 7);
    assert.equal(notePalette("paper").name, "Paper");
    assert.equal(notePalette("paper"), NOTE_PALETTES[0]);
  });

  it("keeps text readable on every palette in light and dark (AA)", () => {
    for (const palette of NOTE_PALETTES) {
      assert.ok(
        contrastRatio(NOTE_FOREGROUND_LIGHT, palette.light) >= 4.5,
        `${palette.key} light contrast is too low`
      );
      assert.ok(
        contrastRatio(NOTE_FOREGROUND_DARK, palette.dark) >= 4.5,
        `${palette.key} dark contrast is too low`
      );
    }
  });

  it("gives every palette distinct swatch colours in light and dark with readable checkmarks", () => {
    const lightSwatches = NOTE_PALETTES.map((palette) => palette.swatchLight);
    const darkSwatches = NOTE_PALETTES.map((palette) => palette.swatchDark);
    assert.equal(new Set(lightSwatches).size, NOTE_PALETTES.length);
    assert.equal(new Set(darkSwatches).size, NOTE_PALETTES.length);
    for (const palette of NOTE_PALETTES) {
      assert.ok(palette.swatchLight.trim().length > 0, `${palette.key} missing swatchLight`);
      assert.ok(palette.swatchDark.trim().length > 0, `${palette.key} missing swatchDark`);
      assert.ok(
        contrastRatio(NOTE_FOREGROUND_LIGHT, palette.swatchLight) >= 4.5,
        `${palette.key} light swatch checkmark contrast is too low`
      );
      assert.ok(
        contrastRatio(NOTE_FOREGROUND_DARK, palette.swatchDark) >= 4.5,
        `${palette.key} dark swatch checkmark contrast is too low`
      );
    }
  });

  it("validates the three preference values", () => {
    assert.equal(isNoteBg("sage"), true);
    assert.equal(isNoteBg("neon"), false);
    assert.equal(isNoteFont("serif"), true);
    assert.equal(isNoteFont("comic"), false);
    assert.equal(isNoteWidth("wide"), true);
    assert.equal(isNoteWidth("huge"), false);
    assert.equal(notePalette("nope" as never), NOTE_PALETTES[0]);
  });
});
