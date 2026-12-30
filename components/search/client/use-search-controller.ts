"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  EMPTY_SUMMARY_BLOCK,
  emptySummaries,
  type SearchTab,
  type SummaryBlock,
  type SummaryScope,
} from "@/components/search/search-client-parts";
import { modelLabelFromResponse } from "@/components/search/search-summary-card";
import { useTargetConversation } from "@/components/search/use-target-conversation";
import {
  type ArxivSearchFilters,
  DEFAULT_ARXIV_FILTERS,
  DEFAULT_GITHUB_FILTERS,
  type DedicatedSearchSourceKey,
  type GithubSearchFilters,
  type SearchDedicatedHit,
} from "@/lib/search/dedicated-sources";
import { isSearchableQuery } from "@/lib/search/query";
import type { MaiSearchSourceKey } from "@/lib/search/sources";
import {
  MAI_SEARCH_SUMMARY_MODEL_ID,
  mergeStreamText,
  readSummaryStream,
  type SummarySource,
} from "@/lib/search/summary-stream";
import type {
  SearchImageHit,
  SearchNewsHit,
  SearchVideoHit,
  SearchWebHit,
} from "@/lib/search/you-client";

/**
 * Contrôleur de la recherche mAI : exécution générale, catégories dédiées
 * avec cache, synthèses en flux par portée, historique et tiroir de suivi.
 */
