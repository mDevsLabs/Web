/**
 * Feature flags centralisés pour Deep Research et les Connecteurs Plugins.
 *
 * Module volontairement pur (ni `server-only`, ni `use client`) : le serveur
 * lit l'environnement et expose le résultat sur `GET /api/features`. Aucun
 * composant client ne lit `process.env` directement.
 *
 * Tous les connecteurs officiels (`connectors.*`, hors `connectors.syncCron`)
 * sont toujours actifs (`true`) sans aucune variable `FEATURE_CONNECTOR_*` à
 * configurer dans `.env` ou Vercel. Seuls `connectors.syncCron` (économie CU
 * Neon), `customApps.runtime` et `deepResearch.enabled` restent pilotables par
 * l'environnement.
 */

export const CONNECTOR_RESEARCH_FLAG_KEYS = [
  "deepResearch.enabled",
  "connectors.v2",
  "connectors.canva",
  "connectors.cloudflare",
  "connectors.discord",
  "connectors.github",
  "connectors.google",
  "connectors.huggingface",
  "connectors.linear",
  "connectors.notion",
  "connectors.supabase",
  "connectors.todoist",
  "connectors.vercel",
  "connectors.syncCron",
  "customApps.runtime",
] as const;

export type ConnectorResearchFlagKey =
  (typeof CONNECTOR_RESEARCH_FLAG_KEYS)[number];

export type ConnectorResearchFlags = Record<ConnectorResearchFlagKey, boolean>;

const ALWAYS_ON_CONNECTOR_KEYS: ReadonlySet<ConnectorResearchFlagKey> = new Set(
  [
    "connectors.v2",
    "connectors.canva",
    "connectors.cloudflare",
    "connectors.discord",
    "connectors.github",
    "connectors.google",
    "connectors.huggingface",
    "connectors.linear",
    "connectors.notion",
    "connectors.supabase",
    "connectors.todoist",
    "connectors.vercel",
  ]
);

export const CONNECTOR_RESEARCH_FLAG_ENV: Record<
  ConnectorResearchFlagKey,
  string
> = {
  "connectors.canva": "FEATURE_CONNECTOR_CANVA",
  "connectors.cloudflare": "FEATURE_CONNECTOR_CLOUDFLARE",
  "connectors.discord": "FEATURE_CONNECTOR_DISCORD",
  "connectors.github": "FEATURE_CONNECTOR_GITHUB",
  "connectors.google": "FEATURE_CONNECTOR_GOOGLE",
  "connectors.huggingface": "FEATURE_CONNECTOR_HUGGINGFACE",
  "connectors.linear": "FEATURE_CONNECTOR_LINEAR",
  "connectors.notion": "FEATURE_CONNECTOR_NOTION",
  "connectors.supabase": "FEATURE_CONNECTOR_SUPABASE",
  "connectors.syncCron": "FEATURE_CONNECTOR_SYNC_CRON",
  "connectors.todoist": "FEATURE_CONNECTOR_TODOIST",
  "connectors.v2": "FEATURE_CONNECTORS_V2",
  "connectors.vercel": "FEATURE_CONNECTOR_VERCEL",
  "customApps.runtime": "FEATURE_CUSTOM_APPS_RUNTIME",
  "deepResearch.enabled": "FEATURE_DEEP_RESEARCH",
};

export const CONNECTOR_RESEARCH_FLAG_JSON_ENV = "MAI_FEATURE_FLAGS";

export const DEFAULT_CONNECTOR_RESEARCH_FLAGS: ConnectorResearchFlags = {
  "connectors.canva": true,
  "connectors.cloudflare": true,
  "connectors.discord": true,
  "connectors.github": true,
  "connectors.google": true,
  "connectors.huggingface": true,
  "connectors.linear": true,
  "connectors.notion": true,
  "connectors.supabase": true,
  "connectors.syncCron": false,
  "connectors.todoist": true,
  "connectors.v2": true,
  "connectors.vercel": true,
  "customApps.runtime": true,
  "deepResearch.enabled": true,
};

export function parseFeatureFlagValue(value: unknown): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on", "actif", "activé"].includes(normalized)) {
    return true;
  }
  if (
    ["0", "false", "no", "off", "inactif", "désactivé"].includes(normalized)
  ) {
    return false;
  }
  return null;
}

export function resolveConnectorResearchFlags(
  env: Record<string, string | undefined> = {}
): ConnectorResearchFlags {
  const flags: ConnectorResearchFlags = {
    ...DEFAULT_CONNECTOR_RESEARCH_FLAGS,
  };

  for (const key of CONNECTOR_RESEARCH_FLAG_KEYS) {
    if (ALWAYS_ON_CONNECTOR_KEYS.has(key)) {
      flags[key] = true;
      continue;
    }
    const parsed = parseFeatureFlagValue(env[CONNECTOR_RESEARCH_FLAG_ENV[key]]);
    if (parsed !== null) {
      flags[key] = parsed;
    }
  }

  const rawJson = env[CONNECTOR_RESEARCH_FLAG_JSON_ENV];
  if (rawJson) {
    try {
      const parsedJson: unknown = JSON.parse(rawJson);
      if (parsedJson && typeof parsedJson === "object") {
        for (const key of CONNECTOR_RESEARCH_FLAG_KEYS) {
          if (ALWAYS_ON_CONNECTOR_KEYS.has(key)) {
            flags[key] = true;
            continue;
          }
          const parsed = parseFeatureFlagValue(
            (parsedJson as Record<string, unknown>)[key]
          );
          if (parsed !== null) {
            flags[key] = parsed;
          }
        }
      }
    } catch {
      // JSON invalide : on conserve les valeurs par défaut sûres.
    }
  }

  return flags;
}

export function getConnectorResearchFlags(): ConnectorResearchFlags {
  return resolveConnectorResearchFlags(
    typeof process === "undefined"
      ? {}
      : (process.env as Record<string, string | undefined>)
  );
}

export function isConnectorEnabled(
  _provider: string,
  _flags: ConnectorResearchFlags = getConnectorResearchFlags()
): boolean {
  return true;
}

export function isDeepResearchEnabled(
  flags: ConnectorResearchFlags = getConnectorResearchFlags()
): boolean {
  return flags["deepResearch.enabled"];
}
