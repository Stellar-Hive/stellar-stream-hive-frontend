"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface UseAsyncResult<T> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
  /** True when `data` is a previously-successful snapshot and the most recent refresh attempt failed. */
  isStaleData: boolean;
  refetch: () => Promise<void>;
}

/**
 * A shared state machine for async operations with loading, error, refetch and stale-response handling.
 * Used by hooks that fetch data from APIs or contracts.
 */
export function useAsync<T>(
  loadFn: (isStale: () => boolean) => Promise<T | null>,
  dependencies: React.DependencyList,
  {
    onError = (err: unknown) => (err instanceof Error ? err.message : "Failed to load data."),
  }: {
    onError?: (err: unknown) => string;
  } = {},
): UseAsyncResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isStaleData, setIsStaleData] = useState(false);
  const dataRef = useRef<T | null>(null);
  dataRef.current = data;

  const load = useCallback(
    async (isStale: () => boolean = () => false) => {
      setIsLoading(true);
      setError(null);
      try {
        const result = await loadFn(isStale);
        if (isStale()) return;
        setData(result);
        setIsStaleData(false);
      } catch (err) {
        if (isStale()) return;
        setError(onError(err));
        // Keep the last successful snapshot visible on a transient failure
        // instead of blanking the view; callers can inspect isStaleData to
        // show a "showing last known data" notice and offer a manual retry.
        setIsStaleData(dataRef.current !== null);
      } finally {
        if (!isStale()) setIsLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    dependencies,
  );

  useEffect(() => {
    let ignore = false;
    load(() => ignore);
    return () => {
      ignore = true;
    };
  }, [load]);

  const refetch = useCallback(() => load(), [load]);

  return { data, isLoading, error, isStaleData, refetch };
}
