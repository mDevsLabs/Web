import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { PLUGIN_MANIFEST_LIST } from "./catalog";
import type { PluginManifest } from "./types";

/**
 * Retourne le catalogue public des plugins sous directive `"use cache"`
 * (profil `hours`, étiquette `plugins`), afin d'éviter toute reconstruction
 * inutile tout en permettant une invalidation ciblée via `/api/admin/cache/revalidate`.
 */
export async function getCachedPluginManifests(): Promise<PluginManifest[]> {
  "use cache";
  if (!process.env.VITEST) {
    cacheLife("hours");
    cacheTag("plugins");
  }
  return PLUGIN_MANIFEST_LIST;
}
