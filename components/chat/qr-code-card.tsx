"use client";

import { DownloadIcon, ImageDownIcon, QrCodeIcon } from "@mdevs/icons";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { sanitizeSvg } from "./sanitize-svg";
import {
  downloadBlob,
  downloadDataUrlAsFile,
  ensureSvgXmlns,
  exportSvgAsPng,
  isSafeDataImageUrl,
  svgToDataUrl,
} from "./tool-media-helpers";

type QrCodeOutput = {
  color?: string;
  data?: string;
  error?: string;
  format?: "svg" | "png";
  imageUrl?: string;
  size?: number;
  svg?: string;
};

export function QrCodeCard({
  output,
  state,
}: {
  output?: QrCodeOutput;
  state?: string;
}) {
  const [exporting, setExporting] = useState<"svg" | "png" | null>(null);

  const sanitizedSvg = useMemo(() => {
    if (!output?.svg || typeof output.svg !== "string") {
      return "";
    }
    return ensureSvgXmlns(sanitizeSvg(output.svg));
  }, [output?.svg]);

  const safeImageSrc = useMemo(() => {
    if (sanitizedSvg) {
      return svgToDataUrl(sanitizedSvg);
    }
    if (
      output?.format === "png" &&
      isSafeDataImageUrl(output.imageUrl) &&
      output.imageUrl.startsWith("data:image/png;base64,")
    ) {
      return output.imageUrl;
    }
    return null;
  }, [output?.format, output?.imageUrl, sanitizedSvg]);

  if (state !== "output-available") {
    return (
      <div className="flex w-fit items-center gap-2 rounded-xl border border-border/50 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <QrCodeIcon className="size-3.5 animate-pulse" />
        Génération du code QR…
      </div>
    );
  }

  if (output?.error) {
    return (
      <div className="w-[min(100%,420px)] rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        {output.error}
      </div>
    );
  }

  if (!safeImageSrc) {
    return (
      <div className="w-[min(100%,420px)] rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        Impossible d&apos;afficher ce code QR (données d&apos;image invalides).
      </div>
    );
  }

  const size = Math.min(Math.max(output?.size ?? 300, 100), 1000);
  const displayData = output?.data ?? "";

  const handleDownloadSvg = () => {
    if (!sanitizedSvg) {
      return;
    }
    setExporting("svg");
    try {
      downloadBlob(
        new Blob([sanitizedSvg], { type: "image/svg+xml;charset=utf-8" }),
        "qr-code.svg"
      );
      toast.success("Code QR SVG téléchargé");
    } catch {
      toast.error("Impossible de télécharger le code QR SVG.");
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPng = async () => {
    setExporting("png");
    try {
      if (sanitizedSvg) {
        await exportSvgAsPng({
          fallbackDimensions: { height: size, width: size },
          filename: "qr-code.png",
          sanitizedSvg,
          scale: 2,
        });
      } else {
        await downloadDataUrlAsFile(safeImageSrc, "qr-code.png");
      }
      toast.success("Code QR PNG téléchargé");
    } catch {
      toast.error("Impossible de télécharger le code QR PNG.");
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="w-[min(100%,380px)] overflow-hidden rounded-xl border border-border/60 bg-card shadow-xs">
      <div className="flex items-center gap-2 border-b border-border/40 bg-muted/30 px-3 py-2">
        <QrCodeIcon className="size-3.5 shrink-0 text-foreground" />
        <span className="truncate text-[12.5px] font-semibold text-foreground">
          Code QR
        </span>
        <span className="ml-auto rounded-full border border-border/50 bg-background px-2 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
          {output?.format ?? (sanitizedSvg ? "svg" : "png")}
        </span>
      </div>

      <div className="flex flex-col items-center gap-3 p-3 sm:p-4">
        {/* Marge blanche garantie pour rester scannable même en mode sombre */}
        <div className="rounded-xl border border-border/50 bg-white p-3 shadow-2xs">
          <img
            alt={
              displayData
                ? `Code QR pour ${displayData.slice(0, 80)}`
                : "Code QR"
            }
            className="block h-auto max-h-60 w-44 max-w-full object-contain sm:w-52"
            height={size}
            src={safeImageSrc}
            width={size}
          />
        </div>

        {displayData ? (
          <p className="line-clamp-2 w-full break-all rounded-lg border border-border/40 bg-muted/40 px-2.5 py-1.5 text-center font-mono text-[11px] text-muted-foreground">
            {displayData}
          </p>
        ) : null}

        <div className="flex w-full flex-wrap items-center justify-center gap-2">
          {sanitizedSvg ? (
            <button
              className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-background px-2.5 py-1.5 text-[11.5px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
              disabled={exporting !== null}
              onClick={handleDownloadSvg}
              type="button"
            >
              <DownloadIcon className="size-3.5" />
              Télécharger SVG
            </button>
          ) : null}
          <button
            className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-2.5 py-1.5 text-[11.5px] font-semibold text-background transition-opacity hover:opacity-85 disabled:opacity-50"
            disabled={exporting !== null}
            onClick={handleDownloadPng}
            type="button"
          >
            <ImageDownIcon className="size-3.5" />
            Télécharger PNG
          </button>
        </div>
      </div>
    </div>
  );
}
