import { sql, type SQL } from "drizzle-orm";

/**
 * Verrou consultatif transactionnel, dérivé de `(scope, userId)`.
 *
 * Pourquoi ce module : les quotas « compter puis créer » (bots, pages,
 * mémoires, plugins) lisaient un `COUNT(*)` puis inséraient dans deux requêtes
 * distinctes. Deux requêtes concurrentes voyaient le même compte et
 * dépassaient le plafond. Le verrou est libéré au commit ou au rollback : un
 * échec ne bloquante jamais la portée, et `hashtext` évite d'inventer un
 * registre d'identifiants.
 *
 * Le préfixe `scope` sépare les familles de quotas : un utilisateur qui a
 * atteint son quota de pages ne doit pas retarder la création d'un bot.
 */
export type AdvisoryLockRunner = {
  execute: (query: SQL) => Promise<unknown>;
};

export async function acquireUserScopeLock(
  runner: AdvisoryLockRunner,
  scope: string,
  userId: string
): Promise<void> {
  await runner.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${`${scope}:${userId}`})::bigint)`
  );
}
