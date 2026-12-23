/**
 * Feature flags centralisés pour le pont unique CLI ↔ mAI Web.
 *
 * Module pur (ni `server-only`, ni `use client`) : le serveur lit
 * l'environnement et expose le résultat sur `/api/features`. Aucun composant
 * client ne lit `process.env` directement.
 *
 * Le contrôle à distance (`cli.remoteControl`) et la vue quasi directe
 * (`cli.remoteLiveView`) sont actifs par défaut et restent désactivables par
 * variable d'environnement (`FEATURE_CLI_REMOTE_CONTROL=false`) en coupe-circuit.
 * Les gardes serveur (forfait payant, racines autorisées, signatures HMAC)
 * restent systématiquement appliquées.
 */

export const CLI_BRIDGE_FLAG_KEYS = [
  "cli.may",
  "cli.plugins",
  "cli.devices",
  "cli.remoteControl",
  "cli.remoteLiveView",
] as const;

export type CliBridgeFlagKey = (typeof CLI_BRIDGE_FLAG_KEYS)[number];

export type CliBridgeFlags = Record<CliBridgeFlagKey, boolean>;

export const CLI_BRIDGE_FLAG_ENV: Record<CliBridgeFlagKey, string> = {
  "cli.devices": "FEATURE_CLI_DEVICES",
  "cli.may": "FEATURE_CLI_MAY",
  "cli.plugins": "FEATURE_CLI_PLUGINS",
  "cli.remoteControl": "FEATURE_CLI_REMOTE_CONTROL",
  "cli.remoteLiveView": "FEATURE_CLI_REMOTE_LIVE_VIEW",
};

export const CLI_BRIDGE_FLAG_JSON_ENV = "MAI_FEATURE_FLAGS";

export const DEFAULT_CLI_BRIDGE_FLAGS: CliBridgeFlags = {
  "cli.devices": true,
  "cli.may": true,
  "cli.plugins": true,
  "cli.remoteControl": true,
  "cli.remoteLiveView": true,
};

function parseFlagBool(value: unknown): boolean | null {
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

export function resolveCliBridgeFlags(
  env: Record<string, string | undefined> = {}
): CliBridgeFlags {
  const flags: CliBridgeFlags = { ...DEFAULT_CLI_BRIDGE_FLAGS };

  for (const key of CLI_BRIDGE_FLAG_KEYS) {
    const parsed = parseFlagBool(env[CLI_BRIDGE_FLAG_ENV[key]]);
    if (parsed !== null) {
      flags[key] = parsed;
    }
  }

  const rawJson = env[CLI_BRIDGE_FLAG_JSON_ENV];
  if (rawJson) {
    try {
      const parsedJson: unknown = JSON.parse(rawJson);
      if (parsedJson && typeof parsedJson === "object") {
        for (const key of CLI_BRIDGE_FLAG_KEYS) {
          const parsed = parseFlagBool(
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

  // La vue quasi directe ne peut pas être active sans le contrôle à distance.
  if (!flags["cli.remoteControl"]) {
    flags["cli.remoteLiveView"] = false;
  }

  return flags;
}

export function getCliBridgeFlags(): CliBridgeFlags {
  return resolveCliBridgeFlags(
    typeof process === "undefined"
      ? {}
      : (process.env as Record<string, string | undefined>)
  );
}
