import process from "node:process";

// Types et utilitaires partagés par la synchronisation des catalogues de modèles.

export type JsonObject = Record<string, unknown>;

export function asJsonObject(value: unknown): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

export function readEnv(name: string): string | undefined {
  return process.env[name];
}
