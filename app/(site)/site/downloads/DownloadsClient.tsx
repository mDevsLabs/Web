"use client";

import {
  ChevronDownIcon as ChevronDown,
  DownloadIcon as Download,
  ExternalLinkIcon as ExternalLink,
} from "@mdevs/icons";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CliInstallSection } from "@/components/site/downloads/cli-install-section";
import { ReleaseSelector } from "@/components/site/downloads/release-selector";
import { SITE_API_ROUTES } from "@/lib/site/api-routes";
import {
  DEFAULT_DOWNLOAD_CHANNEL,
  type DesktopApp,
  type DesktopPlatform,
  type DownloadChannel,
  formatAssetSizeFr,
  RELEASES_PAGE_URL,
  RELEASES_REPO,
  resolveAssetForRelease,
} from "@/lib/site/downloads-data";
import {
  estCatalogueReleases,
  type GithubReleaseCatalogItem,
} from "@/lib/site/github-data";

const PLATFORM_ICONS: Record<
  DesktopPlatform["id"],
  { invertDark: boolean; src: string }
> = {
  android: { invertDark: true, src: "/android.png" },
  ios: { invertDark: true, src: "/apple.png" },
  linux: { invertDark: false, src: "/linux.png" },
  macos: { invertDark: true, src: "/apple.png" },
  windows: { invertDark: false, src: "/windows.png" },
};

