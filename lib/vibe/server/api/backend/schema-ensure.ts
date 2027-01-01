import { resolveDatabaseUrl } from "@/lib/db/connection-string";

/**
 * Retourne `false` pendant la phase de build Next.js ou lorsqu'aucune URL
 * PostgreSQL valide n'est configurée, afin que les initialisations paresseuses
 * (`ensure*`) soient ignorées silencieusement sans bruit dans les logs.
 */
export function canRunLazySchemaEnsure(): boolean {
  if (
    typeof process !== "undefined" &&
    process.env?.NEXT_PHASE === "phase-production-build"
  ) {
    return false;
  }
  if (typeof process !== "undefined" && process.env?.VITEST) {
    return true;
  }
  return Boolean(resolveDatabaseUrl());
}
