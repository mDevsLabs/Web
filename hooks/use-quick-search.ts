"use client";

// SWR associe chaque réponse à sa requête : une réponse ancienne ne remplace
// jamais les résultats de la saisie courante, même après fermeture de la palette.
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { readJson } from "@/lib/client/read-json";
import type { SearchIndexResponse, SearchSourceKey } from "@/lib/search/types";

export function useQuickSearch<T = SearchIndexResponse>(
  query: string,
  open: boolean,
  limit: number,
  sources?: readonly SearchSourceKey[]
) {
  const normalizedQuery = query.trim();
  const sourcesParam = useMemo(
    () =>
      sources && sources.length > 0
        ? [...new Set(sources)].sort().join(",")
        : "",
    [sources]
  );

  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setDebouncedQuery(normalizedQuery), 160);
    return () => clearTimeout(timer);
  }, [normalizedQuery, open]);

  const abortRef = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    []
  );

  const ready = open && normalizedQuery.length >= 2;
  const current = ready && normalizedQuery === debouncedQuery;
  const swrKey = current
    ? `/api/recherche?q=${encodeURIComponent(normalizedQuery)}&limit=${limit}${sourcesParam ? `&sources=${encodeURIComponent(sourcesParam)}` : ""}`
    : null;

  const { data, error, isLoading, isValidating, mutate } = useSWR<T>(
    swrKey,
    async (url: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      return readJson<T>(url, { signal: controller.signal });
    },
    {
      keepPreviousData: true,
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    }
  );
  return {
    data: current ? data : undefined,
    error: current ? error : undefined,
    loading: ready && (!current || (isLoading && !error && !data)),
    retry: () => mutate().catch(() => undefined),
    retrying: isValidating,
  };
}
