"use client";

import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  GlobeIcon,
  Loader2Icon,
  SparklesIcon,
} from "@mdevs/icons";
import { motion } from "framer-motion";
import { SearchSafeImage } from "@/components/search/search-safe-image";
import {
  DEDICATED_SEARCH_TABS,
  type DedicatedSearchSourceKey,
  type SearchDedicatedHit,
} from "@/lib/search/dedicated-sources";
import { sanitizeExternalHttpUrl } from "@/lib/search/url-safety";

export type DedicatedSummaryTarget = {
  snippet?: string;
  source?: string;
  title: string;
  type: DedicatedSearchSourceKey;
  url: string;
};

export type SearchDedicatedResultsProps = {
  copiedUrl: string | null;
  error: string | null;
  hits: SearchDedicatedHit[];
  loading: boolean;
  onCopyLink: (url: string) => void;
  onRequestTargetSummary: (target: DedicatedSummaryTarget) => void;
  onSummarize: () => void;
  requestedCount: number | null;
  source: DedicatedSearchSourceKey;
  submittedQuery: string;
  truncated: boolean;
};

function kindLabel(hit: SearchDedicatedHit): string {
  if (hit.kind === "issue") {
    return "Issue";
  }
  if (hit.kind === "pullRequest") {
    return "Pull request";
  }
  if (hit.kind === "repository") {
    return "Dépôt";
  }
  return "Prépublication";
}

export function SearchDedicatedResults({
  copiedUrl,
  error,
  hits,
  loading,
  onCopyLink,
  onRequestTargetSummary,
  onSummarize,
  requestedCount,
  source,
  submittedQuery,
  truncated,
}: SearchDedicatedResultsProps) {
  const tab = DEDICATED_SEARCH_TABS[source];

  if (loading) {
    return (
      <div className="surface-card flex items-center justify-center gap-3 p-10 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" />
        Recherche dans {tab.label}…
      </div>
    );
  }

  if (error) {
    return (
      <div className="surface-card flex flex-col items-start gap-2 p-6 text-sm">
        <p className="font-medium text-warning">{error}</p>
        <p className="text-xs text-muted-foreground">
          Les autres sources de la recherche restent disponibles.
        </p>
      </div>
    );
  }

  if (hits.length === 0) {
    return (
      <div className="surface-card p-8 text-center text-sm text-muted-foreground">
        Aucun résultat {tab.label} pour « {submittedQuery} ».
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
        <span>
          {hits.length} résultat{hits.length > 1 ? "s" : ""} {tab.label}
          {truncated && requestedCount ? (
            <span className="text-warning">
              {" "}
              · sur {requestedCount} demandés
            </span>
          ) : null}
        </span>
        <button
          className="chip inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-foreground cursor-pointer"
          onClick={onSummarize}
          type="button"
        >
          <SparklesIcon className="size-3.5" />
          Synthétiser cette catégorie
        </button>
      </div>

      {hits.map((hit, index) => {
        let hostname = "";
        try {
          hostname = new URL(hit.url).hostname;
        } catch {
          hostname = hit.url;
        }
        return (
          <motion.article
            animate={{ opacity: 1, y: 0 }}
            className="surface-card flex flex-col gap-2.5 p-4 transition-all hover:border-foreground/30 hover:shadow-sm group"
            initial={{ opacity: 0, y: 12 }}
            key={`${hit.id}-${index}`}
            transition={{ delay: index * 0.03, duration: 0.25 }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex min-w-0 items-center gap-2">
                <SearchSafeImage
                  alt=""
                  className="size-4 shrink-0 rounded-sm object-contain"
                  fallback={<GlobeIcon className="size-4 shrink-0" />}
                  src={hit.favicon_url}
                />
                <span className="truncate font-mono text-[11px]">
                  {hostname}
                </span>
                <span
                  className="chip shrink-0 bg-info/10 px-2 py-0.5 text-[10px] font-medium text-info"
                  data-static="true"
                >
                  {tab.provider}
                </span>
                <span
                  className="chip shrink-0 bg-muted/60 px-2 py-0.5 text-[10px] text-muted-foreground"
                  data-static="true"
                >
                  {kindLabel(hit)}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  aria-label={`Résumer ce résultat ${tab.label}`}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary ring-1 ring-primary/20 transition-all hover:bg-primary/20"
                  onClick={() =>
                    onRequestTargetSummary({
                      snippet: hit.snippet,
                      source: hit.origin === "github" ? hostname : "arXiv",
                      title: hit.title,
                      type: hit.origin,
                      url: hit.url,
                    })
                  }
                  title="Demander à mAI de résumer et discuter"
                  type="button"
                >
                  <SparklesIcon className="size-3" />
                  <span>Résumer</span>
                </button>
                <button
                  aria-label="Copier le lien"
                  className="cursor-pointer rounded p-1 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                  onClick={() => onCopyLink(hit.url)}
                  title="Copier l'adresse"
                  type="button"
                >
                  {copiedUrl === hit.url ? (
                    <CheckIcon className="size-3.5 text-success" />
                  ) : (
                    <CopyIcon className="size-3.5" />
                  )}
                </button>
              </div>
            </div>

            <a
              className="flex items-center gap-1.5 text-base font-semibold text-foreground transition-colors group-hover:text-primary group-hover:underline"
              href={sanitizeExternalHttpUrl(hit.url) ?? undefined}
              rel="noopener noreferrer"
              target="_blank"
            >
              <span>{hit.title}</span>
              <ExternalLinkIcon className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
            </a>

            {hit.snippet ? (
              <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {hit.snippet}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              {hit.meta ? <span>{hit.meta}</span> : null}
              {hit.pdfUrl ? (
                <a
                  className="text-info hover:underline"
                  href={sanitizeExternalHttpUrl(hit.pdfUrl) ?? undefined}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  PDF
                </a>
              ) : null}
            </div>
          </motion.article>
        );
      })}
    </div>
  );
}
