"use client";

import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  GlobeIcon,
  MessageCircleIcon,
  RotateCcwIcon,
  SparklesIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "@mdevs/icons";
import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Streamdown } from "streamdown";
import { SearchSafeImage } from "@/components/search/search-safe-image";
import { formatModelName } from "@/lib/ai/models";
import { buildFaviconUrl } from "@/lib/search/favicon";
import {
  collectCitedSourceIndices,
  formatSummarySourceCitations,
  SUMMARY_ORIGIN_LABELS,
  type SummarySource,
} from "@/lib/search/summary-stream";
import { cn } from "@/lib/utils";

export function modelLabelFromResponse(response: Response): string | null {
  const named = response.headers.get("X-Model-Name")?.trim();
  if (named) {
    return named;
  }
  const id = response.headers.get("X-Model-Id")?.trim();
  return id ? formatModelName(id).name : null;
}

export function AnswerReasoning({
  streaming,
  text,
}: {
  streaming: boolean;
  text: string;
}) {
  const [open, setOpen] = useState(streaming);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setOpen(streaming);
  }, [streaming]);
  if (!text) {
    return null;
  }
  return (
    <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-2">
      <div className="flex items-center gap-2">
        <button
          className="cursor-pointer text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
          onClick={() => setOpen((value) => !value)}
          type="button"
        >
          Réflexion
        </button>
      </div>
      {open ? (
        <div className="mt-2 max-h-56 overflow-y-auto text-xs leading-relaxed text-muted-foreground">
          <div className="mb-1.5 flex justify-end">
            <button
              aria-label="Copier la réflexion"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground cursor-pointer"
              onClick={() => {
                navigator.clipboard
                  .writeText(text)
                  .then(() => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 2000);
                  })
                  .catch(() =>
                    toast.error("Impossible de copier la réflexion.")
                  );
              }}
              type="button"
            >
              <CopyIcon className="size-3.5" />
              {copied ? "Copié" : "Copier"}
            </button>
          </div>
          <Streamdown>{text}</Streamdown>
        </div>
      ) : null}
    </div>
  );
}

function SourceRow({
  index,
  source,
}: {
  index: number;
  source: SummarySource;
}) {
  const favicon = buildFaviconUrl(source.url);
  const origin = source.origin ?? "web";
  return (
    <li className="flex gap-2 text-[11px] leading-snug">
      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-[9px] font-semibold text-muted-foreground tabular-nums">
        {index}
      </span>
      <a
        className="min-w-0 text-foreground/85 hover:text-primary hover:underline"
        href={source.url}
        rel="noopener noreferrer"
        target="_blank"
        title={source.url}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <SearchSafeImage
            alt=""
            className="size-3.5 shrink-0 rounded-sm object-contain"
            fallback={<GlobeIcon className="size-3.5 shrink-0" />}
            src={favicon}
          />
          <span className="line-clamp-1 font-medium">{source.title}</span>
          <span
            className={cn(
              "chip shrink-0 px-1.5 py-0 text-[9px]",
              origin === "web"
                ? "bg-muted/60 text-muted-foreground"
                : "bg-info/10 text-info"
            )}
            data-static="true"
          >
            {SUMMARY_ORIGIN_LABELS[origin]}
          </span>
        </span>
        <span className="text-[10px] text-muted-foreground">
          {source.domain}
          {source.meta ? <span> · {source.meta}</span> : null}
        </span>
      </a>
    </li>
  );
}

/**
 * Liste des sources d'une synthèse.
 *
 * Les sources CITÉES (`[Source n]`) et celles seulement CONSULTÉES ne sont pas
 * la même chose : les mélanger laissait croire que tout ce qui était listé
 * avait servi de preuve. Les numéros restent ceux du prompt, y compris quand la
 * liste est scindée.
 */
