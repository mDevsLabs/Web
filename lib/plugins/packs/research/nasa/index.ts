import { tool } from "ai";
import { z } from "zod";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

const headers = { Accept: "application/json", "User-Agent": "mAI-Web/1.0" };
const attribution = "Données publiques NASA (domaine public).";

export const searchNasaLibrary = tool({
  description:
    "Recherche des images, missions et archives spatiales dans la médiathèque ouverte de la NASA.",
  execute: async ({ limit, mediaType, query }) => {
    const url = new URL("https://images-api.nasa.gov/search");
    url.searchParams.set("q", query);
    if (mediaType) {
      url.searchParams.set("media_type", mediaType);
    }
    const res = await fetchPublicJson<{
      collection?: {
        items?: Array<{
          data?: Record<string, unknown>[];
          links?: Array<{ href?: string; rel?: string }>;
        }>;
      };
    }>(url.href, headers);
    if (!res.ok) return { error: res.error };

    const items = (res.data.collection?.items ?? [])
      .slice(0, limit)
      .map((entry) => {
        const meta = entry.data?.[0] ?? {};
        const preview = entry.links?.find((l) => l.rel === "preview")?.href;
        return {
          center: meta.center ?? null,
          dateCreated: meta.date_created ?? null,
          description: truncateText(meta.description, 500) || null,
          mediaType: meta.media_type ?? null,
          nasaId: meta.nasa_id ?? null,
          previewUrl: preview ?? null,
          title: truncateText(meta.title, 180),
        };
      });
    return {
      attribution,
      items,
      source: sourceRef(url.href, "NASA Image and Video Library"),
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(12).default(6),
    mediaType: z.enum(["image", "video", "audio"]).optional(),
    query: z.string().trim().min(2).max(120),
  }),
});

export const getNasaApod = tool({
  description:
    "Récupère l'image astronomique du jour (APOD) de la NASA pour aujourd'hui ou une date précise.",
  execute: async ({ date }) => {
    const url = new URL("https://api.nasa.gov/planetary/apod");
    url.searchParams.set("api_key", "DEMO_KEY");
    if (date) {
      url.searchParams.set("date", date);
    }
    const res = await fetchPublicJson<Record<string, unknown>>(
      url.href,
      headers
    );
    if (!res.ok) return { error: res.error };
    return {
      attribution,
      copyright: res.data.copyright ?? null,
      date: res.data.date ?? null,
      explanation: truncateText(res.data.explanation, 1500),
      mediaType: res.data.media_type ?? null,
      source: sourceRef(
        "https://apod.nasa.gov/apod/astropix.html",
        "NASA APOD"
      ),
      title: truncateText(res.data.title, 200),
      url: res.data.url ?? null,
    };
  },
  inputSchema: z.object({
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Format AAAA-MM-JJ requis.")
      .optional(),
  }),
});

export const nasaPlugin: PluginDefinition = {
  createTools: () => ({
    getNasaApod,
    searchNasaLibrary,
  }),
  manifest: manifest as PluginManifest,
};
