"use client";

import { RotateCcwIcon, SearchIcon, XIcon } from "@mdevs/icons";
import { motion } from "framer-motion";
import type { ResultPeriod, ResultSort } from "@/lib/search/result-order";

export function SearchStatusAndSortBar({
  activeTab,
  domainFilter,
  isLoading,
  onChangePeriod,
  onChangeSort,
  onClearDomainFilter,
  onRetry,
  period,
  searchError,
  sort,
  submittedQuery,
}: {
  activeTab: string;
  domainFilter: string | null;
  isLoading: boolean;
  onChangePeriod: (period: ResultPeriod) => void;
  onChangeSort: (sort: ResultSort) => void;
  onClearDomainFilter: () => void;
  onRetry: () => void;
  period: ResultPeriod;
  searchError: string | null;
  sort: ResultSort;
  submittedQuery: string;
}) {
  return (
    <>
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
            onClick={onRetry}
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
                onChangeSort(event.target.value as ResultSort)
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
                onChangePeriod(event.target.value as ResultPeriod)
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
              onClick={onClearDomainFilter}
              type="button"
            >
              Domaine : {domainFilter}
              <XIcon className="size-3" />
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
