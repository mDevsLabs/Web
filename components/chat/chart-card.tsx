"use client";

import { BarChart3Icon, DownloadIcon, ImageDownIcon } from "@mdevs/icons";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { sanitizeSvg } from "./diagram-card";
import {
  downloadBlob,
  ensureSvgXmlns,
  exportSvgAsPng,
  slugifyFilename,
  svgToDataUrl,
} from "./tool-media-helpers";

type ChartOutput = {
  average?: number;
  chartType?: "bar" | "pie" | "doughnut";
  dataPoints?: number;
  error?: string;
  svg?: string;
  title?: string;
  total?: number;
};

const CHART_TYPE_LABELS: Record<string, string> = {
  bar: "Barres",
  doughnut: "Anneau",
  pie: "Camembert",
};

function formatFrNumber(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 4 }).format(
    value
  );
}

export function ChartCard({
  output,
  state,
}: {
  output?: ChartOutput;
  state?: string;
}) {
  const [exporting, setExporting] = useState<"svg" | "png" | null>(null);

  const sanitizedSvg = useMemo(() => {
    if (!output?.svg || typeof output.svg !== "string") {
      return "";
    }
    return ensureSvgXmlns(sanitizeSvg(output.svg));
  }, [output?.svg]);

  const imageSrc = useMemo(() => {
    if (!sanitizedSvg) {
      return null;
    }
    return svgToDataUrl(sanitizedSvg);
  }, [sanitizedSvg]);

  if (state !== "output-available") {
    return (
      <div className="flex w-fit items-center gap-2 rounded-xl border border-border/50 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <BarChart3Icon className="size-3.5 animate-pulse" />
        Génération du graphique…
      </div>
    );
  }

  if (output?.error) {
    return (
      <div className="w-[min(100%,480px)] rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        {output.error}
      </div>
    );
  }

  if (!imageSrc || !sanitizedSvg) {
    return (
      <div className="w-[min(100%,480px)] rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        Impossible d&apos;afficher ce graphique (image SVG invalide ou vide).
      </div>
    );
  }

  const title = output?.title?.trim() || "Graphique";
  const baseName = slugifyFilename(title, "graphique");
  const typeLabel = CHART_TYPE_LABELS[output?.chartType ?? "bar"] ?? "Barres";

  const handleDownloadSvg = () => {
    setExporting("svg");
    try {
      downloadBlob(
        new Blob([sanitizedSvg], { type: "image/svg+xml;charset=utf-8" }),
        `${baseName}.svg`
      );
      toast.success("Graphique SVG téléchargé");
    } catch {
      toast.error("Impossible de télécharger le graphique SVG.");
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPng = async () => {
    setExporting("png");
    try {
      await exportSvgAsPng({
        fallbackDimensions:
          output?.chartType === "pie" || output?.chartType === "doughnut"
            ? { height: 360, width: 500 }
            : { height: 360, width: 600 },
        filename: `${baseName}.png`,
        sanitizedSvg,
      });
      toast.success("Graphique PNG téléchargé");
    } catch {
      toast.error("Impossible de télécharger le graphique PNG.");
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="w-[min(100%,640px)] overflow-hidden rounded-xl border border-border/60 bg-card shadow-xs">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/40 bg-muted/30 px-3 py-2">
        <BarChart3Icon className="size-3.5 shrink-0 text-foreground" />
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-foreground">
          {title}
        </span>
        <span className="rounded-full border border-border/50 bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
          {typeLabel}
        </span>
      </div>

      <div className="space-y-2.5 p-2.5 sm:p-3">
        {/* Fond blanc explicite pour conserver le contraste des libellés sombres du SVG en mode sombre */}
        <div className="overflow-hidden rounded-lg border border-border/50 bg-white p-1.5 sm:p-2">
          <img
            alt={title}
            className="mx-auto block h-auto max-h-[380px] w-full object-contain"
            src={imageSrc}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <div className="flex flex-wrap gap-1.5">
            {typeof output?.dataPoints === "number" && (
              <span className="rounded-full bg-muted px-2 py-0.5">
                {output.dataPoints} point{output.dataPoints > 1 ? "s" : ""}
              </span>
            )}
            {typeof output?.total === "number" && (
              <span className="rounded-full bg-muted px-2 py-0.5">
                Total : {formatFrNumber(output.total)}
              </span>
            )}
            {typeof output?.average === "number" && (
              <span className="rounded-full bg-muted px-2 py-0.5">
                Moyenne : {formatFrNumber(output.average)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
              disabled={exporting !== null}
              onClick={handleDownloadSvg}
              type="button"
            >
              <DownloadIcon className="size-3" />
              SVG
            </button>
            <button
              className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
              disabled={exporting !== null}
              onClick={handleDownloadPng}
              type="button"
            >
              <ImageDownIcon className="size-3" />
              PNG
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
