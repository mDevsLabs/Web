"use client";

import {
  CheckIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  LayoutGridIcon,
  ListIcon,
  NewspaperIcon,
  SparklesIcon,
} from "@mdevs/icons";
import { motion } from "framer-motion";
import { useMemo, useState } from "react";
import { SearchSafeImage } from "@/components/search/search-safe-image";
import { formatRelativeAge } from "@/lib/search/text";
import { sanitizeExternalHttpUrl } from "@/lib/search/url-safety";
import type { SearchNewsHit } from "@/lib/search/you-client";
import { cn } from "@/lib/utils";

export interface SearchNewsViewProps {
  copiedUrl: string | null;
  onCopyLink: (url: string) => void;
  onRequestTargetSummary: (target: {
    snippet?: string;
    source?: string;
    title: string;
    type: "news";
    url: string;
  }) => void;
  orderedNews: SearchNewsHit[];
  submittedQuery: string;
}

function resolveNewsDomain(item: SearchNewsHit): string {
  if (item.source?.trim()) return item.source.trim();
  try {
    const host = new URL(item.url).hostname.replace(/^www\./, "");
    return host.includes("news.google.") ? "Google News" : host;
  } catch {
    return item.url;
  }
}

export function SearchNewsView({
  orderedNews,
  submittedQuery,
  copiedUrl,
  onCopyLink,
  onRequestTargetSummary,
}: SearchNewsViewProps) {
  const [layout, setLayout] = useState<"editorial" | "grid">("editorial");
  const [selectedSource, setSelectedSource] = useState<string>("all");

  const topSources = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of orderedNews) {
      const domain = resolveNewsDomain(item);
      counts.set(domain, (counts.get(domain) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, count]) => ({ count, name }));
  }, [orderedNews]);

  const visibleNews = useMemo(() => {
    if (selectedSource === "all") return orderedNews;
    return orderedNews.filter(
      (item) => resolveNewsDomain(item) === selectedSource
    );
  }, [orderedNews, selectedSource]);

  return (
    <div className="flex flex-col gap-4">
      {/* Barre de synthèse, filtres par éditeur et bascule de vue */}
      <div className="surface-card flex flex-col gap-3 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
              <NewspaperIcon className="size-4" />
            </span>
            <div>
              <p className="text-xs font-semibold text-foreground">
                Veille &amp; Actualités
              </p>
              <p className="text-[11px] text-muted-foreground">
                {visibleNews.length} article{visibleNews.length > 1 ? "s" : ""}{" "}
                {selectedSource === "all" ? "trouvés" : `· ${selectedSource}`}
              </p>
            </div>
          </div>

          <div className="flex items-center rounded-lg border border-border/70 bg-background/70 p-0.5">
            <button
              aria-label="Vue éditoriale"
              aria-pressed={layout === "editorial"}
              className={cn(
                "flex size-7 cursor-pointer items-center justify-center rounded-md transition-colors",
                layout === "editorial"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => setLayout("editorial")}
              title="Vue éditoriale"
              type="button"
            >
              <ListIcon className="size-3.5" />
            </button>
            <button
              aria-label="Vue grille"
              aria-pressed={layout === "grid"}
              className={cn(
                "flex size-7 cursor-pointer items-center justify-center rounded-md transition-colors",
                layout === "grid"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => setLayout("grid")}
              title="Vue grille"
              type="button"
            >
              <LayoutGridIcon className="size-3.5" />
            </button>
          </div>
        </div>

        {topSources.length > 1 ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-2.5">
            <button
              className="chip text-[11px]"
              data-active={selectedSource === "all" ? "true" : undefined}
              onClick={() => setSelectedSource("all")}
              type="button"
            >
              Toutes les sources ({orderedNews.length})
            </button>
            {topSources.map((src) => (
              <button
                className="chip text-[11px]"
                data-active={selectedSource === src.name ? "true" : undefined}
                key={src.name}
                onClick={() => setSelectedSource(src.name)}
                type="button"
              >
                {src.name} ({src.count})
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {visibleNews.length === 0 ? (
        <div className="surface-card p-8 text-center text-sm text-muted-foreground">
          Aucune actualité trouvée pour « {submittedQuery} ».
        </div>
      ) : (
        <div
          className={cn(
            layout === "grid"
              ? "grid grid-cols-1 gap-3.5 sm:grid-cols-2"
              : "flex flex-col gap-3"
          )}
        >
          {visibleNews.map((item, index) => {
            const domain = resolveNewsDomain(item);
            const age = formatRelativeAge(item.page_age);
            const safeUrl = sanitizeExternalHttpUrl(item.url) ?? undefined;
            const isLead = layout === "editorial" && index === 0;

            return (
              <motion.article
                animate={{ opacity: 1, y: 0 }}
                className={cn(
                  "surface-card group flex flex-col justify-between gap-3 transition-all hover:border-foreground/30 hover:shadow-md",
                  isLead && "border-foreground/20 bg-card sm:p-6"
                )}
                data-interactive="true"
                initial={{ opacity: 0, y: 10 }}
                key={`${item.url}-${index}`}
                transition={{
                  delay: Math.min(index * 0.025, 0.2),
                  duration: 0.22,
                }}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <SearchSafeImage
                        alt=""
                        className="size-4 shrink-0 rounded-sm object-contain"
                        fallback={
                          <NewspaperIcon className="size-4 shrink-0 text-foreground/80" />
                        }
                        src={item.favicon_url}
                      />
                      <span className="truncate text-[11.5px] font-semibold text-foreground/90">
                        {domain}
                      </span>
                      {age ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
                          <ClockIcon className="size-3 opacity-70" />
                          {age}
                        </span>
                      ) : null}
                    </div>

                    <span
                      className="chip shrink-0 border-info/30 bg-info/10 px-2 py-0.5 text-[10px] font-medium text-info"
                      data-static="true"
                    >
                      {isLead ? "À la une" : "Actualité"}
                    </span>
                  </div>

                  <a
                    className={cn(
                      "flex items-start gap-1.5 font-semibold leading-snug text-foreground transition-colors group-hover:underline",
                      isLead ? "text-base sm:text-lg" : "text-[15px]"
                    )}
                    href={safeUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    <span className="line-clamp-2 flex-1">{item.title}</span>
                    <ExternalLinkIcon className="mt-1 size-3.5 shrink-0 text-muted-foreground opacity-60 transition-opacity group-hover:opacity-100" />
                  </a>

                  {item.snippet ? (
                    <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
                      {item.snippet}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                  <button
                    aria-label="Résumer cet article avec mAI"
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border/70 bg-muted/50 px-2.5 py-1 text-[11.5px] font-medium text-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
                    onClick={() =>
                      onRequestTargetSummary({
                        snippet: item.snippet,
                        source: domain,
                        title: item.title,
                        type: "news",
                        url: item.url,
                      })
                    }
                    title="Demander à mAI de résumer cet article et discuter"
                    type="button"
                  >
                    <SparklesIcon className="size-3" />
                    <span>Résumer avec mAI</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      aria-label="Copier le lien"
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      onClick={() => onCopyLink(item.url)}
                      title="Copier le lien de l'article"
                      type="button"
                    >
                      {copiedUrl === item.url ? (
                        <>
                          <CheckIcon className="size-3.5 text-success" />
                          <span className="text-success">Copié</span>
                        </>
                      ) : (
                        <>
                          <CopyIcon className="size-3.5" />
                          <span className="hidden sm:inline">Copier</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}
