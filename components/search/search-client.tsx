"use client";

import {
  AtomIcon,
  BookIcon,
  GithubIcon,
  GlobeIcon,
  ImageIcon,
  Loader2Icon,
  NewspaperIcon,
  RotateCcwIcon,
  SearchIcon,
  Share2Icon,
  VideoIcon,
  XIcon,
} from "@mdevs/icons";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { SearchAlertsPanel } from "@/components/search/search-alerts-panel";
import { SearchDedicatedFilters } from "@/components/search/search-dedicated-filters";
import { SearchDedicatedResults } from "@/components/search/search-dedicated-results";
import { SearchDrawerConversation } from "@/components/search/search-drawer-conversation";
import { SearchHistoryPopover } from "@/components/search/search-history-popover";
import { SearchHomeLanding } from "@/components/search/search-home-landing";
import { SearchImagesView } from "@/components/search/search-images-view";
import { SearchNewsView } from "@/components/search/search-news-view";
import {
  modelLabelFromResponse,
  SearchSummaryCard,
} from "@/components/search/search-summary-card";
import { SearchVideosView } from "@/components/search/search-videos-view";
import { SearchWebResults } from "@/components/search/search-web-results";
import { useTargetConversation } from "@/components/search/use-target-conversation";
import { useRecentSearches } from "@/hooks/use-recent-searches";
import {
  type ArxivSearchFilters,
  DEDICATED_SEARCH_TABS,
  DEFAULT_ARXIV_FILTERS,
  DEFAULT_GITHUB_FILTERS,
  type DedicatedSearchSourceKey,
  type GithubSearchFilters,
  type SearchDedicatedHit,
} from "@/lib/search/dedicated-sources";
import { isSearchableQuery } from "@/lib/search/query";
import {
  orderResults,
  type ResultPeriod,
  type ResultSort,
} from "@/lib/search/result-order";
import type { MaiSearchSourceKey } from "@/lib/search/sources";
import {
  MAI_SEARCH_SUMMARY_MODEL_ID,
  mergeStreamText,
  readSummaryStream,
  type SummarySource,
} from "@/lib/search/summary-stream";
import { isWikipediaArticleUrl } from "@/lib/search/wikipedia";
import type {
  SearchImageHit,
  SearchNewsHit,
  SearchVideoHit,
  SearchWebHit,
} from "@/lib/search/you-client";

type SearchTab =
  | "web"
  | "news"
  | "images"
  | "videos"
  | "wikipedia"
  | "github"
  | "arxiv";

type SummaryScope = "all" | DedicatedSearchSourceKey;

/** Une synthèse appartient à UNE portée : « Tout » ou une catégorie. */
type SummaryBlock = {
  isLoading: boolean;
  length: "normal" | "short" | "long";
  model: string | null;
  reasoning: string;
  sources: SummarySource[];
  substituted: boolean;
  summary: string;
};

const EMPTY_SUMMARY_BLOCK: SummaryBlock = {
  isLoading: false,
  length: "normal",
  model: null,
  reasoning: "",
  sources: [],
  substituted: false,
  summary: "",
};

function emptySummaries(): Record<SummaryScope, SummaryBlock> {
  return {
    all: { ...EMPTY_SUMMARY_BLOCK },
    arxiv: { ...EMPTY_SUMMARY_BLOCK },
    github: { ...EMPTY_SUMMARY_BLOCK },
  };
}

function isWikipediaHit(hit: { origin?: string; url: string }): boolean {
  return hit.origin === "wikipedia" || isWikipediaArticleUrl(hit.url);
}

