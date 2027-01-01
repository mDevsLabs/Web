"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { SearchResultsHeader } from "@/components/search/client/search-results-header";
import { useSearchController } from "@/components/search/client/use-search-controller";
import { SearchAlertsPanel } from "@/components/search/search-alerts-panel";
import {
  isWikipediaHit,
  SearchDedicatedTabPanels,
  SearchMediaTabPanels,
} from "@/components/search/search-client-parts";
import { SearchStatusAndSortBar } from "@/components/search/search-client-status";
import { SearchDrawerConversation } from "@/components/search/search-drawer-conversation";
import { SearchHistoryPopover } from "@/components/search/search-history-popover";
import { SearchHomeLanding } from "@/components/search/search-home-landing";
import { SearchSummaryCard } from "@/components/search/search-summary-card";
import { SearchWebResults } from "@/components/search/search-web-results";
import { useRecentSearches } from "@/hooks/use-recent-searches";
import {
  orderResults,
  type ResultPeriod,
  type ResultSort,
} from "@/lib/search/result-order";

export function SearchClient() {
  const router = useRouter();

  const [sort, setSort] = useState<ResultSort>("relevance");
  const [period, setPeriod] = useState<ResultPeriod>("all");
  const [hasCopiedSummary, setHasCopiedSummary] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [portalReady, setPortalReady] = useState(false);
  useEffect(() => setPortalReady(true), []);

  const inputRef = useRef<HTMLInputElement>(null);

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

  const controller = useSearchController({ refreshRecent });
  const {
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
  } = controller;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void runSearch();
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

  const handleSendToChat = () => {
    if (!submittedQuery || !activeSummary.summary) return;
    const prefilled = `Bonjour mAI, voici ce que j'ai trouvé sur Search pour ma recherche "${submittedQuery}" :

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
            <SearchResultsHeader
              activeTab={activeTab}
              arxivCount={arxivResults.length}
              enabledSources={enabledSources}
              githubCount={githubResults.length}
              historyProps={historyProps}
              imagesCount={images.length}
              inputRef={inputRef}
              isLoading={isLoading}
              newsCount={news.length}
              onKeyDown={handleKeyDown}
              onQueryChange={setQuery}
              onResetSearch={resetSearch}
              onRunSearch={() => void runSearch()}
              onSelectDedicatedTab={handleTabChange}
              onSelectTab={setActiveTab}
              onShareSearch={handleShareSearch}
              query={query}
              resultsCount={results.length}
              videosCount={videos.length}
              wikipediaCount={wikipediaCount}
            />

            <main className="max-w-7xl mx-auto w-full p-4 sm:p-6 flex flex-col gap-6">
              <SearchStatusAndSortBar
                activeTab={activeTab}
                domainFilter={domainFilter}
                isLoading={isLoading}
                onChangePeriod={setPeriod}
                onChangeSort={setSort}
                onClearDomainFilter={() => setDomainFilter(null)}
                onRetry={() => void runSearch()}
                period={period}
                searchError={searchError}
                sort={sort}
                submittedQuery={submittedQuery}
              />

              {(activeTab === "web" ||
                activeTab === "wikipedia" ||
                activeTab === "github" ||
                activeTab === "arxiv") &&
              !isLoading
                ? (() => {
                    const showSummarySidebar =
                      activeTab === "web" ||
                      activeTab === "wikipedia" ||
                      Boolean(activeSummary.summary) ||
                      activeSummary.isLoading ||
                      activeSummary.sources.length > 0;
                    return (
                      <div
                        className={
                          showSummarySidebar
                            ? "grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]"
                            : "flex flex-col gap-6"
                        }
                      >
                        <div className="min-w-0 flex flex-col gap-6">
                          {activeTab === "web" || activeTab === "wikipedia" ? (
                            <SearchWebResults
                              activeTab={activeTab}
                              copiedUrl={copiedUrl}
                              domainFilter={domainFilter}
                              durationMs={durationMs}
                              filteredResults={filteredResults}
                              onCopyLink={handleCopyLink}
                              onRequestTargetSummary={
                                target.handleRequestTargetSummary
                              }
                              requestedCount={requestedCount}
                              setDomainFilter={setDomainFilter}
                              submittedQuery={submittedQuery}
                              truncated={truncated}
                              wikiFirst={wikiFirst}
                            />
                          ) : null}

                          <SearchDedicatedTabPanels
                            activeTab={activeTab}
                            arxivFilters={arxivFilters}
                            arxivResults={arxivResults}
                            copiedUrl={copiedUrl}
                            dedicatedErrors={dedicatedErrors}
                            dedicatedLoading={dedicatedLoading}
                            dedicatedMeta={dedicatedMeta}
                            githubFilters={githubFilters}
                            githubResults={githubResults}
                            handleCopyLink={handleCopyLink}
                            handleDedicatedFilterChange={
                              handleDedicatedFilterChange
                            }
                            handleRequestTargetSummary={
                              target.handleRequestTargetSummary
                            }
                            handleSummarizeDedicated={handleSummarizeDedicated}
                            submittedQuery={submittedQuery}
                          />
                        </div>

                        {showSummarySidebar ? (
                          <aside
                            aria-label="Synthèse mAI"
                            className="order-first min-w-0 lg:order-last lg:sticky lg:top-28 lg:max-h-[calc(100dvh-8.5rem)] lg:overflow-y-auto"
                          >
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
                          </aside>
                        ) : null}
                      </div>
                    );
                  })()
                : null}

              <SearchMediaTabPanels
                activeTab={activeTab}
                copiedUrl={copiedUrl}
                handleCopyLink={handleCopyLink}
                handleRequestTargetSummary={target.handleRequestTargetSummary}
                isLoading={isLoading}
                orderedImages={orderedImages}
                orderedNews={orderedNews}
                orderedVideos={orderedVideos}
                submittedQuery={submittedQuery}
              />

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
                followupInput={target.followupInput}
                hasCopiedDrawer={target.hasCopiedDrawer}
                onClose={target.handleCloseTargetConversation}
                onCopyDrawerContent={target.handleCopyDrawerContent}
                onFollowupInputChange={target.setFollowupInput}
                onSendDrawerToChat={target.handleSendDrawerToChat}
                onSendFollowupMessage={target.handleSendFollowupMessage}
                targetConversation={target.targetConversation}
              />,
              document.body
            )
          : null}
      </div>
    </div>
  );
}
