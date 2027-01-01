"use client";

import {
  ExternalLinkIcon,
  GlobeIcon,
  LayoutGridIcon,
  ListIcon,
} from "@mdevs/icons";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { buildFaviconUrlForDomain } from "@/lib/search/favicon";
import { sanitizeExternalHttpUrl } from "@/lib/search/url-safety";

export interface WebSearchResultItem {
  snippet?: string;
  source?: string;
  title: string;
  url: string;
}

export interface WebSearchResultsProps {
  query?: string;
  results: WebSearchResultItem[];
}

function extractDomain(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function getFaviconUrl(domain: string): string {
  // Le service d'icônes est partagé avec le moteur de recherche : une seule
  // URL, une seule entrée dans la CSP `img-src`.
  return buildFaviconUrlForDomain(domain);
}

function HighlightedSnippet({
  snippet,
  query,
}: {
  snippet: string;
  query?: string;
}) {
  const elements = useMemo(() => {
    const safeSnippet = typeof snippet === "string" ? snippet : "";
    if (!query?.trim()) return safeSnippet;
    const words = query
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 2);
    if (words.length === 0) return safeSnippet;

    const escaped = words
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    const regex = new RegExp(`(${escaped})`, "gi");
    const parts = safeSnippet.split(regex);

    return parts.map((part, i) =>
      regex.test(part) ? (
        <mark
          className="rounded-xs bg-foreground/14 px-0.5 font-semibold text-foreground"
          key={i}
        >
          {part}
        </mark>
      ) : (
        part
      )
    );
  }, [snippet, query]);

  return (
    <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground line-clamp-2">
      {elements}
    </p>
  );
}

function FaviconImage({ domain }: { domain: string }) {
  const [error, setError] = useState(false);
  const src = getFaviconUrl(domain);

  if (error || !src) {
    return <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt={domain}
      className="size-4 shrink-0 rounded-xs object-contain"
      loading="lazy"
      onError={() => setError(true)}
      src={src}
    />
  );
}

export function WebSearchResults({ query, results }: WebSearchResultsProps) {
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");

  if (!results || results.length === 0) {
    return null;
  }

  return (
    <div className="surface-card w-[min(100%,600px)] overflow-hidden p-0 shadow-sm">
      {/* En-tête achromatique épuré avec accent discret */}
      <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/35 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-card text-foreground">
            <GlobeIcon className="size-4 text-info" />
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="text-[13px] font-semibold text-foreground">
              Recherche Web &amp; Actualités
            </span>
            {query && (
              <span className="max-w-[180px] truncate text-[11px] text-muted-foreground sm:max-w-[280px]">
                « {query} »
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className="chip border-info/30 bg-info/10 px-2 py-0.5 text-[10.5px] font-semibold text-info"
            data-static="true"
          >
            {results.length} source{results.length > 1 ? "s" : ""}
          </span>
          <div className="flex items-center rounded-lg border border-border/60 bg-background/80 p-0.5">
            <Button
              className={`h-6 w-6 rounded-sm p-0 ${viewMode === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setViewMode("list")}
              size="icon"
              title="Vue liste"
              type="button"
              variant="ghost"
            >
              <ListIcon className="size-3.5" />
            </Button>
            <Button
              className={`h-6 w-6 rounded-sm p-0 ${viewMode === "grid" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setViewMode("grid")}
              size="icon"
              title="Vue grille"
              type="button"
              variant="ghost"
            >
              <LayoutGridIcon className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Contenu : Vue Liste ou Vue Grille */}
      {viewMode === "grid" ? (
        <div className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto p-2.5 sm:grid-cols-2">
          {results.map((result, idx) => {
            const safeUrl = sanitizeExternalHttpUrl(result.url);
            const domain = safeUrl ? extractDomain(safeUrl) : "";
            const cardBody = (
              <>
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <FaviconImage domain={domain} />
                    <span className="truncate font-medium">
                      {result.source || domain}
                    </span>
                    {safeUrl && (
                      <ExternalLinkIcon className="ml-auto size-3 shrink-0 text-info opacity-0 transition-opacity group-hover:opacity-100" />
                    )}
                  </div>
                  <h4 className="mt-1 line-clamp-2 font-medium text-[12.5px] leading-snug text-foreground transition-colors group-hover:text-info">
                    {result.title}
                  </h4>
                </div>
                {result.snippet && (
                  <HighlightedSnippet query={query} snippet={result.snippet} />
                )}
              </>
            );
            return safeUrl ? (
              <a
                className="group flex flex-col justify-between rounded-xl border border-border/50 bg-background/50 p-2.5 transition-all hover:border-info/40 hover:bg-muted/30"
                href={safeUrl}
                key={safeUrl || idx}
                rel="noopener noreferrer"
                target="_blank"
              >
                {cardBody}
              </a>
            ) : (
              <div
                className="flex flex-col justify-between rounded-xl border border-border/50 bg-background/50 p-2.5"
                key={idx}
              >
                {cardBody}
              </div>
            );
          })}
        </div>
      ) : (
        <ul className="divide-y divide-border/30 max-h-72 overflow-y-auto">
          {results.map((result, idx) => {
            const safeUrl = sanitizeExternalHttpUrl(result.url);
            const domain = safeUrl ? extractDomain(safeUrl) : "";
            return (
              <li
                className="p-3 transition-colors hover:bg-muted/30"
                key={safeUrl || idx}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-center gap-1.5">
                      <FaviconImage domain={domain} />
                      <span className="truncate text-[11px] font-medium text-muted-foreground">
                        {result.source || domain}
                      </span>
                    </div>
                    {safeUrl ? (
                      <a
                        className="line-clamp-1 font-semibold text-[13px] text-foreground transition-colors hover:text-info"
                        href={safeUrl}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        {result.title}
                      </a>
                    ) : (
                      <span className="font-semibold text-[13px] text-foreground line-clamp-1">
                        {result.title}
                      </span>
                    )}
                  </div>
                  {safeUrl && (
                    <a
                      aria-label="Ouvrir le lien"
                      className="shrink-0 p-1 text-muted-foreground hover:text-foreground"
                      href={safeUrl}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      <ExternalLinkIcon className="size-3.5" />
                    </a>
                  )}
                </div>
                {result.snippet && (
                  <HighlightedSnippet query={query} snippet={result.snippet} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
