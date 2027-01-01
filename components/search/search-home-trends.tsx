"use client";

import { ArrowUpRightIcon, RotateCcwIcon, SparklesIcon } from "@mdevs/icons";
import { useEffect, useMemo, useState } from "react";
import trendingSuggestions from "@/lib/search/trending-suggestions.json";
import {
  mergeTrendsWithRecent,
  pickTrendItems,
  type RecentTrendSignal,
  selectInitialTrendItems,
  TREND_CATEGORIES,
  TREND_CATEGORY_LABELS,
  TREND_COUNT,
  type TrendCategoryFilter,
  type TrendItem,
} from "@/lib/search/trends";

export const TRENDING = trendingSuggestions.suggestions;
export const TRENDING_ITEMS = trendingSuggestions.items as TrendItem[];

function badgeClass(badge?: TrendItem["badge"]): string {
  if (badge === "À la une") {
    return "border-info/30 bg-info/10 text-info";
  }
  if (badge === "Récent") {
    return "border-warning/30 bg-warning/10 text-warning";
  }
  return "border-border/60 bg-muted/50 text-muted-foreground";
}

export function HomeTrends({
  onPick,
  recentSearches = [],
}: {
  onPick: (suggestion: string) => void;
  recentSearches?: readonly RecentTrendSignal[];
}) {
  const [category, setCategory] = useState<TrendCategoryFilter>("all");
  const [dynamicItems, setDynamicItems] =
    useState<readonly TrendItem[]>(TRENDING_ITEMS);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const catalog = useMemo(
    () =>
      category === "all"
        ? mergeTrendsWithRecent(dynamicItems, recentSearches, 1)
        : dynamicItems,
    [category, dynamicItems, recentSearches]
  );

  // État initial déterministe pour éviter tout décalage d'hydratation SSR/CSR.
  const [items, setItems] = useState<TrendItem[]>(() =>
    selectInitialTrendItems(TRENDING_ITEMS, "all", TREND_COUNT)
  );

  useEffect(() => {
    setItems(selectInitialTrendItems(catalog, category, TREND_COUNT));
  }, [catalog, category]);

  // Synchronisation initiale silencieuse avec les tendances dynamiques du serveur.
  useEffect(() => {
    let active = true;
    const loadTrends = async () => {
      try {
        const res = await fetch("/api/mai-search/trends");
        if (!res.ok) return;
        const data = (await res.json()) as { items?: TrendItem[] };
        if (active && Array.isArray(data.items) && data.items.length > 0) {
          setDynamicItems(data.items);
        }
      } catch {
        // Le catalogue éditorial local reste affiché en repli.
      }
    };
    void loadTrends();
    return () => {
      active = false;
    };
  }, []);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    let nextCatalog = catalog;
    try {
      const res = await fetch("/api/mai-search/trends?refresh=1");
      if (res.ok) {
        const data = (await res.json()) as { items?: TrendItem[] };
        if (Array.isArray(data.items) && data.items.length > 0) {
          setDynamicItems(data.items);
          nextCatalog =
            category === "all"
              ? mergeTrendsWithRecent(data.items, recentSearches, 1)
              : data.items;
        }
      }
    } catch {
      // Conserve le catalogue déjà chargé en cas d'échec réseau.
    } finally {
      setIsRefreshing(false);
    }
    setItems((current) =>
      pickTrendItems(
        nextCatalog,
        current.map((item) => item.id),
        category,
        TREND_COUNT
      )
    );
  };

  return (
    <section
      aria-label="Tendances et pistes de recherche"
      className="mt-6 w-full max-w-3xl"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 px-0.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <SparklesIcon className="size-3.5" />
          <span>Tendances</span>
        </div>

        <fieldset className="m-0 flex flex-wrap items-center gap-1.5 border-0 p-0">
          <legend className="sr-only">Catégories de tendances</legend>
          {TREND_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                aria-pressed={active}
                className="chip cursor-pointer px-2.5 py-1 text-[11px]"
                data-active={active ? "true" : undefined}
                key={cat.id}
                onClick={() => setCategory(cat.id)}
                type="button"
              >
                {cat.label}
              </button>
            );
          })}
        </fieldset>

        <button
          className="chip ml-auto inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-[11px]"
          disabled={isRefreshing}
          onClick={() => void handleRefresh()}
          title="Actualiser les tendances"
          type="button"
        >
          <RotateCcwIcon
            className={`size-3 ${isRefreshing ? "animate-spin" : ""}`}
          />
          <span>Actualiser</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {items.map((item) => (
          <button
            className="surface-card group flex flex-col items-start gap-1.5 p-3.5 text-left transition-all hover:border-border hover:bg-card/90 active:scale-[0.99] cursor-pointer"
            key={item.id}
            onClick={() => onPick(item.query)}
            type="button"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted-foreground">
                {TREND_CATEGORY_LABELS[item.category]}
              </span>
              <div className="flex items-center gap-1.5">
                {item.badge ? (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badgeClass(item.badge)}`}
                  >
                    {item.badge}
                  </span>
                ) : null}
                <ArrowUpRightIcon className="size-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
              </div>
            </div>
            <p className="text-sm font-semibold text-foreground line-clamp-1">
              {item.title}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground line-clamp-2">
              {item.description}
            </p>
          </button>
        ))}
      </div>
    </section>
  );
}