function isAbortError(reason: unknown): boolean {
  return (
    (reason instanceof DOMException || reason instanceof Error) &&
    reason.name === "AbortError"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function syncReleaseUrl(channel: DownloadChannel, tagName: string | null) {
  if (typeof window === "undefined") {
    return;
  }
  const url = new URL(window.location.href);
  if (channel === DEFAULT_DOWNLOAD_CHANNEL) {
    url.searchParams.delete("channel");
  } else {
    url.searchParams.set("channel", channel);
  }
  if (tagName) {
    url.searchParams.set("release", tagName);
  } else {
    url.searchParams.delete("release");
  }
  window.history.replaceState(null, "", url.toString());
}

export function DownloadsClient({
  app,
  platforms,
  version,
}: {
  app: DesktopApp;
  platforms: DesktopPlatform[];
  version: string;
}) {
  const [openId, setOpenId] = useState<DesktopPlatform["id"] | null>(null);
  const [openUpward, setOpenUpward] = useState(false);
  const [channel, setChannel] = useState<DownloadChannel>(
    DEFAULT_DOWNLOAD_CHANNEL
  );
  const [releases, setReleases] = useState<GithubReleaseCatalogItem[]>([]);
  const [selectedTagByChannel, setSelectedTagByChannel] = useState<
    Partial<Record<DownloadChannel, string>>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const hydratedUrlRef = useRef(false);

  // Restaure le canal et le tag éventuels depuis l'URL sans `useSearchParams()`
  // afin de rester compatible avec `cacheComponents: true`.
  useEffect(() => {
    if (hydratedUrlRef.current || typeof window === "undefined") {
      return;
    }
    hydratedUrlRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const rawChannel = params.get("channel");
    const initialChannel: DownloadChannel =
      rawChannel === "beta" ? "beta" : DEFAULT_DOWNLOAD_CHANNEL;
    const initialRelease = params.get("release")?.trim() || null;
    setChannel(initialChannel);
    if (initialRelease) {
      setSelectedTagByChannel({ [initialChannel]: initialRelease });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const loadReleases = async () => {
      try {
        const response = await fetch(
          SITE_API_ROUTES.githubReleasesCatalog(RELEASES_REPO),
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const payload: unknown = await response.json();
        if (
          !isRecord(payload) ||
          !("data" in payload) ||
          typeof payload.stale !== "boolean"
        ) {
          throw new Error("Réponse GitHub invalide.");
        }
        const data = payload.data;
        if (data === null || !estCatalogueReleases(data)) {
          throw new Error(
            typeof payload.error === "string" &&
              payload.error.trim().length > 0 &&
              payload.error.length <= 180
              ? payload.error.trim()
              : "Impossible de lire les releases publiques GitHub."
          );
        }
        setReleases(data.releases);
        setStale(payload.stale);
      } catch (reason: unknown) {
        if (isAbortError(reason)) {
          return;
        }
        setReleases([]);
        setStale(false);
        setError(
          reason instanceof Error &&
            (reason.message.startsWith("Impossible") ||
              reason.message.startsWith("GitHub"))
            ? reason.message
            : "Recherche GitHub momentanément indisponible."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void loadReleases();
    return () => controller.abort();
  }, [refreshTick]);

  useEffect(() => {
    if (!openId) {
      return;
    }

    const onPointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpenId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenId(null);
      }
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openId]);

  const channelReleases = useMemo(
    () => releases.filter((release) => release.channel === channel),
    [releases, channel]
  );

  const selectedRelease = useMemo(() => {
    const requestedTag = selectedTagByChannel[channel];
    if (requestedTag) {
      const match = channelReleases.find(
        (release) => release.tagName === requestedTag
      );
      if (match) {
        return match;
      }
    }
    return channelReleases[0] ?? null;
  }, [channel, channelReleases, selectedTagByChannel]);

  const handleChannelChange = useCallback(
    (nextChannel: DownloadChannel) => {
      setChannel(nextChannel);
      setOpenId(null);
      const nextReleases = releases.filter(
        (release) => release.channel === nextChannel
      );
      const storedTag = selectedTagByChannel[nextChannel];
      const matched = storedTag
        ? nextReleases.find((release) => release.tagName === storedTag)
        : nextReleases[0];
      syncReleaseUrl(nextChannel, matched?.tagName ?? null);
    },
    [releases, selectedTagByChannel]
  );

  const handleSelectRelease = useCallback(
    (release: GithubReleaseCatalogItem) => {
      setSelectedTagByChannel((current) => ({
        ...current,
        [release.channel]: release.tagName,
      }));
      syncReleaseUrl(release.channel, release.tagName);
    },
    []
  );

  const handleRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8">
      <div className="space-y-4 text-center">
        <div className="relative mx-auto w-full max-w-3xl overflow-hidden rounded-3xl border border-white/60 bg-white/40 shadow-[0_8px_32px_0_rgba(31,38,135,0.07)] backdrop-blur-md">
          <Image
            alt={app.name}
            className="h-auto w-full object-cover"
            height={720}
            priority
            src={app.image}
            width={1280}
          />
        </div>

        <h1 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl md:text-5xl">
          Télécharger {app.name}
        </h1>

        <p className="mx-auto max-w-2xl text-base text-zinc-600 md:text-lg">
          {app.description}
        </p>
      </div>

      <ReleaseSelector
        channel={channel}
        channelReleases={channelReleases}
        error={error}
        fallbackVersion={version}
        loading={loading}
        onChannelChange={handleChannelChange}
        onRefresh={handleRefresh}
        onSelectRelease={handleSelectRelease}
        selectedRelease={selectedRelease}
        stale={stale}
      />

      <div
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
        ref={containerRef}
      >
        {platforms.map((platform) => {
          const icon = PLATFORM_ICONS[platform.id];
          const open = openId === platform.id;
          const alignRight = platform.id === "ios" || platform.id === "android";

          return (
            <div className="relative" key={platform.id}>
              <button
                aria-controls={`download-menu-${platform.id}`}
                aria-expanded={open}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-sm font-semibold text-zinc-950 transition-colors hover:border-zinc-400 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900"
                onClick={(event) => {
                  if (open) {
                    setOpenId(null);
                    return;
                  }
                  const rect = event.currentTarget.getBoundingClientRect();
                  const spaceBelow = window.innerHeight - rect.bottom;
                  const neededHeight = Math.min(
                    platform.assets.length * 64 + 24,
                    340
                  );
                  setOpenUpward(
                    spaceBelow < neededHeight && rect.top > neededHeight
                  );
                  setOpenId(platform.id);
                }}
                type="button"
              >
                <Image
                  alt=""
                  aria-hidden="true"
                  className={`h-5 w-5 shrink-0 object-contain ${
                    icon.invertDark ? "dark:invert" : ""
                  }`}
                  height={20}
                  src={icon.src}
                  width={20}
                />
                <span>{platform.label}</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`h-4 w-4 text-slate-400 transition-transform ${
                    open ? "rotate-180" : ""
                  }`}
                />
              </button>

              {open && (
                <div
                  className={`absolute left-0 right-0 z-40 max-h-[70vh] overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-2 shadow-xl sm:w-80 dark:border-zinc-800 dark:bg-zinc-950 ${
                    openUpward ? "bottom-full mb-2" : "mt-2"
                  } ${alignRight ? "sm:left-auto sm:right-0" : ""}`}
                  id={`download-menu-${platform.id}`}
                  role="menu"
                >
                  {platform.assets.map((asset) => {
                    const noReleaseForChannel =
                      !loading && !error && channelReleases.length === 0;
                    const resolved = resolveAssetForRelease(
                      asset,
                      selectedRelease,
                      version,
                      channel
                    );
                    const formattedSize = formatAssetSizeFr(resolved.size);

                    if (
                      noReleaseForChannel ||
                      !resolved.available ||
                      !resolved.url
                    ) {
                      return (
                        <div
                          aria-disabled="true"
                          className="flex cursor-not-allowed items-start gap-3 rounded-xl px-3 py-2.5 opacity-55"
                          key={asset.id}
                          role="menuitem"
                          tabIndex={-1}
                          title={
                            noReleaseForChannel
                              ? `Aucune release ${channel === "beta" ? "bêta" : "stable"} publiée`
                              : `${asset.fileName} indisponible dans cette release`
                          }
                        >
                          <Download
                            aria-hidden="true"
                            className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                          />
                          <span className="flex min-w-0 flex-col">
                            <span className="text-sm font-semibold text-slate-900">
                              {asset.label}
                            </span>
                            <span className="text-xs text-slate-500">
                              {noReleaseForChannel
                                ? "Aucune release pour ce canal"
                                : "Indisponible dans cette release"}
                            </span>
                          </span>
                        </div>
                      );
                    }

                    return (
                      <a
                        className="flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-slate-100"
                        href={resolved.url}
                        key={asset.id}
                        rel="noreferrer"
                        role="menuitem"
                        target="_blank"
                        title={resolved.fileName}
                      >
                        <Download
                          aria-hidden="true"
                          className="mt-0.5 h-4 w-4 shrink-0 text-zinc-900"
                        />
                        <span className="flex min-w-0 flex-col">
                          <span className="text-sm font-semibold text-slate-900">
                            {asset.label}
                          </span>
                          <span className="text-xs text-slate-500">
                            {formattedSize
                              ? `${asset.note} · ${formattedSize}`
                              : asset.note}
                          </span>
                          <span className="truncate font-mono text-[11px] text-slate-400">
                            {resolved.fileName}
                          </span>
                        </span>
                        <ExternalLink
                          aria-hidden="true"
                          className="ml-auto mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400"
                        />
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <CliInstallSection />

      <p className="text-center text-sm text-slate-500">
        Les fichiers sont publiés sur{" "}
        <a
          className="font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-900"
          href={selectedRelease?.htmlUrl ?? RELEASES_PAGE_URL}
          rel="noreferrer"
          target="_blank"
        >
          GitHub Releases
        </a>
        .
      </p>
    </div>
  );
}
