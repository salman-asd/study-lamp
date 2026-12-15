import { redirect } from "next/navigation";

// Continue Learning now lives as a tab of My Learning; keep old links working.
export default function ContinueLearningPage() {
  redirect("/learning?tab=continue");
}
