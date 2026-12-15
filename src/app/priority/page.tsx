import { redirect } from "next/navigation";

// Priority now lives as a tab of My Learning; keep old links working.
export default function PriorityPage() {
  redirect("/learning?tab=priority");
}
