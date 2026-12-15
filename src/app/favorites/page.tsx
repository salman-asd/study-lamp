import { redirect } from "next/navigation";

// Favorites now lives as a tab of My Learning; keep old links working.
export default function FavoritesPage() {
  redirect("/learning?tab=favorites");
}
