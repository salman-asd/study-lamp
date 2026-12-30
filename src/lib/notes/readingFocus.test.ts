import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { transitionReadingMode } from "./readingFocus";

describe("readingFocus state transitions", () => {
  it("restores focusMode=false on desktop when leaving Read if Focus was off before Read", () => {
    const entered = transitionReadingMode({
      nextReading: true,
      currentReading: false,
      currentFocusMode: false,
      focusBeforeReading: false,
      isPhone: false,
    });
    assert.deepEqual(entered, { reading: true, focusMode: true, focusBeforeReading: false });

    const exited = transitionReadingMode({
      nextReading: false,
      currentReading: entered.reading,
      currentFocusMode: entered.focusMode,
      focusBeforeReading: entered.focusBeforeReading,
      isPhone: false,
    });
    assert.deepEqual(exited, { reading: false, focusMode: false, focusBeforeReading: false });
  });

  it("restores focusMode=true on desktop when leaving Read if Focus was active before Read", () => {
    const entered = transitionReadingMode({
      nextReading: true,
      currentReading: false,
      currentFocusMode: true,
      focusBeforeReading: false,
      isPhone: false,
    });
    assert.deepEqual(entered, { reading: true, focusMode: true, focusBeforeReading: true });

    const exited = transitionReadingMode({
      nextReading: false,
      currentReading: entered.reading,
      currentFocusMode: entered.focusMode,
      focusBeforeReading: entered.focusBeforeReading,
      isPhone: false,
    });
    assert.deepEqual(exited, { reading: false, focusMode: true, focusBeforeReading: true });
  });

  it("never restores focusMode on phones when leaving Read", () => {
    const entered = transitionReadingMode({
      nextReading: true,
      currentReading: false,
      currentFocusMode: true,
      focusBeforeReading: false,
      isPhone: true,
    });
    assert.equal(entered.reading, true);
    assert.equal(entered.focusMode, true);

    const exited = transitionReadingMode({
      nextReading: false,
      currentReading: entered.reading,
      currentFocusMode: entered.focusMode,
      focusBeforeReading: entered.focusBeforeReading,
      isPhone: true,
    });
    assert.equal(exited.reading, false);
    assert.equal(exited.focusMode, false);
  });
});
