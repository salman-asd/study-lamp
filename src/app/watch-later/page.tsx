import { redirect } from "next/navigation";

// Watch Later now lives as a tab of My Learning; keep old links working.
export default function WatchLaterPage() {
  redirect("/learning?tab=watch-later");
}
