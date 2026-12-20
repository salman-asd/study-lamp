"use client";

import * as React from "react";

export interface LocalFirstListResult<T> {
  items: T[];
  fromCache: boolean;
  refreshPromise?: Promise<unknown>;
}

export interface UseLocalFirstListReturn<T> {
  items: T[];
  setItems: React.Dispatch<React.SetStateAction<T[]>>;
  fromCache: boolean;
  refreshing: boolean;
  loading: boolean;
  reload: () => void;
}

/**
 * Local-first list loader hook (P3): paints cached items immediately when available,
 * then applies the background server refresh through `onFresh` without flicker.
 */
export function useLocalFirstList<T>(
  key: string | null | undefined,
  loader: (onFresh: (items: T[]) => void) => Promise<LocalFirstListResult<T>>,
  options?: { onError?: (err: unknown) => void },
): UseLocalFirstListReturn<T> {
  const [state, setState] = React.useState<{
    key: string | null;
    items: T[];
    fromCache: boolean;
    refreshing: boolean;
    loaded: boolean;
  }>({
    key: null,
    items: [],
    fromCache: false,
    refreshing: false,
    loaded: false,
  });
  const [reloadTick, setReloadTick] = React.useState(0);
  const loaderRef = React.useRef(loader);
  const onErrorRef = React.useRef(options?.onError);

  React.useEffect(() => {
    loaderRef.current = loader;
    onErrorRef.current = options?.onError;
  }, [loader, options?.onError]);

  const reload = React.useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  React.useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setState((prev) =>
        prev.key === key
          ? { ...prev, refreshing: true }
          : { key, items: [], fromCache: false, refreshing: true, loaded: false },
      );
    });

    const onFresh = (freshItems: T[]) => {
      if (cancelled) return;
      setState({
        key,
        items: freshItems,
        fromCache: false,
        refreshing: false,
        loaded: true,
      });
    };

    loaderRef
      .current(onFresh)
      .then((res) => {
        if (cancelled) return;
        const waitingRefresh = Boolean(res.refreshPromise);
        setState({
          key,
          items: res.items,
          fromCache: res.fromCache,
          refreshing: waitingRefresh,
          loaded: true,
        });
        if (res.refreshPromise) {
          void res.refreshPromise.finally(() => {
            if (cancelled) return;
            setState((prev) => (prev.key === key ? { ...prev, refreshing: false } : prev));
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        onErrorRef.current?.(err);
        setState((prev) =>
          prev.key === key
            ? { ...prev, refreshing: false, loaded: true }
            : { key, items: [], fromCache: false, refreshing: false, loaded: true },
        );
      });

    return () => {
      cancelled = true;
    };
  }, [key, reloadTick]);

  const setItems = React.useCallback<React.Dispatch<React.SetStateAction<T[]>>>(
    (updater) => {
      setState((prev) => {
        if (!key || prev.key !== key) return prev;
        const nextItems = typeof updater === "function" ? (updater as (curr: T[]) => T[])(prev.items) : updater;
        return { ...prev, items: nextItems };
      });
    },
    [key],
  );

  const matchesKey = Boolean(key && state.key === key);
  return {
    items: matchesKey ? state.items : [],
    setItems,
    fromCache: matchesKey ? state.fromCache : false,
    refreshing: matchesKey ? state.refreshing : false,
    loading: Boolean(key) && (!matchesKey || !state.loaded),
    reload,
  };
}
