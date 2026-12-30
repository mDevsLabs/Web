import { isNativeToolId } from "@/lib/ai/tools/ids";
import {
  PLUGIN_CATALOG_VERSION,
  PLUGIN_CATEGORIES,
  PLUGIN_MANIFESTS,
} from "../catalog.generated";
import type { PluginToolEffect } from "./tool-effect";
import { toolEffect } from "./tool-effect";
import type {
  PluginCatalogEntry,
  PluginCategory,
  PluginManifest,
} from "./types";

export { PLUGIN_CATALOG_VERSION, PLUGIN_CATEGORIES };

export const PLUGIN_MANIFEST_LIST: PluginManifest[] = [
  ...PLUGIN_MANIFESTS,
].sort((a, b) => a.name.localeCompare(b.name, "fr"));

/**
 * Alias des anciens identifiants de plugins fusionnés vers leur identifiant
 * canonique. Garantit la compatibilité des installations existantes en base,
 * des URL `/tools/plugins/[pluginId]` et des appels API avant/après migration.
 */
export const PLUGIN_ID_ALIASES: Readonly<Record<string, string>> = {
  "air-quality": "meteo",
  arxiv: "recherche-scientifique",
  crossref: "recherche-scientifique",
  eurostat: "statistiques",
  "gitlab-public": "dev-opensource",
  hackernews: "dev-opensource",
  "json-toolbox": "dev-web-toolbox",
  "mobilite-fr": "mobilite-cartes",
  musicbrainz: "culture-oeuvres",
  "open-library": "culture-oeuvres",
  openalex: "recherche-scientifique",
  openstreetmap: "mobilite-cartes",
  pypi: "dev-opensource",
  "semantic-scholar": "recherche-scientifique",
  "stack-exchange": "dev-opensource",
  tvmaze: "culture-oeuvres",
  weather: "meteo",
  "web-toolbox": "dev-web-toolbox",
  wikidata: "wikimedia",
  wikipedia: "wikimedia",
  wiktionary: "wikimedia",
  "world-bank": "statistiques",
};

export function resolvePluginId(pluginId: string): string {
  return PLUGIN_ID_ALIASES[pluginId] ?? pluginId;
}

export function getPluginAliasesFor(canonicalPluginId: string): string[] {
  return Object.entries(PLUGIN_ID_ALIASES)
    .filter(([, target]) => target === canonicalPluginId)
    .map(([alias]) => alias);
}

export function resolveUniquePluginIds(pluginIds: readonly string[]): string[] {
  return [...new Set(pluginIds.map((id) => resolvePluginId(id)))];
}

export const PLUGIN_TOOL_IDS: string[] = PLUGIN_MANIFEST_LIST.flatMap(
  (plugin) => plugin.tools.map((tool) => tool.id)
);

// Ids fournis par un plugin et absents du registre natif : eux seuls peuvent
// être retirés quand le plugin n'est pas installé/activé. Un identifiant
// implémenté nativement n'est jamais filtré, et la validation interdit à un
// plugin de réutiliser un tel identifiant (scripts/validate-plugins.ts).
export const PLUGIN_ONLY_TOOL_IDS: string[] = PLUGIN_TOOL_IDS.filter(
  (toolId) => !isNativeToolId(toolId)
);

const PLUGIN_ONLY_TOOL_ID_SET: ReadonlySet<string> = new Set(
  PLUGIN_ONLY_TOOL_IDS
);

export function isPluginOnlyToolId(toolId: string): boolean {
  return PLUGIN_ONLY_TOOL_ID_SET.has(toolId);
}

/** Identifiants des outils d'un manifeste, triés par effet. */
export function getPluginToolIdsByEffect(
  manifest: PluginManifest,
  effect: PluginToolEffect
): string[] {
  return manifest.tools
    .filter((tool) => toolEffect(manifest, tool) === effect)
    .map((tool) => tool.id);
}

/**
 * Outils de LECTURE des plugins donnés : la seule liste qu'un canal non-Agent
 * (Chat, planification) a le droit d'annoncer au modèle.
 */
export function getReadToolIdsForPluginIds(pluginIds: string[]): string[] {
  const allowed = new Set(resolveUniquePluginIds(pluginIds));
  return PLUGIN_MANIFEST_LIST.filter((plugin) =>
    allowed.has(plugin.id)
  ).flatMap((plugin) => getPluginToolIdsByEffect(plugin, "read"));
}

export function getPluginManifest(
  pluginId: string
): PluginManifest | undefined {
  const canonicalId = resolvePluginId(pluginId);
  return PLUGIN_MANIFEST_LIST.find((p) => p.id === canonicalId);
}

export function getPluginByToolId(toolId: string): PluginManifest | undefined {
  return PLUGIN_MANIFEST_LIST.find((plugin) =>
    plugin.tools.some((tool) => tool.id === toolId)
  );
}

export function isPluginToolId(toolId: string): boolean {
  return PLUGIN_TOOL_IDS.includes(toolId);
}

export function getPluginCategory(
  categoryId: string
): PluginCategory | undefined {
  return PLUGIN_CATEGORIES.find((c) => c.id === categoryId);
}

export function getCategoryLabel(categoryId: string): string {
  return getPluginCategory(categoryId)?.label ?? "Autres";
}

// Recherche utilisée par la page Plugins : nom, description, tags, catégorie
// et nom d'outil.
export function matchesPluginQuery(
  plugin: PluginManifest,
  rawQuery: string
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return true;
  }
  const haystack = [
    plugin.name,
    plugin.description,
    plugin.id,
    ...plugin.tools.flatMap((tool) => [tool.label, tool.description]),
    getCategoryLabel(plugin.category),
    ...plugin.tags,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

export function filterPlugins<T extends PluginManifest>(
  plugins: T[],
  rawQuery: string,
  categoryId: string | null
): T[] {
  return plugins.filter(
    (p) =>
      (!categoryId || p.category === categoryId) &&
      matchesPluginQuery(p, rawQuery)
  );
}

export type PluginInstallationLite = {
  pluginId: string;
  version: string | null;
  isEnabled: boolean;
};

/**
 * Agrège les installations par identifiant canonique (utile tant que d'anciens
 * `pluginId` subsistent avant migration SQL) : un plugin est installé si au
 * moins une ligne existe, activé si au moins une ligne est activée.
 */
export function indexInstallationsByCanonicalId(
  installations: PluginInstallationLite[]
): Map<string, PluginInstallationLite> {
  const byId = new Map<string, PluginInstallationLite>();
  for (const installation of installations) {
    const canonicalId = resolvePluginId(installation.pluginId);
    const existing = byId.get(canonicalId);
    if (!existing) {
      byId.set(canonicalId, { ...installation, pluginId: canonicalId });
      continue;
    }
    byId.set(canonicalId, {
      isEnabled: existing.isEnabled || installation.isEnabled,
      pluginId: canonicalId,
      version: existing.version ?? installation.version,
    });
  }
  return byId;
}

// Fusionne le catalogue statique avec l'état d'installation de l'utilisateur.
export function buildCatalogEntries(
  installations: PluginInstallationLite[]
): PluginCatalogEntry[] {
  const byId = indexInstallationsByCanonicalId(installations);
  return PLUGIN_MANIFEST_LIST.map((manifest) => {
    const installation = byId.get(manifest.id);
    return {
      ...manifest,
      enabled: installation?.isEnabled ?? false,
      installed: Boolean(installation),
      installedVersion: installation ? manifest.version : null,
      updateAvailable: false,
    };
  });
}
