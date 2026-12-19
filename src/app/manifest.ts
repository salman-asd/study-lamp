import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Study Lamp",
    short_name: "Study Lamp",
    description: "Organize videos, roadmaps, goals and study resources.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f8f5ed",
    theme_color: "#203d30",
    categories: ["education", "productivity"],
    share_target: {
      action: "/capture",
      method: "GET",
      params: {
        title: "title",
        text: "text",
        url: "url",
      },
    },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Continue Learning", short_name: "Continue", url: "/learning" },
      { name: "Goals", short_name: "Goals", url: "/goals" },
      { name: "Library", short_name: "Library", url: "/library" },
    ],
  };
}