export function useSearchController({
  refreshRecent,
}: {
  refreshRecent: () => unknown;
}) {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [activeTab, setActiveTab] = useState<SearchTab>("web");

  const [isLoading, setIsLoading] = useState(false);
  const [results, setResults] = useState<SearchWebHit[]>([]);
  const [images, setImages] = useState<SearchImageHit[]>([]);
  const [news, setNews] = useState<SearchNewsHit[]>([]);
  const [videos, setVideos] = useState<SearchVideoHit[]>([]);
  const [searchId, setSearchId] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Une synthèse PAR PORTÉE : générer celle de GitHub ne détruit pas celle de
  // « Tout », et chaque carte garde ses sources, son modèle et sa longueur.
  const [summaries, setSummaries] =
    useState<Record<SummaryScope, SummaryBlock>>(emptySummaries);
  const summaryScope: SummaryScope =
    activeTab === "github" ? "github" : activeTab === "arxiv" ? "arxiv" : "all";
  const activeSummary = summaries[summaryScope];
  const [vote, setVote] = useState<"good" | "bad" | null>(null);

  const searchAbortRef = useRef<AbortController | null>(null);
  // Un flux de synthèse par portée : changer d'onglet n'interrompt pas la
  // synthèse de l'autre portée et ne laisse pas de carte en chargement.
  const summaryControllersRef = useRef<
    Partial<Record<SummaryScope, AbortController>>
  >({});
  const abortAllSummaries = useCallback(() => {
    for (const controller of Object.values(summaryControllersRef.current)) {
      controller?.abort();
    }
    summaryControllersRef.current = {};
  }, []);

  const [requestedCount, setRequestedCount] = useState<number | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [wikiFirst, setWikiFirst] = useState(false);
  const [domainFilter, setDomainFilter] = useState<string | null>(null);

  // Catégories dédiées : elles ont leurs propres résultats, filtres et états.
  // Les tableaux initiaux viennent de la recherche générale ; un changement de
  // filtre ne recharge QUE la catégorie concernée via la route dédiée.
  const [githubResults, setGithubResults] = useState<SearchDedicatedHit[]>([]);
  const [arxivResults, setArxivResults] = useState<SearchDedicatedHit[]>([]);
  // Sources autorisées par les préférences, renvoyées par le serveur : une
  // source désactivée ne doit pas garder un onglet vide et trompeur.
  const [enabledSources, setEnabledSources] = useState<
    MaiSearchSourceKey[] | null
  >(null);
  const [githubFilters, setGithubFilters] = useState<GithubSearchFilters>(
    DEFAULT_GITHUB_FILTERS
  );
  const [arxivFilters, setArxivFilters] = useState<ArxivSearchFilters>(
    DEFAULT_ARXIV_FILTERS
  );
  const [dedicatedLoading, setDedicatedLoading] =
    useState<DedicatedSearchSourceKey | null>(null);
  const [dedicatedErrors, setDedicatedErrors] = useState<{
    arxiv?: string;
    github?: string;
  }>({});
  const [dedicatedMeta, setDedicatedMeta] = useState<
    Partial<
      Record<
        DedicatedSearchSourceKey,
        { requestedCount: number | null; truncated: boolean }
      >
    >
  >({});
  const dedicatedAbortRef = useRef<AbortController | null>(null);
  const dedicatedLoadedRef = useRef(new Set<DedicatedSearchSourceKey>());
  const dedicatedCacheRef = useRef(
    new Map<
      string,
      {
        hits: SearchDedicatedHit[];
        requestedCount: number | null;
        truncated: boolean;
      }
    >()
  );

  const target = useTargetConversation({ submittedQuery });
  const { drawerAbortControllerRef } = target;

  const patchSummary = useCallback(
    (scope: SummaryScope, patch: Partial<SummaryBlock>) => {
      setSummaries((previous) => ({
        ...previous,
        [scope]: { ...previous[scope], ...patch },
      }));
    },
    []
  );

  const fetchSummary = useCallback(
    async (
      q: string,
      currentSearchId: string | null,
      hits: Array<SearchWebHit | SearchDedicatedHit>,
      length: "normal" | "short" | "long" = "normal",
      scope: SummaryScope = "all"
    ) => {
      summaryControllersRef.current[scope]?.abort();
      const controller = new AbortController();
      summaryControllersRef.current[scope] = controller;

      patchSummary(scope, {
        isLoading: true,
        length,
        model: null,
        reasoning: "",
        sources: [],
        substituted: false,
        summary: "",
      });

      try {
        const response = await fetch("/api/mai-search/summary", {
          body: JSON.stringify({
            length,
            modelId: MAI_SEARCH_SUMMARY_MODEL_ID,
            query: q,
            // Une synthèse de catégorie ne doit pas écraser la synthèse
            // globale enregistrée dans l'historique.
            searchId: scope === "all" ? currentSearchId : null,
            searchResults: hits,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error("Impossible de générer le résumé.");
        }

        const modelLabel = modelLabelFromResponse(response);
        if (modelLabel) {
          patchSummary(scope, { model: modelLabel });
        }
        patchSummary(scope, {
          substituted: response.headers.get("X-Model-Substituted") === "1",
        });

        let accumulated = "";
        let reasoningAccumulator = "";
        let streamError: string | null = null;
        await readSummaryStream(response, (event) => {
          if (event.type === "reasoning-delta") {
            reasoningAccumulator = mergeStreamText(
              reasoningAccumulator,
              event.delta
            );
            patchSummary(scope, { reasoning: reasoningAccumulator });
          } else if (event.type === "text-delta") {
            accumulated = mergeStreamText(accumulated, event.delta);
            patchSummary(scope, { summary: accumulated });
          } else if (event.type === "sources") {
            patchSummary(scope, { sources: event.sources });
          } else if (event.type === "error") {
            streamError = event.message;
          }
        });
        if (streamError) {
          throw new Error(streamError);
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : "Impossible de synthétiser la recherche.";
        patchSummary(scope, {
          summary: `Erreur lors de la génération de la synthèse : ${message}`,
        });
      } finally {
        // Seul le flux encore propriétaire de cette portée peut éteindre le
        // chargement : un ancien flux annulé ne masque pas l'indicateur du
        // nouveau.
        if (summaryControllersRef.current[scope] === controller) {
          delete summaryControllersRef.current[scope];
          patchSummary(scope, { isLoading: false });
        }
      }
    },
    [patchSummary]
  );

  const runSearch = useCallback(
    async (
      overrideQuery?: string,
      options?: {
        historyId?: string;
        keepSummary?: boolean;
        vote?: "good" | "bad" | null;
      }
    ) => {
      const q = (overrideQuery ?? query).trim();
      if (!isSearchableQuery(q)) {
        return;
      }

      if (searchAbortRef.current) {
        searchAbortRef.current.abort();
      }
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setSubmittedQuery(q);
      setIsLoading(true);
      setResults([]);
      setImages([]);
      setNews([]);
      setVideos([]);
      setSearchError(null);
      setDomainFilter(null);
      setDurationMs(null);
      setRequestedCount(null);
      setTruncated(false);
      setWikiFirst(false);
      setGithubResults([]);
      setArxivResults([]);
      setDedicatedErrors({});
      setDedicatedMeta({});
      dedicatedCacheRef.current.clear();
      dedicatedLoadedRef.current.clear();
      setVote(options?.vote ?? null);

      if (!options?.keepSummary) {
        // Une nouvelle requête invalide TOUTES les synthèses : garder celles
        // d'une catégorie afficherait les sources d'une autre recherche.
        abortAllSummaries();
        setSummaries(emptySummaries());
      }

      if (typeof window !== "undefined") {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set("q", q);
        window.history.replaceState({}, "", nextUrl.toString());
      }

      try {
        const res = await fetch("/api/mai-search", {
          body: JSON.stringify({
            historyId: options?.historyId,
            query: q,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
          signal: controller.signal,
        });

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errData.error ||
              `Erreur ${res.status} lors de l'appel au moteur de recherche.`
          );
        }

        const data = (await res.json()) as {
          arxiv?: SearchDedicatedHit[];
          durationMs?: number;
          error?: string;
          errors?: { arxiv?: string; github?: string };
          github?: SearchDedicatedHit[];
          images?: SearchImageHit[];
          news?: SearchNewsHit[];
          requestedCount?: number;
          results?: SearchWebHit[];
          searchId?: string;
          sources?: MaiSearchSourceKey[];
          truncated?: boolean;
          videos?: SearchVideoHit[];
          wikiFirst?: boolean;
        };

        if (controller.signal.aborted) {
          return;
        }

        const searchResults = Array.isArray(data.results) ? data.results : [];
        const githubHits = Array.isArray(data.github) ? data.github : [];
        const arxivHits = Array.isArray(data.arxiv) ? data.arxiv : [];
        setResults(searchResults);
        setGithubResults(githubHits);
        setArxivResults(arxivHits);
        const authorized = Array.isArray(data.sources) ? data.sources : null;
        setEnabledSources(authorized);
        if (
          authorized &&
          (activeTab === "github" || activeTab === "arxiv") &&
          !authorized.includes(activeTab)
        ) {
          setActiveTab("web");
        }
        dedicatedLoadedRef.current.add("github");
        dedicatedLoadedRef.current.add("arxiv");
        setDedicatedErrors(data.errors ?? {});
        setImages(Array.isArray(data.images) ? data.images : []);
        setNews(Array.isArray(data.news) ? data.news : []);
        setVideos(Array.isArray(data.videos) ? data.videos : []);
        setSearchId(data.searchId || null);
        setRequestedCount(
          typeof data.requestedCount === "number" ? data.requestedCount : null
        );
        setTruncated(data.truncated === true);
        setWikiFirst(data.wikiFirst === true);
        setDurationMs(
          typeof data.durationMs === "number" ? data.durationMs : null
        );

        void refreshRecent();

        const usable = [
          ...searchResults.filter((hit) => !hit.isDisambiguation),
          ...githubHits,
          ...arxivHits,
        ];
        if (!options?.keepSummary && usable.length === 0) {
          patchSummary("all", {
            isLoading: false,
            summary:
              "Les résultats ne contiennent aucune source à synthétiser.",
            substituted: false,
          });
        } else if (!options?.keepSummary) {
          void fetchSummary(
            q,
            data.searchId || null,
            [...searchResults, ...githubHits, ...arxivHits],
            "normal",
            "all"
          );
        } else if (data.searchId) {
          setSearchId(data.searchId);
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : "Impossible d'effectuer la recherche.";
        setSearchError(message);
        toast.error(message);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    },
    [
      abortAllSummaries,
      activeTab,
      fetchSummary,
      patchSummary,
      query,
      refreshRecent,
    ]
  );

  /**
   * Rafraîchit UNE catégorie dédiée après un changement de filtre.
   *
   * Les résultats par défaut arrivent avec la recherche générale : cette
   * fonction ne sert qu'aux filtres, et son cache évite de redemander deux
   * fois la même combinaison (GitHub n'autorise que dix recherches par minute
   * sans jeton).
   */
  const runDedicatedSearch = useCallback(
    async (
      source: DedicatedSearchSourceKey,
      filters: GithubSearchFilters | ArxivSearchFilters
    ) => {
      const q = submittedQuery.trim();
      if (!q) {
        return;
      }
      const key = `${source}:${JSON.stringify(filters)}:${q.toLowerCase()}`;
      const cached = dedicatedCacheRef.current.get(key);
      if (cached) {
        if (source === "github") {
          setGithubResults(cached.hits);
        } else {
          setArxivResults(cached.hits);
        }
        setDedicatedMeta((previous) => ({
          ...previous,
          [source]: {
            requestedCount: cached.requestedCount,
            truncated: cached.truncated,
          },
        }));
        setDedicatedErrors((previous) => ({
          ...previous,
          [source]: undefined,
        }));
        dedicatedLoadedRef.current.add(source);
        return;
      }

      dedicatedAbortRef.current?.abort();
      const controller = new AbortController();
      dedicatedAbortRef.current = controller;
      setDedicatedLoading(source);
      setDedicatedErrors((previous) => ({ ...previous, [source]: undefined }));

      try {
        const response = await fetch("/api/mai-search/dedicated", {
          body: JSON.stringify({
            filters: { filters, source },
            query: q,
            source,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
          signal: controller.signal,
        });
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
          requestedCount?: number;
          results?: SearchDedicatedHit[];
          truncated?: boolean;
        };
        if (!response.ok) {
          throw new Error(
            data.error || "Impossible d'appliquer ces filtres pour le moment."
          );
        }
        if (controller.signal.aborted) {
          return;
        }
        const hits = Array.isArray(data.results) ? data.results : [];
        const nextRequestedCount =
          typeof data.requestedCount === "number" ? data.requestedCount : null;
        const nextTruncated = data.truncated === true;
        if (source === "github") {
          setGithubResults(hits);
        } else {
          setArxivResults(hits);
        }
        setDedicatedMeta((previous) => ({
          ...previous,
          [source]: {
            requestedCount: nextRequestedCount,
            truncated: nextTruncated,
          },
        }));
        dedicatedLoadedRef.current.add(source);
        dedicatedCacheRef.current.set(key, {
          hits,
          requestedCount: nextRequestedCount,
          truncated: nextTruncated,
        });
        if (data.error) {
          setDedicatedErrors((previous) => ({
            ...previous,
            [source]: String(data.error),
          }));
        }
      } catch (error: unknown) {
        if (error instanceof Error && error.name === "AbortError") {
          return;
        }
        setDedicatedErrors((previous) => ({
          ...previous,
          [source]:
            error instanceof Error
              ? error.message
              : "Impossible d'appliquer ces filtres pour le moment.",
        }));
      } finally {
        if (!controller.signal.aborted) {
          setDedicatedLoading(null);
        }
      }
    },
    [submittedQuery]
  );

  const handleTabChange = (tab: SearchTab) => {
    setActiveTab(tab);
    if (tab !== "github" && tab !== "arxiv") {
      return;
    }
    if (dedicatedLoadedRef.current.has(tab)) {
      return;
    }
    void runDedicatedSearch(
      tab,
      tab === "github" ? githubFilters : arxivFilters
    );
  };

  const handleDedicatedFilterChange = (
    change:
      | { filters: ArxivSearchFilters; source: "arxiv" }
      | { filters: GithubSearchFilters; source: "github" }
  ) => {
    if (change.source === "github") {
      setGithubFilters(change.filters);
    } else {
      setArxivFilters(change.filters);
    }
    void runDedicatedSearch(change.source, change.filters);
  };

  const handleSummarizeDedicated = () => {
    const scope = activeTab === "github" ? "github" : "arxiv";
    const hits = scope === "github" ? githubResults : arxivResults;
    if (submittedQuery && hits.length > 0) {
      void fetchSummary(
        submittedQuery,
        null,
        hits,
        summaries[scope].length,
        scope
      );
    }
  };

  const openHistoryEntry = useCallback(
    async (id: string) => {
      try {
        const response = await fetch(`/api/mai-search/recent?id=${id}`, {
          cache: "no-store",
        });
        if (!response.ok) {
          return;
        }
        const data = (await response.json()) as {
          query?: {
            id: string;
            query: string;
            reasoning?: string | null;
            summary?: string | null;
            summarySources?: SummarySource[] | null;
            vote?: "good" | "bad" | null;
          };
        };
        const row = data.query;
        if (!row?.query) {
          return;
        }
        setQuery(row.query);
        setActiveTab("web");
        // Les sources enregistrées avec la synthèse sont restaurées ; les
        // autres portées repartent d'un bloc propre pour ne pas mélanger
        // deux recherches.
        abortAllSummaries();
        setSummaries({
          ...emptySummaries(),
          all: {
            ...EMPTY_SUMMARY_BLOCK,
            ...(row.summary
              ? {
                  reasoning: row.reasoning ?? "",
                  sources: Array.isArray(row.summarySources)
                    ? row.summarySources
                    : [],
                  summary: row.summary,
                }
              : {}),
          },
        });
        if (row.summary) {
          setSearchId(row.id);
          void runSearch(row.query, {
            historyId: row.id,
            keepSummary: true,
            vote: row.vote ?? null,
          });
          return;
        }
        void runSearch(row.query);
      } catch {
        toast.error("Impossible d'ouvrir cette recherche.");
      }
    },
    [abortAllSummaries, runSearch]
  );

  const initialQueryRef = useRef<string | null>(null);
  const searchRef = useRef(runSearch);
  searchRef.current = runSearch;
  useEffect(() => {
    if (initialQueryRef.current !== null) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const depuisUrl = params.get("q")?.trim() ?? "";
    if (!depuisUrl) {
      return;
    }
    initialQueryRef.current = depuisUrl;
    setQuery(depuisUrl);
    void searchRef.current(depuisUrl);
  }, []);

  useEffect(
    () => () => {
      searchAbortRef.current?.abort();
      abortAllSummaries();
      drawerAbortControllerRef.current?.abort();
    },
    [abortAllSummaries, drawerAbortControllerRef]
  );

  const handleVote = async (newVote: "good" | "bad") => {
    if (vote === newVote) return;
    setVote(newVote);
    toast.success(
      newVote === "good"
        ? "Merci pour votre retour positif !"
        : "Merci, retour pris en compte pour améliorer les synthèses."
    );

    // Une synthèse de catégorie n'a pas de ligne d'historique : voter ne doit
    // pas modifier le vote de la synthèse globale.
    if (searchId && summaryScope === "all") {
      try {
        await fetch("/api/mai-search/vote", {
          body: JSON.stringify({ searchId, vote: newVote }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
      } catch {
        toast.error("Impossible d'enregistrer votre retour.");
      }
    }
  };

  const handleRefineSummary = (length: "short" | "normal" | "long") => {
    if (!submittedQuery) return;
    const hits =
      summaryScope === "github"
        ? githubResults
        : summaryScope === "arxiv"
          ? arxivResults
          : results;
    void fetchSummary(submittedQuery, searchId, hits, length, summaryScope);
  };

  const resetSearch = () => {
    searchAbortRef.current?.abort();
    abortAllSummaries();
    setIsLoading(false);
    setSummaries(emptySummaries());
    setSubmittedQuery("");
    setQuery("");
    setResults([]);
    setImages([]);
    setNews([]);
    setVideos([]);
    setSearchError(null);
  };

  return {
    activeSummary,
    activeTab,
    arxivFilters,
    arxivResults,
    dedicatedErrors,
    dedicatedLoading,
    dedicatedMeta,
    domainFilter,
    durationMs,
    enabledSources,
    githubFilters,
    githubResults,
    handleDedicatedFilterChange,
    handleRefineSummary,
    handleSummarizeDedicated,
    handleTabChange,
    handleVote,
    images,
    isLoading,
    news,
    openHistoryEntry,
    query,
    requestedCount,
    resetSearch,
    results,
    runSearch,
    searchError,
    setActiveTab,
    setDomainFilter,
    setQuery,
    submittedQuery,
    target,
    truncated,
    videos,
    vote,
    wikiFirst,
  };
}
