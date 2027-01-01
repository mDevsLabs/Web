import "server-only";

import * as queries from "@/lib/db/queries";

/**
 * Sélectionne le client de lecture SQL adapté à la recherche interne.
 */
export function getSearchReadDb() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof queries.getHttpDb === "function") {
    return queries.getHttpDb();
  }
  return queries.getDb();
}