export function SearchClient() {
  const router = useRouter();

  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [activeTab, setActiveTab] = useState<SearchTab>("web");
  const [sort, setSort] = useState<ResultSort>("relevance");
  const [period, setPeriod] = useState<ResultPeriod>("all");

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
  const [hasCopiedSummary, setHasCopiedSummary] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const [portalReady, setPortalReady] = useState(false);
  useEffect(() => setPortalReady(true), []);

  const inputRef = useRef<HTMLInputElement>(null);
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

  const {
    clear: clearRecent,
    forgetLater: forgetRecentLater,
    hasMore: historyHasMore,
    isLoading: historyLoading,
    loadMore: loadMoreHistory,
    pendingIds: historyPendingIds,
    pin: pinRecent,
    recent,
    refresh: refreshRecent,
    rename: renameRecent,
    undoForget: undoRecentForget,
  } = useRecentSearches();

  const {
    drawerAbortControllerRef,
    followupInput,
    handleCloseTargetConversation,
    handleCopyDrawerContent,
    handleRequestTargetSummary,
    handleSendDrawerToChat,
    handleSendFollowupMessage,
    hasCopiedDrawer,
    setFollowupInput,
    targetConversation,
  } = useTargetConversation({
    submittedQuery,
  });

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
        const requestedCount =
          typeof data.requestedCount === "number" ? data.requestedCount : null;
        const truncated = data.truncated === true;
        if (source === "github") {
          setGithubResults(hits);
        } else {
          setArxivResults(hits);
        }
        setDedicatedMeta((previous) => ({
          ...previous,
          [source]: { requestedCount, truncated },
        }));
        dedicatedLoadedRef.current.add(source);
        dedicatedCacheRef.current.set(key, {
          hits,
          requestedCount,
          truncated,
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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void runSearch();
    }
  };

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

  const handleCopyLink = (url: string) => {
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setCopiedUrl(url);
        window.setTimeout(() => setCopiedUrl(null), 2000);
        toast.success("Lien copié dans le presse-papier !");
      })
      .catch(() => toast.error("Impossible de copier le lien."));
  };

  const handleShareSearch = () => {
    if (typeof window !== "undefined") {
      const url = window.location.href;
      navigator.clipboard
        .writeText(url)
        .then(() => {
          toast.success("Lien de la recherche copié !");
        })
        .catch(() => {
          toast.error("Impossible de copier le lien.");
        });
    }
  };

  const handleCopySummary = () => {
    const summary = activeSummary.summary;
    if (!summary) return;
    navigator.clipboard
      .writeText(summary)
      .then(() => {
        setHasCopiedSummary(true);
        window.setTimeout(() => setHasCopiedSummary(false), 2000);
        toast.success("Synthèse copiée dans le presse-papier !");
      })
      .catch(() => {
        toast.error("Impossible de copier la synthèse.");
      });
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

  const handleSendToChat = () => {
    if (!submittedQuery || !activeSummary.summary) return;
    const prefilled = `Bonjour mAI, voici ce que j'ai trouvé sur mAI Search pour ma recherche "${submittedQuery}" :

${activeSummary.summary}

Peux-tu m'aider à analyser ou approfondir cela ?`;

    try {
      sessionStorage.setItem("mai_pending_chat_prompt", prefilled);
    } catch {}

    router.push(`/?prompt=${encodeURIComponent(prefilled)}`);
  };

  const wikipediaCount = useMemo(
    () => results.filter((result) => isWikipediaHit(result)).length,
    [results]
  );

  const filteredResults = useMemo(() => {
    const scoped =
      activeTab === "wikipedia"
        ? results.filter((result) => isWikipediaHit(result))
        : results;
    const byDomain = domainFilter
      ? scoped.filter((result) => {
          try {
            return new URL(result.url).hostname.includes(domainFilter);
          } catch {
            return true;
          }
        })
      : scoped;
    return orderResults(byDomain, sort, period);
  }, [activeTab, domainFilter, period, results, sort]);

  const orderedNews = useMemo(
    () => orderResults(news, sort, period),
    [news, period, sort]
  );

  const orderedImages = useMemo(() => {
    if (sort !== "title") {
      return images;
    }
    return [...images].sort((a, b) =>
      a.title.localeCompare(b.title, "fr", { sensitivity: "base" })
    );
  }, [images, sort]);

  const orderedVideos = useMemo(() => {
    if (sort !== "title") {
      return videos;
    }
    return [...videos].sort((a, b) =>
      a.title.localeCompare(b.title, "fr", { sensitivity: "base" })
    );
  }, [sort, videos]);

  const hasSearched = Boolean(submittedQuery);
  const historyProps = {
    hasMore: historyHasMore,
    isLoading: historyLoading,
    onClear: () => void clearRecent(),
    onForgetLater: (id: string) => forgetRecentLater(id),
    onLoadMore: () => void loadMoreHistory(),
    onOpen: (id: string) => void openHistoryEntry(id),
    onPin: (id: string, pinned: boolean) => void pinRecent(id, pinned),
    onRename: (id: string, title: string) => void renameRecent(id, title),
    onUndoForget: (id: string) => undoRecentForget(id),
    pendingIds: historyPendingIds,
    onRerun: (value: string) => {
      setQuery(value);
      void runSearch(value);
    },
    recent,
  };

  return (
    <div className="relative flex min-h-dvh bg-background text-foreground">
      <div className="relative flex min-h-dvh min-w-0 flex-1 flex-col">
        {hasSearched ? (
          <div className="flex flex-col w-full">
            <header className="sticky top-0 z-30 bg-background/80 backdrop-blur-md border-b border-border/40 px-4 py-3 sm:px-6">
              <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center gap-3 w-full">
                <SearchHistoryPopover
                  {...historyProps}
                  className="self-start md:self-auto"
                />
                <div
                  className="flex items-center gap-2 mr-2 cursor-pointer select-none shrink-0"
                  onClick={() => {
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
                  }}
                >
                  <div className="size-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center ring-1 ring-primary/20">
                    <SearchIcon className="size-4" />
                  </div>
                  <span className="font-bold text-sm tracking-tight hidden sm:inline">
                    mAI <span className="text-primary">Search</span>
                  </span>
                </div>

                <div className="relative flex-1 w-full flex items-center rounded-xl border border-border/70 bg-card/90 shadow-sm focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary/50">
                  <SearchIcon className="size-4 text-muted-foreground ml-3 shrink-0" />
                  <input
                    aria-label="Recherche mAI"
                    className="w-full bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60"
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Rechercher..."
                    ref={inputRef}
                    type="text"
                    value={query}
                  />
                  {query ? (
                    <button
                      aria-label="Effacer"
                      className="p-1.5 text-muted-foreground hover:text-foreground mr-1 rounded-md transition-colors cursor-pointer"
                      onClick={() => setQuery("")}
                      type="button"
                    >
                      <XIcon className="size-3.5" />
                    </button>
                  ) : null}
                  <button
                    className="mr-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3.5 py-1.5 text-xs font-semibold hover:opacity-90 active:scale-95 cursor-pointer disabled:opacity-40"
                    disabled={!isSearchableQuery(query) || isLoading}
                    onClick={() => void runSearch()}
                    type="button"
                  >
                    {isLoading ? (
                      <>
                        <Loader2Icon className="size-3.5 animate-spin" />
                        <span>Recherche...</span>
                      </>
                    ) : (
                      "Rechercher"
                    )}
                  </button>
                </div>

                <button
                  className="chip text-xs inline-flex items-center gap-1.5 py-1.5 px-3 cursor-pointer shrink-0"
                  onClick={handleShareSearch}
                  title="Partager cette recherche"
                  type="button"
                >
                  <Share2Icon className="size-3.5" />
                  <span>Partager</span>
                </button>
              </div>

              <div className="max-w-6xl mx-auto flex items-center gap-1.5 pt-3 overflow-x-auto w-full no-scrollbar">
                <button
                  className="chip text-xs inline-flex items-center gap-1.5 py-1.5 px-3 cursor-pointer shrink-0"
                  data-active={activeTab === "web" ? "true" : undefined}
                  onClick={() => setActiveTab("web")}
                  type="button"
                >
                  <GlobeIcon className="size-3.5" />
                  <span>Tous ({results.length})</span>
                </button>

                <button
                  className="chip text-xs inline-flex items-center gap-1.5 py-1.5 px-3 cursor-pointer shrink-0"
                  data-active={activeTab === "news" ? "true" : undefined}
                  onClick={() => setActiveTab("news")}
                  type="button"
                >
                  <NewspaperIcon className="size-3.5" />
                  <span>Actualités ({news.length})</span>
                </button>

                <button
                  className="chip text-xs inline-flex items-center gap-1.5 py-1.5 px-3 cursor-pointer shrink-0"
                  data-active={activeTab === "images" ? "true" : undefined}
                  onClick={() => setActiveTab("images")}
                  type="button"
                >
                  <ImageIcon className="size-3.5" />
                  <span>Images ({images.length})</span>
                </button>

                <button
                  className="chip text-xs inline-flex items-center gap-1.5 py-1.5 px-3 cursor-pointer shrink-0"
                  data-active={activeTab === "videos" ? "true" : undefined}
                  onClick={() => setActiveTab("videos")}
                  type="button"
                >
                  <VideoIcon className="size-3.5" />
                  <span>Vidéos ({videos.length})</span>
                </button>

                <button
                  className="chip text-xs inline-flex items-center gap-1.5 py-1.5 px-3 cursor-pointer shrink-0"
                  data-active={activeTab === "wikipedia" ? "true" : undefined}
                  onClick={() => setActiveTab("wikipedia")}
                  type="button"
                >
                  <BookIcon className="size-3.5" />
                  <span>Wikipédia ({wikipediaCount})</span>
                </button>

                {enabledSources?.includes("github") ? (
                  <button
                    className="chip text-xs inline-flex items-center gap-1.5 py-1.5 px-3 cursor-pointer shrink-0"
                    data-active={activeTab === "github" ? "true" : undefined}
                    onClick={() => handleTabChange("github")}
                    type="button"
                  >
                    <GithubIcon className="size-3.5" />
                    <span>
                      {DEDICATED_SEARCH_TABS.github.label} (
                      {githubResults.length})
                    </span>
                  </button>
                ) : null}

                {enabledSources?.includes("arxiv") ? (
                  <button
                    className="chip text-xs inline-flex items-center gap-1.5 py-1.5 px-3 cursor-pointer shrink-0"
                    data-active={activeTab === "arxiv" ? "true" : undefined}
                    onClick={() => handleTabChange("arxiv")}
                    type="button"
                  >
                    <AtomIcon className="size-3.5" />
                    <span>
                      {DEDICATED_SEARCH_TABS.arxiv.label} ({arxivResults.length}
                      )
                    </span>
                  </button>
                ) : null}
              </div>
            </header>

            <main className="max-w-6xl mx-auto w-full p-4 sm:p-6 flex flex-col gap-6">
              {isLoading ? (
                <motion.div
                  animate={{ opacity: 1, scale: 1 }}
                  className="surface-card flex flex-col items-center justify-center gap-3 p-10 sm:p-14 text-center"
                  initial={{ opacity: 0, scale: 0.98 }}
                  role="status"
                  transition={{ duration: 0.2 }}
                >
                  <div className="relative flex size-12 items-center justify-center">
                    <span className="absolute inset-0 rounded-full border-2 border-primary/20" />
                    <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-primary" />
                    <SearchIcon className="size-4 text-primary animate-pulse" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium text-foreground">
                      Recherche en cours…
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Interrogation des sources pour « {submittedQuery} »
                    </p>
                  </div>
                </motion.div>
              ) : null}

              {searchError && !isLoading ? (
                <div className="surface-card p-6 flex flex-col items-center justify-center gap-3 text-center border-destructive/40 bg-destructive/5">
                  <p className="text-sm font-semibold text-destructive">
                    {searchError}
                  </p>
                  <button
                    className="chip text-xs inline-flex items-center gap-1.5 py-1.5 px-3 cursor-pointer"
                    onClick={() => void runSearch()}
                    type="button"
                  >
                    <RotateCcwIcon className="size-3.5" />
                    <span>Réessayer la recherche</span>
                  </button>
                </div>
              ) : null}

              {(activeTab === "web" || activeTab === "news") && !isLoading ? (
                <div className="flex flex-wrap items-center gap-2 px-1 text-[11px] text-muted-foreground">
                  <label className="flex items-center gap-1.5">
                    Tri
                    <select
                      className="field-input rounded-lg border border-border/70 bg-card px-2 py-1 text-[11px] text-foreground"
                      onChange={(event) =>
                        setSort(event.target.value as ResultSort)
                      }
                      value={sort}
                    >
                      <option value="relevance">Pertinence</option>
                      <option value="date">Date</option>
                      <option value="title">Titre</option>
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5">
                    Période
                    <select
                      className="field-input rounded-lg border border-border/70 bg-card px-2 py-1 text-[11px] text-foreground"
                      onChange={(event) =>
                        setPeriod(event.target.value as ResultPeriod)
                      }
                      value={period}
                    >
                      <option value="all">Tout</option>
                      <option value="day">24 heures</option>
                      <option value="week">7 jours</option>
                      <option value="month">30 jours</option>
                      <option value="year">1 an</option>
                    </select>
                  </label>
                  {domainFilter ? (
                    <button
                      className="chip inline-flex items-center gap-1 px-2 py-1 text-[11px] text-foreground cursor-pointer"
                      onClick={() => setDomainFilter(null)}
                      type="button"
                    >
                      Domaine : {domainFilter} ✕
                    </button>
                  ) : null}
                </div>
              ) : null}

              {(activeTab === "web" ||
                activeTab === "wikipedia" ||
                activeTab === "github" ||
                activeTab === "arxiv") &&
              !isLoading ? (
                <div className="flex flex-col gap-6">
                  {activeTab === "web" ||
                  activeTab === "wikipedia" ||
                  activeSummary.summary ||
                  activeSummary.isLoading ||
                  activeSummary.sources.length > 0 ? (
                    <SearchSummaryCard
                      hasCopiedSummary={hasCopiedSummary}
                      isSummaryLoading={activeSummary.isLoading}
                      onCopySummary={handleCopySummary}
                      onRefineSummary={handleRefineSummary}
                      onSendToChat={handleSendToChat}
                      onVote={handleVote}
                      summary={activeSummary.summary}
                      summaryLength={activeSummary.length}
                      summaryModel={activeSummary.model}
                      summaryReasoning={activeSummary.reasoning}
                      summarySources={activeSummary.sources}
                      summarySubstituted={activeSummary.substituted}
                      vote={vote}
                    />
                  ) : null}

                  {activeTab === "web" || activeTab === "wikipedia" ? (
                    <SearchWebResults
                      activeTab={activeTab}
                      copiedUrl={copiedUrl}
                      domainFilter={domainFilter}
                      durationMs={durationMs}
                      filteredResults={filteredResults}
                      onCopyLink={handleCopyLink}
                      onRequestTargetSummary={handleRequestTargetSummary}
                      requestedCount={requestedCount}
                      setDomainFilter={setDomainFilter}
                      submittedQuery={submittedQuery}
                      truncated={truncated}
                      wikiFirst={wikiFirst}
                    />
                  ) : null}

                  {activeTab === "github" ? (
                    <>
                      <SearchDedicatedFilters
                        arxiv={arxivFilters}
                        disabled={dedicatedLoading !== null}
                        github={githubFilters}
                        onChange={handleDedicatedFilterChange}
                        source="github"
                      />
                      <SearchDedicatedResults
                        copiedUrl={copiedUrl}
                        error={dedicatedErrors.github ?? null}
                        hits={githubResults}
                        loading={dedicatedLoading === "github"}
                        onCopyLink={handleCopyLink}
                        onRequestTargetSummary={handleRequestTargetSummary}
                        onSummarize={handleSummarizeDedicated}
                        requestedCount={
                          dedicatedMeta.github?.requestedCount ?? null
                        }
                        source="github"
                        submittedQuery={submittedQuery}
                        truncated={dedicatedMeta.github?.truncated ?? false}
                      />
                    </>
                  ) : null}

                  {activeTab === "arxiv" ? (
                    <>
                      <SearchDedicatedFilters
                        arxiv={arxivFilters}
                        disabled={dedicatedLoading !== null}
                        github={githubFilters}
                        onChange={handleDedicatedFilterChange}
                        source="arxiv"
                      />
                      <SearchDedicatedResults
                        copiedUrl={copiedUrl}
                        error={dedicatedErrors.arxiv ?? null}
                        hits={arxivResults}
                        loading={dedicatedLoading === "arxiv"}
                        onCopyLink={handleCopyLink}
                        onRequestTargetSummary={handleRequestTargetSummary}
                        onSummarize={handleSummarizeDedicated}
                        requestedCount={
                          dedicatedMeta.arxiv?.requestedCount ?? null
                        }
                        source="arxiv"
                        submittedQuery={submittedQuery}
                        truncated={dedicatedMeta.arxiv?.truncated ?? false}
                      />
                    </>
                  ) : null}
                </div>
              ) : null}

              {activeTab === "news" && !isLoading ? (
                <SearchNewsView
                  copiedUrl={copiedUrl}
                  onCopyLink={handleCopyLink}
                  onRequestTargetSummary={handleRequestTargetSummary}
                  orderedNews={orderedNews}
                  submittedQuery={submittedQuery}
                />
              ) : null}

              {activeTab === "images" && !isLoading ? (
                <SearchImagesView
                  onCopyLink={handleCopyLink}
                  onRequestTargetSummary={handleRequestTargetSummary}
                  orderedImages={orderedImages}
                  submittedQuery={submittedQuery}
                />
              ) : null}

              {activeTab === "videos" && !isLoading ? (
                <SearchVideosView
                  onCopyLink={handleCopyLink}
                  onRequestTargetSummary={handleRequestTargetSummary}
                  orderedVideos={orderedVideos}
                  submittedQuery={submittedQuery}
                />
              ) : null}

              <SearchAlertsPanel
                currentQuery={submittedQuery || query}
                onSelectQuery={(q) => {
                  setQuery(q);
                  void runSearch(q);
                }}
              />
            </main>
          </div>
        ) : (
          <>
            <div className="absolute top-3 left-3 z-30 sm:top-4 sm:left-4">
              <SearchHistoryPopover {...historyProps} />
            </div>
            <SearchHomeLanding
              inputRef={inputRef}
              isLoading={isLoading}
              onKeyDown={handleKeyDown}
              onRunSearch={runSearch}
              query={query}
              recentSearches={recent}
              setQuery={setQuery}
            />
          </>
        )}

        {portalReady
          ? createPortal(
              <SearchDrawerConversation
                followupInput={followupInput}
                hasCopiedDrawer={hasCopiedDrawer}
                onClose={handleCloseTargetConversation}
                onCopyDrawerContent={handleCopyDrawerContent}
                onFollowupInputChange={setFollowupInput}
                onSendDrawerToChat={handleSendDrawerToChat}
                onSendFollowupMessage={handleSendFollowupMessage}
                targetConversation={targetConversation}
              />,
              document.body
            )
          : null}
      </div>
    </div>
  );
}
