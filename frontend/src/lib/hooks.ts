"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AltairApiError } from "./api";

interface UseApiOptions {
  /** Poll interval in ms. Polling stops automatically when `active` is false. */
  pollMs?: number;
  active?: boolean;
  immediate?: boolean;
}

interface UseApiResult<T> {
  data: T | null;
  error: AltairApiError | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

/**
 * Fetch-with-polling. ALTAIR's pipeline is long-running, so most views need to
 * follow a project as it moves through stages; polling stops as soon as the
 * caller says the work is finished, so a completed project costs nothing.
 */
export function useApi<T>(
  fetcher: () => Promise<T>,
  deps: unknown[],
  { pollMs, active = true, immediate = true }: UseApiOptions = {},
): UseApiResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<AltairApiError | null>(null);
  const [loading, setLoading] = useState(immediate);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const run = useCallback(async () => {
    try {
      const result = await fetcherRef.current();
      if (!mounted.current) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (!mounted.current) return;
      setError(err instanceof AltairApiError
        ? err
        : new AltairApiError(0, { message: String(err) }));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (immediate) {
      setLoading(true);
      void run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    if (!pollMs || !active) return;
    const id = setInterval(() => { void run(); }, pollMs);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollMs, active, ...deps]);

  return { data, error, loading, refresh: run };
}

/** True while a project is still moving through the pipeline. */
export function isProjectActive(status: string | null | undefined): boolean {
  return !!status && !["complete", "failed", "created"].includes(status);
}
