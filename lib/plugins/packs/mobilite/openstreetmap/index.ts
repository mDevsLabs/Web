import { tool } from "ai";
import { z } from "zod";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

const BASE = "https://nominatim.openstreetmap.org";
const headers = {
  Accept: "application/json",
  "Accept-Language": "fr,en;q=0.8",
  "User-Agent": "mAI-Web/1.0 (https://m-ai.fr)",
};
const attribution = "© Contributeurs OpenStreetMap (ODbL).";

export const geocodeOsmPlace = tool({
  description:
    "Recherche un lieu ou une adresse via OpenStreetMap Nominatim et renvoie ses coordonnées GPS.",
  execute: async ({ countryCodes, limit, query }) => {
    const url = new URL(`${BASE}/search`);
    url.searchParams.set("q", query);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("limit", String(limit));
    if (countryCodes) {
      url.searchParams.set("countrycodes", countryCodes.toLowerCase());
    }
    const res = await fetchPublicJson<Record<string, unknown>[]>(
      url.href,
      headers
    );
    if (!res.ok) return { error: res.error };
    const places = res.data.slice(0, limit).map((item) => ({
      address: item.address ?? null,
      category: item.category ?? null,
      displayName: truncateText(item.display_name, 260),
      latitude: Number(item.lat),
      longitude: Number(item.lon),
      osmType: item.osm_type ?? null,
      placeId: item.place_id ?? null,
      type: item.type ?? null,
    }));
    return {
      attribution,
      places,
      source: sourceRef(url.href, "OpenStreetMap Nominatim"),
    };
  },
  inputSchema: z.object({
    countryCodes: z.string().trim().max(24).optional(),
    limit: z.number().int().min(1).max(10).default(5),
    query: z.string().trim().min(2).max(200),
  }),
});

export const reverseGeocodeOsm = tool({
  description:
    "Convertit des coordonnées GPS (latitude, longitude) en adresse lisible via OpenStreetMap.",
  execute: async ({ latitude, longitude }) => {
    const url = new URL(`${BASE}/reverse`);
    url.searchParams.set("lat", String(latitude));
    url.searchParams.set("lon", String(longitude));
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    const res = await fetchPublicJson<Record<string, unknown>>(
      url.href,
      headers
    );
    if (!res.ok) return { error: res.error };
    return {
      address: res.data.address ?? null,
      attribution,
      displayName: truncateText(res.data.display_name, 300),
      latitude,
      longitude,
      source: sourceRef(url.href, "OpenStreetMap Nominatim — reverse"),
    };
  },
  inputSchema: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }),
});

export const openstreetmapPlugin: PluginDefinition = {
  createTools: () => ({
    geocodeOsmPlace,
    reverseGeocodeOsm,
  }),
  manifest: manifest as PluginManifest,
};
