"use client";

import { useEffect, useState } from "react";
import {
  type ArxivSearchFilters,
  arxivFiltersSchema,
  DEDICATED_SEARCH_TABS,
  type DedicatedSearchSourceKey,
  type GithubSearchFilters,
  githubFiltersSchema,
} from "@/lib/search/dedicated-sources";

type FilterChange =
  | { filters: ArxivSearchFilters; source: "arxiv" }
  | { filters: GithubSearchFilters; source: "github" };

export type SearchDedicatedFiltersProps = {
  arxiv: ArxivSearchFilters;
  disabled?: boolean;
  github: GithubSearchFilters;
  onChange: (change: FilterChange) => void;
  source: DedicatedSearchSourceKey;
};

const GITHUB_SORTS: Record<
  GithubSearchFilters["kind"],
  { label: string; value: string }[]
> = {
  issue: [
    { label: "Pertinence", value: "relevance" },
    { label: "Dernière mise à jour", value: "updated" },
    { label: "Date de création", value: "created" },
  ],
  pullRequest: [
    { label: "Pertinence", value: "relevance" },
    { label: "Dernière mise à jour", value: "updated" },
    { label: "Date de création", value: "created" },
  ],
  repository: [
    { label: "Pertinence", value: "relevance" },
    { label: "Dernière mise à jour", value: "updated" },
    { label: "Étoiles", value: "stars" },
  ],
};

const ARXIV_SORTS = [
  { label: "Pertinence", value: "relevance" },
  { label: "Date de dépôt", value: "submittedDate" },
  { label: "Dernière mise à jour", value: "lastUpdatedDate" },
] as const;

