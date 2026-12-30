/**
 * Pure state transitions for Note Reading and Focus modes.
 */

export interface ReadingFocusTransition {
  reading: boolean;
  focusMode: boolean;
  focusBeforeReading: boolean;
}

export function transitionReadingMode(input: {
  nextReading: boolean;
  currentReading: boolean;
  currentFocusMode: boolean;
  focusBeforeReading: boolean;
  isPhone: boolean;
}): ReadingFocusTransition {
  const { nextReading, currentReading, currentFocusMode, focusBeforeReading, isPhone } = input;
  if (nextReading) {
    const savedFocus = currentReading ? focusBeforeReading : currentFocusMode;
    return {
      reading: true,
      focusMode: true,
      focusBeforeReading: savedFocus,
    };
  }
  return {
    reading: false,
    focusMode: focusBeforeReading && !isPhone,
    focusBeforeReading,
  };
}
