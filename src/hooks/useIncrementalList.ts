"use client";
import * as React from "react";

/**
 * Renders a long list in pages: the next page is added when the sentinel gets near the
 * bottom of <main> (the app's scroll container; the window itself never scrolls).
 */
export function useIncrementalList<T>(items: T[], { pageSize = 24, resetKey = "" } = {}) {
  const [page, setPage] = React.useState({ key: resetKey, count: pageSize });
  // A new search or filter starts again from the first page, in the same render.
  const count = page.key === resetKey ? page.count : pageSize;
  const hasMore = count < items.length;
  const [sentinel, setSentinel] = React.useState<HTMLDivElement | null>(null);

  const loadMore = React.useCallback(() => {
    setPage({ key: resetKey, count: count + pageSize });
  }, [resetKey, count, pageSize]);

  React.useEffect(() => {
    if (!sentinel || !hasMore || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries[0].isIntersecting) loadMore(); },
      // `root` must be the scroll container, or rootMargin does not prefetch ahead.
      { root: sentinel.closest("main"), rootMargin: "0px 0px 600px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sentinel, hasMore, loadMore]);

  const visible = React.useMemo(() => items.slice(0, count), [items, count]);
  return { visible, hasMore, loadMore, sentinelRef: setSentinel };
}
