"use client";

import {
  CheckIcon as Check,
  ChevronDownIcon as ChevronDown,
  ExternalLinkIcon as ExternalLink,
  Loader2Icon as Loader2,
  RefreshCwIcon as RefreshCw,
  SearchIcon as Search,
  XIcon as X,
} from "@mdevs/icons";
import { useEffect, useRef, useState } from "react";
import {
  countMatchingReleaseAssets,
  type DownloadChannel,
  RELEASES_PAGE_URL,
} from "@/lib/site/downloads-data";
import type { GithubReleaseCatalogItem } from "@/lib/site/github-data";

const CHANNEL_OPTIONS: { id: DownloadChannel; label: string }[] = [
  { id: "stable", label: "Stable" },
  { id: "beta", label: "Bêta" },
];

function formatReleaseDateFr(iso: string): string | null {
  if (!iso) {
    return null;
  }
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) {
    return null;
  }
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(timestamp));
}

function normalizeQuery(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

interface ReleaseSelectorProps {
  channel: DownloadChannel;
  channelReleases: GithubReleaseCatalogItem[];
  error: string | null;
  fallbackVersion: string;
  loading: boolean;
  onChannelChange: (channel: DownloadChannel) => void;
  onRefresh: () => void;
  onSelectRelease: (release: GithubReleaseCatalogItem) => void;
  selectedRelease: GithubReleaseCatalogItem | null;
  stale: boolean;
}

/**
 * Sélecteur de canal (Stable / Bêta) et recherche publique des releases GitHub
 * sur `/site/downloads`. Met à jour dynamiquement l'ensemble des liens de
 * téléchargement (Windows, macOS, Linux, iOS et Android).
 */
export function ReleaseSelector({
  channel,
  channelReleases,
  error,
  fallbackVersion,
  loading,
  onChannelChange,
  onRefresh,
  onSelectRelease,
  selectedRelease,
  stale,
}: ReleaseSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    inputRef.current?.focus();

    const onPointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const normalized = normalizeQuery(query);
  const tokens = normalized ? normalized.split(/\s+/).filter(Boolean) : [];
  const filteredReleases =
    tokens.length === 0
      ? channelReleases
      : channelReleases.filter((release) => {
          const haystack = normalizeQuery(
            `${release.tagName} ${release.name} ${release.version} ${release.publishedAt}`
          );
          return tokens.every((token) => haystack.includes(token));
        });

  const latestTag = channelReleases[0]?.tagName ?? null;
  const fallbackTag = `${channel === "beta" ? "beta" : "stable"}.${fallbackVersion}`;
  const selectedDate = selectedRelease
    ? formatReleaseDateFr(selectedRelease.publishedAt)
    : null;
  const selectedCount = selectedRelease
    ? countMatchingReleaseAssets(selectedRelease)
    : null;
  const channelLabel = channel === "beta" ? "bêta" : "stable";

  return (
    <section
      aria-label="Sélection de la version et du canal de sortie"
      className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div
            aria-label="Canal de sortie"
            className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-1"
            role="tablist"
          >
            {CHANNEL_OPTIONS.map((option) => {
              const active = option.id === channel;
              return (
                <button
                  aria-selected={active}
                  className={`min-h-[36px] rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 ${
                    active
                      ? "bg-zinc-950 text-white shadow-xs"
                      : "text-zinc-600 hover:text-zinc-950"
                  }`}
                  key={option.id}
                  onClick={() => {
                    setQuery("");
                    setOpen(false);
                    onChannelChange(option.id);
                  }}
                  role="tab"
                  type="button"
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="min-w-0 text-xs text-zinc-500">
            {selectedRelease ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-zinc-900">
                  {selectedRelease.tagName}
                </span>
                {selectedDate ? <span>· {selectedDate}</span> : null}
                {selectedCount === null ? null : (
                  <span>
                    · {selectedCount} paquet{selectedCount > 1 ? "s" : ""}
                  </span>
                )}
                {stale ? <span>· cache</span> : null}
              </span>
            ) : loading ? (
              <span>Recherche des releases sur GitHub…</span>
            ) : error ? (
              <span>Repli sur {fallbackTag}</span>
            ) : (
              <span>Aucune release {channelLabel} trouvée</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2" ref={containerRef}>
          <div className="relative flex-1 md:w-80 md:flex-none">
            <button
              aria-controls="release-picker-listbox"
              aria-expanded={open}
              aria-haspopup="listbox"
              className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-left text-sm transition-colors hover:border-zinc-400 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900"
              onClick={() => setOpen((current) => !current)}
              type="button"
            >
              <span className="flex min-w-0 items-center gap-2">
                {loading ? (
                  <Loader2
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 animate-spin text-zinc-500"
                  />
                ) : (
                  <Search
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-zinc-500"
                  />
                )}
                <span className="truncate font-medium text-zinc-900">
                  {selectedRelease
                    ? selectedRelease.tagName
                    : loading
                      ? "Chargement des releases…"
                      : "Choisir une release GitHub"}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {selectedRelease && selectedRelease.tagName === latestTag ? (
                  <span className="rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-700">
                    Dernière
                  </span>
                ) : null}
                <ChevronDown
                  aria-hidden="true"
                  className={`h-4 w-4 text-zinc-500 transition-transform ${
                    open ? "rotate-180" : ""
                  }`}
                />
              </span>
            </button>

            {open ? (
              <div className="absolute right-0 left-0 z-50 mt-2 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl md:left-auto md:w-96 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
                  <Search
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-zinc-500"
                  />
                  <input
                    aria-label="Rechercher une release GitHub"
                    className="w-full bg-transparent text-sm text-zinc-900 outline-none placeholder:text-zinc-500"
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={`Rechercher une release ${channelLabel}…`}
                    ref={inputRef}
                    type="search"
                    value={query}
                  />
                  {query ? (
                    <button
                      aria-label="Effacer la recherche"
                      className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                      onClick={() => {
                        setQuery("");
                        inputRef.current?.focus();
                      }}
                      type="button"
                    >
                      <X aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>

                <div
                  aria-label={`Releases ${channelLabel} publiées sur GitHub`}
                  className="max-h-72 overflow-y-auto p-1.5"
                  id="release-picker-listbox"
                  role="listbox"
                >
                  {loading && channelReleases.length === 0 ? (
                    <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-500">
                      <Loader2
                        aria-hidden="true"
                        className="h-4 w-4 animate-spin"
                      />
                      <span>Chargement depuis GitHub…</span>
                    </div>
                  ) : error && channelReleases.length === 0 ? (
                    <div className="space-y-2 p-4 text-center text-xs text-zinc-600">
                      <p>{error}</p>
                      <button
                        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 py-1.5 font-semibold text-zinc-900 hover:bg-zinc-100"
                        onClick={onRefresh}
                        type="button"
                      >
                        <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>Réessayer</span>
                      </button>
                    </div>
                  ) : filteredReleases.length === 0 ? (
                    <p className="px-3 py-6 text-center text-xs text-zinc-500">
                      {tokens.length > 0
                        ? `Aucune release ${channelLabel} ne correspond à « ${query.trim()} ».`
                        : `Aucune release ${channelLabel} publiée pour le moment sur GitHub.`}
                    </p>
                  ) : (
                    filteredReleases.map((release) => {
                      const isSelected =
                        selectedRelease?.tagName === release.tagName;
                      const isLatest = release.tagName === latestTag;
                      const dateLabel = formatReleaseDateFr(
                        release.publishedAt
                      );
                      const assetCount = countMatchingReleaseAssets(release);

                      return (
                        <button
                          aria-selected={isSelected}
                          className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${
                            isSelected
                              ? "bg-zinc-100 text-zinc-950"
                              : "text-zinc-800 hover:bg-zinc-50"
                          }`}
                          key={release.tagName}
                          onClick={() => {
                            onSelectRelease(release);
                            setOpen(false);
                          }}
                          role="option"
                          type="button"
                        >
                          <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                            {isSelected ? (
                              <Check
                                aria-hidden="true"
                                className="h-4 w-4 text-zinc-900"
                              />
                            ) : null}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-zinc-900">
                                {release.tagName}
                              </span>
                              {isLatest ? (
                                <span className="rounded-full border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-700">
                                  Dernière
                                </span>
                              ) : null}
                              <span className="rounded-full border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-600">
                                {release.channel === "beta" ? "Bêta" : "Stable"}
                              </span>
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
                              {release.name &&
                              release.name !== release.tagName ? (
                                <span className="truncate">{release.name}</span>
                              ) : null}
                              {dateLabel ? <span>{dateLabel}</span> : null}
                              <span>
                                {assetCount} paquet{assetCount > 1 ? "s" : ""}
                              </span>
                            </span>
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] text-zinc-500 dark:border-zinc-800">
                  <span>
                    {channelReleases.length} release
                    {channelReleases.length > 1 ? "s" : ""}{" "}
                    {channel === "beta"
                      ? "bêta"
                      : channelReleases.length > 1
                        ? "stables"
                        : "stable"}
                  </span>
                  <a
                    className="inline-flex items-center gap-1 font-medium text-zinc-900 hover:underline"
                    href={selectedRelease?.htmlUrl ?? RELEASES_PAGE_URL}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <span>Voir sur GitHub</span>
                    <ExternalLink aria-hidden="true" className="h-3 w-3" />
                  </a>
                </div>
              </div>
            ) : null}
          </div>

          <button
            aria-label="Actualiser les releases depuis GitHub"
            className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-2xl border border-zinc-200 bg-zinc-50 text-zinc-700 transition-colors hover:border-zinc-400 hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50"
            disabled={loading}
            onClick={onRefresh}
            title="Actualiser depuis GitHub"
            type="button"
          >
            <RefreshCw
              aria-hidden="true"
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
            />
          </button>
        </div>
      </div>

      {error ? (
        <p className="mt-3 text-xs text-zinc-500">
          {error} Les liens ci-dessous pointent vers la version par défaut (
          <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-zinc-800">
            {fallbackTag}
          </code>
          ).
        </p>
      ) : null}
    </section>
  );
}
