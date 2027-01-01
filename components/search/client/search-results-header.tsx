"use client";

import { Loader2Icon, SearchIcon, Share2Icon, XIcon } from "@mdevs/icons";
import type { ComponentProps, KeyboardEvent, RefObject } from "react";
import {
  SearchCategoryTabs,
  type SearchTab,
} from "@/components/search/search-client-parts";
import { SearchHistoryPopover } from "@/components/search/search-history-popover";
import { isSearchableQuery } from "@/lib/search/query";
import type { MaiSearchSourceKey } from "@/lib/search/sources";

type HistoryProps = Omit<
  ComponentProps<typeof SearchHistoryPopover>,
  "className"
>;

/**
 * En-tête collant des résultats de recherche mAI : historique, barre de requête,
 * bouton de partage et onglets de catégories.
 */
export function SearchResultsHeader({
  activeTab,
  arxivCount,
  enabledSources,
  githubCount,
  historyProps,
  imagesCount,
  inputRef,
  isLoading,
  newsCount,
  onKeyDown,
  onQueryChange,
  onResetSearch,
  onRunSearch,
  onSelectDedicatedTab,
  onSelectTab,
  onShareSearch,
  query,
  resultsCount,
  videosCount,
  wikipediaCount,
}: {
  activeTab: SearchTab;
  arxivCount: number;
  enabledSources: MaiSearchSourceKey[] | null;
  githubCount: number;
  historyProps: HistoryProps;
  imagesCount: number;
  inputRef: RefObject<HTMLInputElement | null>;
  isLoading: boolean;
  newsCount: number;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  onQueryChange: (value: string) => void;
  onResetSearch: () => void;
  onRunSearch: () => void;
  onSelectDedicatedTab: (tab: SearchTab) => void;
  onSelectTab: (tab: SearchTab) => void;
  onShareSearch: () => void;
  query: string;
  resultsCount: number;
  videosCount: number;
  wikipediaCount: number;
}) {
  return (
    <header className="sticky top-0 z-30 bg-background/80 backdrop-blur-md border-b border-border/40 px-4 py-3 sm:px-6">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center gap-3 w-full">
        <SearchHistoryPopover
          {...historyProps}
          className="self-start md:self-auto"
        />
        <div
          className="flex items-center gap-2 mr-2 cursor-pointer select-none shrink-0"
          onClick={onResetSearch}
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
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Rechercher..."
            ref={inputRef}
            type="text"
            value={query}
          />
          {query ? (
            <button
              aria-label="Effacer"
              className="p-1.5 text-muted-foreground hover:text-foreground mr-1 rounded-md transition-colors cursor-pointer"
              onClick={() => onQueryChange("")}
              type="button"
            >
              <XIcon className="size-3.5" />
            </button>
          ) : null}
          <button
            className="mr-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3.5 py-1.5 text-xs font-semibold hover:opacity-90 active:scale-95 cursor-pointer disabled:opacity-40"
            disabled={!isSearchableQuery(query) || isLoading}
            onClick={onRunSearch}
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
          onClick={onShareSearch}
          title="Partager cette recherche"
          type="button"
        >
          <Share2Icon className="size-3.5" />
          <span>Partager</span>
        </button>
      </div>

      <SearchCategoryTabs
        activeTab={activeTab}
        arxivCount={arxivCount}
        enabledSources={enabledSources}
        githubCount={githubCount}
        imagesCount={imagesCount}
        newsCount={newsCount}
        onSelectDedicatedTab={onSelectDedicatedTab}
        onSelectTab={onSelectTab}
        resultsCount={resultsCount}
        videosCount={videosCount}
        wikipediaCount={wikipediaCount}
      />
    </header>
  );
}
