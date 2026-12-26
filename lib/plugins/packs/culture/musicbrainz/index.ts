import { tool } from "ai";
import { z } from "zod";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

const BASE = "https://musicbrainz.org/ws/2";
const headers = {
  Accept: "application/json",
  "User-Agent": "mAI-Web/1.0 (https://m-ai.fr)",
};
const attribution =
  "Données MusicBrainz (CC0 / domaine public). Citer MusicBrainz comme source.";

export const searchMusicArtists = tool({
  description: "Recherche des artistes et groupes dans la base MusicBrainz.",
  execute: async ({ limit, query }) => {
    const url = new URL(`${BASE}/artist/`);
    url.searchParams.set("query", query);
    url.searchParams.set("fmt", "json");
    url.searchParams.set("limit", String(limit));
    const res = await fetchPublicJson<{
      artists?: Record<string, unknown>[];
    }>(url.href, headers);
    if (!res.ok) return { error: res.error };
    const artists = (res.data.artists ?? []).slice(0, limit).map((a) => ({
      country: a.country ?? null,
      disambiguation: truncateText(a.disambiguation, 200) || null,
      id: a.id,
      lifeSpan: a["life-span"] ?? null,
      name: truncateText(a.name, 160),
      score: a.score ?? null,
      tags: Array.isArray(a.tags)
        ? a.tags
            .slice(0, 6)
            .map((t) => (t as { name?: string }).name)
            .filter(Boolean)
        : [],
      type: a.type ?? null,
      url: `https://musicbrainz.org/artist/${String(a.id ?? "")}`,
    }));
    return {
      artists,
      attribution,
      source: sourceRef(url.href, "MusicBrainz — artistes"),
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(15).default(6),
    query: z.string().trim().min(1).max(120),
  }),
});

export const searchMusicReleases = tool({
  description: "Recherche des albums et sorties musicales sur MusicBrainz.",
  execute: async ({ limit, query }) => {
    const url = new URL(`${BASE}/release/`);
    url.searchParams.set("query", query);
    url.searchParams.set("fmt", "json");
    url.searchParams.set("limit", String(limit));
    const res = await fetchPublicJson<{
      releases?: Record<string, unknown>[];
    }>(url.href, headers);
    if (!res.ok) return { error: res.error };
    const releases = (res.data.releases ?? []).slice(0, limit).map((r) => {
      const credits = Array.isArray(r["artist-credit"])
        ? (r["artist-credit"] as Array<{ name?: string }>)
            .map((c) => c.name)
            .filter(Boolean)
            .join(", ")
        : "";
      return {
        artist: truncateText(credits, 160) || null,
        country: r.country ?? null,
        date: r.date ?? null,
        id: r.id,
        status: r.status ?? null,
        title: truncateText(r.title, 180),
        trackCount: r["track-count"] ?? null,
        url: `https://musicbrainz.org/release/${String(r.id ?? "")}`,
      };
    });
    return {
      attribution,
      releases,
      source: sourceRef(url.href, "MusicBrainz — albums"),
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(15).default(6),
    query: z.string().trim().min(1).max(120),
  }),
});

export const searchMusicRecordings = tool({
  description:
    "Recherche des morceaux et enregistrements musicaux sur MusicBrainz.",
  execute: async ({ limit, query }) => {
    const url = new URL(`${BASE}/recording/`);
    url.searchParams.set("query", query);
    url.searchParams.set("fmt", "json");
    url.searchParams.set("limit", String(limit));
    const res = await fetchPublicJson<{
      recordings?: Record<string, unknown>[];
    }>(url.href, headers);
    if (!res.ok) return { error: res.error };
    const recordings = (res.data.recordings ?? []).slice(0, limit).map((r) => {
      const credits = Array.isArray(r["artist-credit"])
        ? (r["artist-credit"] as Array<{ name?: string }>)
            .map((c) => c.name)
            .filter(Boolean)
            .join(", ")
        : "";
      const lengthMs = typeof r.length === "number" ? r.length : null;
      return {
        artist: truncateText(credits, 160) || null,
        durationSeconds: lengthMs ? Math.round(lengthMs / 1000) : null,
        firstReleaseDate: r["first-release-date"] ?? null,
        id: r.id,
        title: truncateText(r.title, 180),
        url: `https://musicbrainz.org/recording/${String(r.id ?? "")}`,
      };
    });
    return {
      attribution,
      recordings,
      source: sourceRef(url.href, "MusicBrainz — enregistrements"),
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(15).default(6),
    query: z.string().trim().min(1).max(120),
  }),
});

export const musicbrainzPlugin: PluginDefinition = {
  createTools: () => ({
    searchMusicArtists,
    searchMusicRecordings,
    searchMusicReleases,
  }),
  manifest: manifest as PluginManifest,
};
