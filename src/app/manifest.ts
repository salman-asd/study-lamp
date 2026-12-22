import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Study Lamp",
    short_name: "Study Lamp",
    description: "Organize videos, roadmaps, goals and study resources.",
    lang: "en",
    start_url: "/dashboard?source=pwa",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#f8f5ed",
    theme_color: "#203d30",
    categories: ["education", "productivity"],
    launch_handler: {
      client_mode: "navigate-existing",
    },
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
      { src: "/icons/icon-192.v2.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.v2.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.v2.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-monochrome-512.v2.png", sizes: "512x512", type: "image/png", purpose: "monochrome" },
    ],
    screenshots: [
      {
        src: "/screenshots/notes-narrow.png",
        sizes: "1080x1920",
        type: "image/png",
        form_factor: "narrow",
        label: "Notes on a phone",
      },
      {
        src: "/screenshots/notes-wide.png",
        sizes: "1920x1080",
        type: "image/png",
        form_factor: "wide",
        label: "Notes on desktop",
      },
    ],
    shortcuts: [
      {
        name: "New Note",
        short_name: "New Note",
        url: "/notes?new=1",
        icons: [{ src: "/icons/icon-192.v2.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Study Materials",
        short_name: "Materials",
        url: "/study-materials",
        icons: [{ src: "/icons/icon-192.v2.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Continue Learning",
        short_name: "Continue",
        url: "/learning",
        icons: [{ src: "/icons/icon-192.v2.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Goals",
        short_name: "Goals",
        url: "/goals",
        icons: [{ src: "/icons/icon-192.v2.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
