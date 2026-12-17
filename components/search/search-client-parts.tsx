"use client";

import {
  AtomIcon,
  BookIcon,
  GithubIcon,
  GlobeIcon,
  ImageIcon,
  NewspaperIcon,
  VideoIcon,
} from "@mdevs/icons";
import { SearchDedicatedFilters } from "@/components/search/search-dedicated-filters";
import { SearchDedicatedResults } from "@/components/search/search-dedicated-results";
import { SearchImagesView } from "@/components/search/search-images-view";
import { SearchNewsView } from "@/components/search/search-news-view";
import { SearchVideosView } from "@/components/search/search-videos-view";
import {
  type ArxivSearchFilters,
  DEDICATED_SEARCH_TABS,
  type DedicatedSearchSourceKey,
  type GithubSearchFilters,
  type SearchDedicatedHit,
} from "@/lib/search/dedicated-sources";
import type { MaiSearchSourceKey } from "@/lib/search/sources";
import type { SummarySource } from "@/lib/search/summary-stream";
import { isWikipediaArticleUrl } from "@/lib/search/wikipedia";
import type {
  SearchImageHit,
  SearchNewsHit,
  SearchVideoHit,
} from "@/lib/search/you-client";

export type SearchTab =
  "web" | "news" | "images" | "videos" | "wikipedia" | "github" | "arxiv";

export type SummaryScope = "all" | DedicatedSearchSourceKey;

/** Une synthèse appartient à UNE portée : « Tout » ou une catégorie. */
export type SummaryBlock = {
  isLoading: boolean;
  length: "normal" | "short" | "long";
  model: string | null;
  reasoning: string;
  sources: SummarySource[];
  substituted: boolean;
  summary: string;
};

export const EMPTY_SUMMARY_BLOCK: SummaryBlock = {
  isLoading: false,
  length: "normal",
  model: null,
  reasoning: "",
  sources: [],
  substituted: false,
  summary: "",
};

export function emptySummaries(): Record<SummaryScope, SummaryBlock> {
  return {
    all: { ...EMPTY_SUMMARY_BLOCK },
    arxiv: { ...EMPTY_SUMMARY_BLOCK },
    github: { ...EMPTY_SUMMARY_BLOCK },
  };
}

export function isWikipediaHit(hit: { origin?: string; url: string }): boolean {
  return hit.origin === "wikipedia" || isWikipediaArticleUrl(hit.url);
}

export function SearchCategoryTabs({
  activeTab,
  arxivCount,
  enabledSources,
  githubCount,
  imagesCount,
  newsCount,
  onSelectTab,
  onSelectDedicatedTab,
  resultsCount,
  videosCount,
  wikipediaCount,
}: {
  activeTab: SearchTab;
  arxivCount: number;
  enabledSources?: MaiSearchSourceKey[] | null;
  githubCount: number;
  imagesCount: number;
  newsCount: number;
  onSelectDedicatedTab: (tab: DedicatedSearchSourceKey) => void;
  onSelectTab: (tab: SearchTab) => void;
  resultsCount: number;
  videosCount: number;
  wikipediaCount: number;
}) {
  const setActiveTab = onSelectTab;
  const handleTabChange = onSelectDedicatedTab;
  const results = { length: resultsCount };
  const news = { length: newsCount };
  const images = { length: imagesCount };
  const videos = { length: videosCount };
  const githubResults = { length: githubCount };
  const arxivResults = { length: arxivCount };
  return (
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
            {DEDICATED_SEARCH_TABS.github.label} ({githubResults.length})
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
            {DEDICATED_SEARCH_TABS.arxiv.label} ({arxivResults.length})
          </span>
        </button>
      ) : null}
    </div>
  );
}

export function SearchDedicatedTabPanels(props: {
  activeTab: SearchTab;
  arxivFilters: ArxivSearchFilters;
  arxivResults: SearchDedicatedHit[];
  copiedUrl: string | null;
  dedicatedErrors: Partial<Record<DedicatedSearchSourceKey, string | null>>;
  dedicatedLoading: DedicatedSearchSourceKey | null;
  dedicatedMeta: Partial<
    Record<
      DedicatedSearchSourceKey,
      { requestedCount?: number | null; truncated?: boolean }
    >
  >;
  githubFilters: GithubSearchFilters;
  githubResults: SearchDedicatedHit[];
  handleCopyLink: (url: string) => void;
  handleDedicatedFilterChange: any;
  handleRequestTargetSummary: any;
  handleSummarizeDedicated: any;
  submittedQuery: string;
}) {
  const {
    activeTab,
    arxivFilters,
    arxivResults,
    copiedUrl,
    dedicatedErrors,
    dedicatedLoading,
    dedicatedMeta,
    githubFilters,
    githubResults,
    handleCopyLink,
    handleDedicatedFilterChange,
    handleRequestTargetSummary,
    handleSummarizeDedicated,
    submittedQuery,
  } = props;
  return (
    <>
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
            requestedCount={dedicatedMeta.github?.requestedCount ?? null}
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
            requestedCount={dedicatedMeta.arxiv?.requestedCount ?? null}
            source="arxiv"
            submittedQuery={submittedQuery}
            truncated={dedicatedMeta.arxiv?.truncated ?? false}
          />
        </>
      ) : null}
    </>
  );
}

export function SearchMediaTabPanels({
  activeTab,
  copiedUrl,
  handleCopyLink,
  handleRequestTargetSummary,
  isLoading,
  orderedImages,
  orderedNews,
  orderedVideos,
  submittedQuery,
}: {
  activeTab: SearchTab;
  copiedUrl: string | null;
  handleCopyLink: (url: string) => void;
  handleRequestTargetSummary: any;
  isLoading: boolean;
  orderedImages: SearchImageHit[];
  orderedNews: SearchNewsHit[];
  orderedVideos: SearchVideoHit[];
  submittedQuery: string;
}) {
  if (isLoading) return null;
  return (
    <>
      {activeTab === "news" ? (
        <SearchNewsView
          copiedUrl={copiedUrl}
          onCopyLink={handleCopyLink}
          onRequestTargetSummary={handleRequestTargetSummary}
          orderedNews={orderedNews}
          submittedQuery={submittedQuery}
        />
      ) : null}
      {activeTab === "images" ? (
        <SearchImagesView
          onCopyLink={handleCopyLink}
          onRequestTargetSummary={handleRequestTargetSummary}
          orderedImages={orderedImages}
          submittedQuery={submittedQuery}
        />
      ) : null}
      {activeTab === "videos" ? (
        <SearchVideosView
          onCopyLink={handleCopyLink}
          onRequestTargetSummary={handleRequestTargetSummary}
          orderedVideos={orderedVideos}
          submittedQuery={submittedQuery}
        />
      ) : null}
    </>
  );
}
