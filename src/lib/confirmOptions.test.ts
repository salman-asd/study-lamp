import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CONFIRM_DEFAULT_LABELS, getConfirmTone, resolveConfirmLabels } from "./confirmOptions";

describe("resolveConfirmLabels", () => {
  it("uses the default labels when none are provided", () => {
    assert.deepEqual(resolveConfirmLabels({}), {
      confirmLabel: CONFIRM_DEFAULT_LABELS.confirmLabel,
      cancelLabel: CONFIRM_DEFAULT_LABELS.cancelLabel,
    });
    assert.deepEqual(CONFIRM_DEFAULT_LABELS, { confirmLabel: "Confirm", cancelLabel: "Cancel" });
  });

  it("uses provided labels and falls back for blank ones", () => {
    assert.deepEqual(resolveConfirmLabels({ confirmLabel: "Remove", cancelLabel: "Keep" }), {
      confirmLabel: "Remove",
      cancelLabel: "Keep",
    });
    assert.deepEqual(resolveConfirmLabels({ confirmLabel: "   ", cancelLabel: "" }), {
      confirmLabel: "Confirm",
      cancelLabel: "Cancel",
    });
  });
});

describe("getConfirmTone", () => {
  it("maps each tone to its icon and button style", () => {
    const danger = getConfirmTone("danger");
    assert.equal(danger.icon, "trash");
    assert.equal(danger.buttonVariant, "destructive");
    assert.match(danger.iconWrapClass, /destructive/);

    const warning = getConfirmTone("warning");
    assert.equal(warning.icon, "warning");
    assert.equal(warning.buttonVariant, "default");

    const neutral = getConfirmTone("neutral");
    assert.equal(neutral.icon, "help");
    assert.equal(neutral.buttonVariant, "default");
  });

  it("defaults to neutral for missing or unknown tones", () => {
    assert.equal(getConfirmTone(undefined).icon, "help");
    assert.equal(getConfirmTone(null).icon, "help");
    assert.equal(getConfirmTone("bogus" as never).icon, "help");
  });
});