export function SummarySources({
  citedIndices,
  sources,
}: {
  citedIndices?: ReadonlySet<number>;
  sources: SummarySource[];
}) {
  if (sources.length === 0) {
    return null;
  }
  const indexed = sources.map((source, index) => ({
    index: index + 1,
    source,
  }));
  const cited = citedIndices
    ? indexed.filter((item) => citedIndices.has(item.index))
    : [];
  const others = citedIndices
    ? indexed.filter((item) => !citedIndices.has(item.index))
    : indexed;

  return (
    <div className="mt-4 border-t border-border/40 pt-3">
      {cited.length > 0 ? (
        <div className="mb-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Sources citées ({cited.length})
          </p>
          <ol className="space-y-1.5">
            {cited.map(({ index, source }) => (
              <SourceRow
                index={index}
                key={`${source.url}-${index}`}
                source={source}
              />
            ))}
          </ol>
        </div>
      ) : null}
      {others.length > 0 ? (
        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {cited.length > 0
              ? "Autres sources consultées"
              : "Sources consultées"}{" "}
            ({others.length})
          </p>
          <ol className="space-y-1.5">
            {others.map(({ index, source }) => (
              <SourceRow
                index={index}
                key={`${source.url}-${index}`}
                source={source}
              />
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
}

export interface SearchSummaryCardProps {
  hasCopiedSummary: boolean;
  isSummaryLoading: boolean;
  onCopySummary: () => void;
  onRefineSummary: (length: "short" | "normal" | "long") => void;
  onSendToChat: () => void;
  onVote: (choice: "good" | "bad") => Promise<void> | void;
  summary: string;
  summaryLength: "short" | "normal" | "long";
  summaryModel: string | null;
  summaryReasoning: string;
  summarySources: SummarySource[];
  summarySubstituted: boolean;
  vote: "good" | "bad" | null;
}

export function SearchSummaryCard({
  summaryModel,
  summarySubstituted,
  isSummaryLoading,
  summaryLength,
  onRefineSummary,
  summaryReasoning,
  summary,
  summarySources,
  vote,
  onVote,
  hasCopiedSummary,
  onCopySummary,
  onSendToChat,
}: SearchSummaryCardProps) {
  const citedIndices = useMemo(
    () => collectCitedSourceIndices(summary),
    [summary]
  );
  return (
    <motion.section
      animate={{ opacity: 1, y: 0 }}
      className="surface-card relative overflow-hidden border border-primary/25 bg-gradient-to-b from-primary/[0.04] to-card/60 p-4 sm:p-5 shadow-sm flex flex-col gap-4"
      initial={{ opacity: 0, y: 10 }}
      transition={{ duration: 0.3 }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-3">
        <div className="flex items-center gap-2">
          <div className="size-6 rounded-lg bg-primary/10 text-primary flex items-center justify-center ring-1 ring-primary/20">
            <SparklesIcon className="size-3.5 animate-pulse" />
          </div>
          <span className="text-sm font-semibold text-foreground">
            Synthèse mAI
          </span>
          {summaryModel ? (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
              {summaryModel}
            </span>
          ) : null}
          {summarySubstituted ? (
            <span className="text-[10px] text-muted-foreground">
              Modèle de repli
            </span>
          ) : null}
          {isSummaryLoading ? (
            <span className="text-[11px] text-muted-foreground animate-pulse">
              Génération en cours…
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1 text-xs">
          <button
            className={cn(
              "px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer",
              summaryLength === "short"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted/50"
            )}
            onClick={() => onRefineSummary("short")}
            title="Résumé très concis"
            type="button"
          >
            Plus court
          </button>
          <button
            className={cn(
              "px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer",
              summaryLength === "long"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted/50"
            )}
            onClick={() => onRefineSummary("long")}
            title="Synthèse détaillée"
            type="button"
          >
            Plus long
          </button>
          <button
            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
            onClick={() => onRefineSummary("normal")}
            title="Réessayer"
            type="button"
          >
            <RotateCcwIcon className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Contenu du résumé markdown */}
      <div className="text-sm leading-relaxed text-foreground/90 flex flex-col gap-3">
        <AnswerReasoning streaming={isSummaryLoading} text={summaryReasoning} />
        {summary ? (
          <div className="prose dark:prose-invert max-w-none text-sm [&_a]:text-primary [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:opacity-80">
            {summaryReasoning ? (
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Réponse
              </p>
            ) : null}
            <Streamdown>
              {formatSummarySourceCitations(summary, summarySources)}
            </Streamdown>
            <SummarySources
              citedIndices={citedIndices}
              sources={summarySources}
            />
          </div>
        ) : isSummaryLoading ? (
          <div className="space-y-2 py-2">
            <div className="h-4 w-3/4 animate-pulse rounded bg-muted/50" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-muted/50" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-muted/50" />
          </div>
        ) : (
          <p className="text-xs text-muted-foreground italic">
            En attente des données de recherche…
          </p>
        )}
      </div>

      {/* Actions sous le résumé */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border/30 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">
            Ce résumé vous a-t-il aidé ?
          </span>
          <button
            aria-label="Bien"
            className={cn(
              "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-all cursor-pointer",
              vote === "good"
                ? "bg-success/15 border-success/30 text-success"
                : "border-border/60 hover:bg-muted/50 text-muted-foreground hover:text-foreground"
            )}
            onClick={() => void onVote("good")}
            type="button"
          >
            <ThumbsUpIcon className="size-3" />
            <span>Bien</span>
          </button>
          <button
            aria-label="Pas bien"
            className={cn(
              "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-all cursor-pointer",
              vote === "bad"
                ? "bg-destructive/15 border-destructive/30 text-destructive"
                : "border-border/60 hover:bg-muted/50 text-muted-foreground hover:text-foreground"
            )}
            onClick={() => void onVote("bad")}
            type="button"
          >
            <ThumbsDownIcon className="size-3" />
            <span>Pas bien</span>
          </button>

          <button
            aria-label="Copier le résumé"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border/60 text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors ml-1 cursor-pointer"
            onClick={onCopySummary}
            type="button"
          >
            {hasCopiedSummary ? (
              <CheckIcon className="size-3 text-success" />
            ) : (
              <CopyIcon className="size-3" />
            )}
            <span>{hasCopiedSummary ? "Copié" : "Copier la synthèse"}</span>
          </button>
        </div>

        <button
          className="inline-flex items-center gap-2 rounded-xl bg-foreground text-background px-4 py-2 text-xs font-semibold hover:opacity-90 active:scale-95 transition-all shadow-sm cursor-pointer ml-auto"
          onClick={onSendToChat}
          type="button"
        >
          <MessageCircleIcon className="size-3.5" />
          <span>Continuer dans le Chat mAI</span>
          <ArrowRightIcon className="size-3" />
        </button>
      </div>
    </motion.section>
  );
}
