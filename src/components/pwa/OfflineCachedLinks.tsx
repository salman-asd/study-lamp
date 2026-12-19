"use client";

import * as React from "react";
import Link from "next/link";

const CANDIDATE_LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/notes", label: "Notes" },
  { href: "/study-materials", label: "Study Materials" },
  { href: "/goals", label: "Goals" },
];

export function OfflineCachedLinks() {
  const [available, setAvailable] = React.useState<Array<{ href: string; label: string }>>([]);

  React.useEffect(() => {
    let active = true;
    async function checkCaches() {
      if (typeof caches === "undefined") return;
      try {
        const names = (await caches.keys()).filter((name) => name.startsWith("sl-") && name.endsWith("-shell"));
        if (names.length === 0) return;
        const matched = new Set<string>();
        for (const name of names) {
          const cache = await caches.open(name);
          for (const link of CANDIDATE_LINKS) {
            const hit = await cache.match(link.href, { ignoreSearch: true });
            if (hit) matched.add(link.href);
          }
        }
        if (active) {
          setAvailable(CANDIDATE_LINKS.filter((link) => matched.has(link.href)));
        }
      } catch {
        // Ignore cache read failures.
      }
    }
    void checkCaches();
    return () => {
      active = false;
    };
  }, []);

  if (available.length === 0) return null;

  return (
    <div className="pt-2">
      <p className="mb-2 text-xs font-medium text-muted-foreground">Available from cache on this device:</p>
      <div className="flex flex-wrap justify-center gap-2">
        {available.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium hover:bg-secondary"
          >
            {link.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
