"use client";

import { ArrowRightIcon, ClockIcon, CoinsIcon } from "@mdevs/icons";

type CurrencyConverterOutput = {
  amount?: number;
  cached?: boolean;
  date?: string;
  error?: string;
  fetchedAt?: string;
  from?: string;
  rate?: number;
  result?: number;
  source?: "coingecko" | "frankfurter" | "identity" | string;
  symbol?: string;
  to?: string;
};

const SOURCE_LABELS: Record<string, string> = {
  coingecko: "CoinGecko",
  frankfurter: "Frankfurter (BCE)",
  identity: "Même devise",
};

function formatAmount(value: number): string {
  const abs = Math.abs(value);
  const maxDigits = abs > 0 && abs < 0.01 ? 8 : abs < 1 ? 6 : 4;
  return new Intl.NumberFormat("fr-FR", {
    maximumFractionDigits: maxDigits,
    minimumFractionDigits: abs >= 1 ? 2 : 0,
  }).format(value);
}

function formatRate(value: number): string {
  const abs = Math.abs(value);
  const maxDigits = abs > 0 && abs < 0.01 ? 8 : abs < 1 ? 6 : 4;
  return new Intl.NumberFormat("fr-FR", {
    maximumFractionDigits: maxDigits,
  }).format(value);
}

function formatRateDate(dateStr?: string): string {
  if (!dateStr) {
    return "";
  }
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) {
    return dateStr;
  }
  return parsed.toLocaleDateString("fr-FR");
}

function formatFetchedTime(iso?: string): string {
  if (!iso) {
    return "";
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return parsed.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CurrencyConverterCard({
  output,
  state,
}: {
  output?: CurrencyConverterOutput;
  state?: string;
}) {
  if (state !== "output-available") {
    return (
      <div className="flex w-fit items-center gap-2 rounded-xl border border-border/50 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <CoinsIcon className="size-3.5 animate-pulse" />
        Conversion en cours…
      </div>
    );
  }

  if (output?.error) {
    return (
      <div className="w-[min(100%,460px)] rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        {output.error}
      </div>
    );
  }

  const from = output?.from ?? "";
  const to = output?.to ?? "";
  const amount = typeof output?.amount === "number" ? output.amount : null;
  const result = typeof output?.result === "number" ? output.result : null;
  const rate = typeof output?.rate === "number" ? output.rate : null;

  if (!from || !to || amount === null || result === null || rate === null) {
    return (
      <div className="w-[min(100%,460px)] rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        Résultat de conversion incomplet ou invalide.
      </div>
    );
  }

  const targetDisplay =
    output?.symbol && output.symbol !== to
      ? `${formatAmount(result)} ${output.symbol}`
      : `${formatAmount(result)} ${to}`;
  const dateLabel = formatRateDate(output?.date);
  const fetchedTime = formatFetchedTime(output?.fetchedAt);
  const sourceLabel = output?.source
    ? (SOURCE_LABELS[output.source] ?? output.source)
    : null;

  return (
    <div className="w-[min(100%,460px)] overflow-hidden rounded-xl border border-border/60 bg-card shadow-xs">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/40 bg-muted/30 px-3 py-2">
        <CoinsIcon className="size-3.5 shrink-0 text-foreground" />
        <span className="text-[12.5px] font-semibold text-foreground">
          Conversion de devises
        </span>
        {output?.cached ? (
          <span className="ml-auto rounded-full bg-info/15 px-2 py-0.5 text-[10px] font-medium text-info">
            En cache
          </span>
        ) : null}
      </div>

      <div className="space-y-2.5 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="min-w-0 flex-1 rounded-lg border border-border/50 bg-muted/30 px-3 py-2">
            <span className="block text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
              {from}
            </span>
            <span className="block break-words text-base font-semibold text-foreground sm:text-lg">
              {formatAmount(amount)} {from}
            </span>
          </div>

          <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />

          <div className="min-w-0 flex-1 rounded-lg border border-border/60 bg-background px-3 py-2">
            <span className="block text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
              {to}
            </span>
            <span className="block break-words text-base font-bold text-foreground sm:text-lg">
              {targetDisplay}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground">
            1 {from} = {formatRate(rate)} {to}
          </span>
          {sourceLabel ? <span>Source : {sourceLabel}</span> : null}
        </div>

        {(dateLabel || fetchedTime) && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <ClockIcon className="size-3 shrink-0" />
            <span>
              {dateLabel ? `Taux du ${dateLabel}` : "Taux actuel"}
              {fetchedTime ? ` · récupéré à ${fetchedTime}` : ""}
              {output?.cached ? " (mis en cache)" : ""}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
