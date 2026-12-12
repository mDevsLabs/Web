// Bornes du volume d'export des journaux MCP.
//
// La route et la requête doivent appliquer la même règle : la route refuse une
// saisie douteuse (`400`) au lieu de laisser `NaN`, `1.5` ou `-1` filer jusqu'à
// Drizzle, et `lib/db/queries/mcp.ts` renormalise en défense en profondeur au
// cas où un autre appelant oublierait la validation.

/** Volume servi quand `limit` est absent. */
export const MCP_LOG_EXPORT_LIMIT_DEFAULT = 100;

/** Plafond dur de l'export : au-delà, la ligne de journal n'a plus d'intérêt. */
export const MCP_LOG_EXPORT_LIMIT_MAX = 500;

export type McpLogExportLimit =
  | { ok: true; limit: number }
  | { ok: false; reason: string };

/**
 * Analyse stricte du paramètre `limit` d'une requête d'export.
 *
 * Seule une suite de chiffres est acceptée : `""`, `"abc"`, `"1.5"`, `"-1"` et
 * `"0"` sont refusés. Une valeur au-delà du plafond est ramenée à celui-ci —
 * demander « tout » reste une demande légitime, la borne est documentée.
 */
export function parseMcpLogExportLimit(raw: string | null): McpLogExportLimit {
  if (raw === null) {
    return { limit: MCP_LOG_EXPORT_LIMIT_DEFAULT, ok: true };
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      reason: `Le paramètre « limit » doit être un entier positif entre 1 et ${MCP_LOG_EXPORT_LIMIT_MAX}.`,
    };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 1) {
    return {
      ok: false,
      reason: "Le paramètre « limit » doit être supérieur ou égal à 1.",
    };
  }
  return {
    limit: Math.min(Math.trunc(value), MCP_LOG_EXPORT_LIMIT_MAX),
    ok: true,
  };
}

/**
 * Normalisation de défense en profondeur côté requête : jamais `NaN`, jamais
 * zéro, jamais négatif, jamais au-delà du plafond.
 */
export function normalizeMcpLogExportLimit(limit: unknown): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return MCP_LOG_EXPORT_LIMIT_DEFAULT;
  }
  return Math.max(1, Math.min(Math.trunc(limit), MCP_LOG_EXPORT_LIMIT_MAX));
}
