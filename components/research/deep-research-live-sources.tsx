"use client";

import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  GlobeIcon,
  LoaderIcon,
} from "@mdevs/icons";
import type { DeepResearchLiveSourceVisit } from "@/lib/research/types";

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function isSafeHref(url: string): boolean {
  return url.startsWith("https://") || url.startsWith("/");
}

/**
 * Flux en direct des sources visitées pendant une Recherche approfondie :
 * affiche instantanément les URL en cours de lecture, vérifiées ou en échec,
 * en séparant visuellement les sources web des sources personnelles.
 */
export function DeepResearchLiveSources({
  visits,
}: {
  visits: DeepResearchLiveSourceVisit[];
}) {
  if (visits.length === 0) {
    return null;
  }

  const visible = visits.slice(0, 8);
  const remaining = visits.length - visible.length;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-foreground">
          Sources visitées en direct ({visits.length})
        </p>
      </div>
      <ul className="space-y-1.5">
        {visible.map((visit) => {
          const safeUrl = isSafeHref(visit.url) ? visit.url : null;
          const domain = extractDomain(visit.url);
          return (
            <li
              className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-2.5 py-1.5 text-xs"
              key={visit.url}
            >
              <div className="flex min-w-0 items-center gap-2">
                {visit.status === "visiting" ? (
                  <LoaderIcon className="size-3.5 shrink-0 animate-spin text-info" />
                ) : visit.status === "read" ? (
                  <CheckCircle2Icon className="size-3.5 shrink-0 text-success" />
                ) : (
                  <AlertCircleIcon className="size-3.5 shrink-0 text-destructive" />
                )}
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">
                    {visit.title}
                  </p>
                  <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                    <GlobeIcon className="size-3 shrink-0" />
                    <span className="truncate">{domain}</span>
                    <span>·</span>
                    <span>
                      {visit.isPersonal ? "Personnelle" : visit.originKind}
                    </span>
                    <span>·</span>
                    <span>
                      {visit.status === "visiting"
                        ? "Lecture…"
                        : visit.status === "read"
                          ? typeof visit.reliabilityScore === "number"
                            ? `Lue (${Math.round(visit.reliabilityScore * 100)} %)`
                            : "Lue"
                          : "Inaccessible"}
                    </span>
                  </p>
                </div>
              </div>
              {safeUrl ? (
                <a
                  aria-label={`Ouvrir ${visit.title}`}
                  className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  href={safeUrl}
                  rel="noopener noreferrer"
                  target={safeUrl.startsWith("/") ? undefined : "_blank"}
                >
                  <ExternalLinkIcon className="size-3.5" />
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>
      {remaining > 0 ? (
        <p className="text-[11px] text-muted-foreground">
          + {remaining} autre(s) source(s) dans le tiroir « Sources ».
        </p>
      ) : null}
    </div>
  );
}
