export type LearningTab = "continue" | "watch-later" | "priority" | "favorites";

export const LEARNING_TAB_ORDER: readonly LearningTab[] = [
  "continue",
  "watch-later",
  "priority",
  "favorites",
];

export const LEARNING_TAB_COPY: Record<LearningTab, { title: string; description: string }> = {
  continue: {
    title: "Continue Watching",
    description: "Resume videos you've started, grouped by playlist.",
  },
  "watch-later": {
    title: "Watch Later",
    description: "Videos you've saved to come back to, grouped by playlist. Drag to reorder within a group.",
  },
  priority: {
    title: "Priority",
    description: "Videos you've marked important, ordered High → Medium → Low and grouped by playlist.",
  },
  favorites: {
    title: "Favorites",
    description: "Videos you've marked as favorites — independent of priority or watch later.",
  },
};

/** Unknown or missing tab values fall back to Continue. */
export function parseLearningTab(value: string | null | undefined): LearningTab {
  return value === "watch-later" || value === "priority" || value === "favorites" || value === "continue"
    ? value
    : "continue";
}

export function learningTabHref(tab: LearningTab): string {
  return tab === "continue" ? "/learning" : `/learning?tab=${tab}`;
}