export function SearchDedicatedFilters({
  arxiv,
  disabled,
  github,
  onChange,
  source,
}: SearchDedicatedFiltersProps) {
  const [githubDraft, setGithubDraft] = useState(github);
  const [arxivDraft, setArxivDraft] = useState(arxiv);
  const [from, setFrom] = useState(arxiv.submitted?.from ?? "");
  const [to, setTo] = useState(arxiv.submitted?.to ?? "");

  useEffect(() => setGithubDraft(github), [github]);
  useEffect(() => setArxivDraft(arxiv), [arxiv]);
  useEffect(() => {
    setFrom(arxiv.submitted?.from ?? "");
    setTo(arxiv.submitted?.to ?? "");
  }, [arxiv.submitted?.from, arxiv.submitted?.to]);

  function emitGithub(next: GithubSearchFilters) {
    const parsed = githubFiltersSchema.safeParse(next);
    if (parsed.success) {
      onChange({ filters: parsed.data, source: "github" });
    }
  }

  function emitArxiv(next: ArxivSearchFilters) {
    const parsed = arxivFiltersSchema.safeParse(next);
    if (parsed.success) {
      onChange({ filters: parsed.data, source: "arxiv" });
    }
  }

  if (source === "github") {
    const kind = githubDraft.kind;
    return (
      <div className="surface-card flex flex-col gap-3 p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Filtres {DEDICATED_SEARCH_TABS.github.label}
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
            Type
            <select
              className="field-input rounded-lg border border-border/70 bg-card px-2 py-1.5 text-xs text-foreground"
              disabled={disabled}
              onChange={(event) => {
                const nextKind = event.target
                  .value as GithubSearchFilters["kind"];
                const next: GithubSearchFilters =
                  nextKind === "repository"
                    ? { kind: "repository", sort: "relevance" }
                    : nextKind === "issue"
                      ? { kind: "issue", sort: "relevance" }
                      : { kind: "pullRequest", sort: "relevance" };
                setGithubDraft(next);
                emitGithub(next);
              }}
              value={kind}
            >
              <option value="repository">Dépôts</option>
              <option value="issue">Issues</option>
              <option value="pullRequest">Pull requests</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
            Tri
            <select
              className="field-input rounded-lg border border-border/70 bg-card px-2 py-1.5 text-xs text-foreground"
              disabled={disabled}
              onChange={(event) => {
                const next = {
                  ...githubDraft,
                  sort: event.target.value,
                } as GithubSearchFilters;
                setGithubDraft(next);
                emitGithub(next);
              }}
              value={githubDraft.sort}
            >
              {GITHUB_SORTS[kind].map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          {kind === "repository" ? (
            <>
              <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                Langage
                <input
                  className="field-input rounded-lg border border-border/70 bg-card px-2 py-1.5 text-xs text-foreground"
                  defaultValue={githubDraft.language ?? ""}
                  disabled={disabled}
                  onBlur={(event) => {
                    const value = event.target.value.trim();
                    const next: GithubSearchFilters = {
                      ...githubDraft,
                      ...(value ? { language: value } : {}),
                    };
                    if (!value) {
                      delete (next as { language?: string }).language;
                    }
                    setGithubDraft(next);
                    emitGithub(next);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.currentTarget.blur();
                    }
                  }}
                  placeholder="TypeScript"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                Étoiles min.
                <input
                  className="field-input rounded-lg border border-border/70 bg-card px-2 py-1.5 text-xs text-foreground"
                  defaultValue={githubDraft.minStars ?? ""}
                  disabled={disabled}
                  min={0}
                  onBlur={(event) => {
                    const value = Number.parseInt(event.target.value, 10);
                    const next: GithubSearchFilters = {
                      ...githubDraft,
                      ...(Number.isFinite(value) && value > 0
                        ? { minStars: value }
                        : {}),
                    };
                    if (!Number.isFinite(value) || value <= 0) {
                      delete (next as { minStars?: number }).minStars;
                    }
                    setGithubDraft(next);
                    emitGithub(next);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.currentTarget.blur();
                    }
                  }}
                  placeholder="0"
                  type="number"
                />
              </label>
            </>
          ) : (
            <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
              État
              <select
                className="field-input rounded-lg border border-border/70 bg-card px-2 py-1.5 text-xs text-foreground"
                disabled={disabled}
                onChange={(event) => {
                  const value = event.target.value;
                  const next: GithubSearchFilters = {
                    ...githubDraft,
                    ...(value === "open" || value === "closed"
                      ? { state: value }
                      : {}),
                  };
                  if (value === "all") {
                    delete (next as { state?: "open" | "closed" }).state;
                  }
                  setGithubDraft(next);
                  emitGithub(next);
                }}
                value={githubDraft.state ?? "all"}
              >
                <option value="all">Tous</option>
                <option value="open">Ouverts</option>
                <option value="closed">Fermés</option>
              </select>
            </label>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="surface-card flex flex-col gap-3 p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        Filtres {DEDICATED_SEARCH_TABS.arxiv.label} (arXiv)
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          Catégorie
          <input
            className="field-input rounded-lg border border-border/70 bg-card px-2 py-1.5 text-xs text-foreground"
            defaultValue={arxivDraft.category ?? ""}
            disabled={disabled}
            onBlur={(event) => {
              const value = event.target.value.trim();
              const next: ArxivSearchFilters = {
                ...arxivDraft,
                ...(value ? { category: value } : {}),
              };
              if (!value) {
                delete (next as { category?: string }).category;
              }
              setArxivDraft(next);
              emitArxiv(next);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.currentTarget.blur();
              }
            }}
            placeholder="cs.AI"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          Auteur
          <input
            className="field-input rounded-lg border border-border/70 bg-card px-2 py-1.5 text-xs text-foreground"
            defaultValue={arxivDraft.author ?? ""}
            disabled={disabled}
            onBlur={(event) => {
              const value = event.target.value.trim();
              const next: ArxivSearchFilters = {
                ...arxivDraft,
                ...(value ? { author: value } : {}),
              };
              if (!value) {
                delete (next as { author?: string }).author;
              }
              setArxivDraft(next);
              emitArxiv(next);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.currentTarget.blur();
              }
            }}
            placeholder="Hinton"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          Dépôt depuis
          <input
            className="field-input rounded-lg border border-border/70 bg-card px-2 py-1.5 text-xs text-foreground"
            disabled={disabled}
            onChange={(event) => setFrom(event.target.value)}
            type="date"
            value={from}
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          Jusqu'au
          <input
            className="field-input rounded-lg border border-border/70 bg-card px-2 py-1.5 text-xs text-foreground"
            disabled={disabled}
            onChange={(event) => setTo(event.target.value)}
            type="date"
            value={to}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
          Tri
          <select
            className="field-input rounded-lg border border-border/70 bg-card px-2 py-1.5 text-xs text-foreground"
            disabled={disabled}
            onChange={(event) => {
              const next = {
                ...arxivDraft,
                sort: event.target.value,
              } as ArxivSearchFilters;
              setArxivDraft(next);
              emitArxiv(next);
            }}
            value={arxivDraft.sort}
          >
            {ARXIV_SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <button
          className="chip inline-flex items-center gap-1.5 px-3 py-1 text-[11px] text-foreground cursor-pointer disabled:opacity-40"
          disabled={disabled || Boolean(from) !== Boolean(to)}
          onClick={() => {
            const next: ArxivSearchFilters = {
              ...arxivDraft,
              ...(from && to ? { submitted: { from, to } } : {}),
            };
            if (!(from && to)) {
              delete (next as { submitted?: unknown }).submitted;
            }
            setArxivDraft(next);
            emitArxiv(next);
          }}
          type="button"
        >
          Appliquer la période
        </button>
        {from || to ? (
          <button
            className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
            onClick={() => {
              setFrom("");
              setTo("");
              const next: ArxivSearchFilters = { ...arxivDraft };
              delete (next as { submitted?: unknown }).submitted;
              setArxivDraft(next);
              emitArxiv(next);
            }}
            type="button"
          >
            Effacer les dates
          </button>
        ) : null}
      </div>
    </div>
  );
}
