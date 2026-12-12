/**
 * Réservation atomique du quota API hebdomadaire.
 *
 * Le quota est global au COMPTE (somme de request_count de toutes ses clés).
 * Le contrôle et le débit partagent donc une seule décision transactionnelle :
 * la réservation incrémente une clé du compte avant l'appel fournisseur, sous
 * verrou consultatif PostgreSQL. Deux requêtes simultanées ne peuvent plus
 * lire le même `used=9` puis dépasser une limite de 10.
 *
 * La période est hebdomadaire (lundi 00:00 UTC). Le marqueur `usage_period_start`
 * est nécessaire : sans lui, `request_count` resterait cumulatif et un compte
 * n'atteindrait jamais sa limite. La remise à zéro et la réservation sont dans
 * la même transaction, sinon un tick concurrent pourrait réinitialiser un
 * compteur qui vient d'être débité.
 *
 * En cas d'échec du handler, `releaseApiRequestQuota` rend la place réservée.
 * La libération est bornée (GREATEST 0) et appelée une seule fois par requête.
 *
 * Module sans import Deno : testable avec un double de SqlClient.
 */

import type { SqlClient } from "./openrouter-models.ts";

export type ApiQuotaReservation =
  | {
      limit: number;
      remaining: number;
      reserved: true;
      used: number;
    }
  | {
      limit: number;
      reason: "account" | "key";
      remaining: 0;
      reserved: false;
      used: number;
    };

export type ReserveApiQuotaParams = {
  apiKey: string;
  /** Coût en requêtes API de l'opération (1 par défaut, >1 pour une image). */
  cost?: number;
  limit: number;
  userId: string;
  weekStartStr: string;
};

type SqlWithTransaction = SqlClient & {
  transaction?: (queries: unknown[]) => Promise<unknown[]>;
};

type ReservationRow = {
  new_key_count: number | string | null;
  status: "account" | "key" | "reserved" | null;
  used: number | string | null;
};

/**
 * Exécute les trois requêtes dans une seule transaction lorsque le driver le
 * permet. Le verrou consultatif ne protège que dans une transaction : appelé
 * hors transaction, il serait relâché à la fin de la requête qui l'acquiert,
 * avant même la lecture du solde.
 *
 * Le double de test sans `transaction` enchaîne les requêtes : le contrat
 * testé reste le même (ordre verrou → reset → réservation).
 */
async function runAtomically(
  sql: SqlClient,
  queries: unknown[]
): Promise<unknown[]> {
  const transactional = sql as SqlWithTransaction;
  if (typeof transactional.transaction === "function") {
    return await transactional.transaction(queries);
  }
  // Fail-closed : sans transaction, `pg_advisory_xact_lock` est relâché à la fin
  // de l'instruction qui l'acquiert, AVANT la lecture du solde. Poursuivre
  // hors transaction annulait silencieusement le verrou et rouvrait la course
  // entre deux réservations. Seul un double de test explicitement autorisé peut
  // emprunter ce chemin.
  if (process.env.API_QUOTA_ALLOW_NON_TRANSACTIONAL !== "true") {
    throw new Error(
      "Réservation de quota refusée : le driver SQL ne fournit pas de transaction."
    );
  }
  const results: unknown[] = [];
  for (const query of queries) {
    results.push(await query);
  }
  return results;
}

export async function reserveApiRequestQuota(
  sql: SqlClient,
  params: ReserveApiQuotaParams
): Promise<ApiQuotaReservation> {
  const cost = Math.max(1, Math.trunc(params.cost ?? 1));
  const limit = Math.max(0, Math.trunc(params.limit));

  // 1. Verrou consultatif par compte : sérialise les réservations concurrentes.
  const lockQuery = sql`SELECT pg_advisory_xact_lock(hashtextextended(${params.userId}::text, 0))`;

  // 2. Remise à zéro idempotente des clés dont la période est périmée.
  const resetQuery = sql`
    UPDATE mprojects_api_keys
    SET request_count = 0,
        usage_period_start = ${params.weekStartStr}::date
    WHERE user_id = ${params.userId}::text
      AND (
        usage_period_start IS NULL
        OR usage_period_start < ${params.weekStartStr}::date
      )
  `;

  // 3. Contrôle et débit dans la même instruction : la clé n'est incrémentée
  //    que si le plafond du compte et la limite individuelle le permettent.
  const reserveQuery = sql`
    WITH account AS (
      SELECT COALESCE(SUM(request_count), 0)::int AS used
      FROM mprojects_api_keys
      WHERE user_id = ${params.userId}::text
        AND usage_period_start IS NOT NULL
        AND usage_period_start >= ${params.weekStartStr}::date
    ),
    target AS (
      SELECT api_key,
             CASE
               WHEN usage_period_start >= ${params.weekStartStr}::date
                 THEN request_count
               ELSE 0
             END AS key_used,
             max_limit,
             is_active
      FROM mprojects_api_keys
      WHERE api_key = ${params.apiKey}::text
        AND user_id = ${params.userId}::text
      LIMIT 1
    ),
    state AS (
      SELECT a.used,
             t.api_key,
             CASE
               WHEN t.api_key IS NULL OR t.is_active IS FALSE THEN 'key'
               WHEN t.max_limit IS NOT NULL
                 AND t.key_used + ${cost}::int > t.max_limit THEN 'key'
               WHEN a.used + ${cost}::int > ${limit}::int THEN 'account'
               ELSE 'reserved'
             END AS status
      FROM account a
      LEFT JOIN target t ON TRUE
    ),
    inc AS (
      UPDATE mprojects_api_keys k
      SET request_count = k.request_count + ${cost}::int,
          last_used_at = NOW()
      FROM state s
      WHERE s.status = 'reserved'
        AND k.api_key = s.api_key
      RETURNING k.request_count AS new_key_count
    )
    SELECT s.status,
           s.used,
           (SELECT new_key_count FROM inc) AS new_key_count
    FROM state s
  `;

  const results = await runAtomically(sql, [
    lockQuery,
    resetQuery,
    reserveQuery,
  ]);
  const rows = (results[2] ?? []) as ReservationRow[];
  const row = rows[0];
  const usedBefore = Math.max(0, Number(row?.used ?? 0));
  const status = row?.status ?? "account";
  // Une clé disparue entre le contrôle et le débit renvoie `reserved` sans
  // ligne incrémentée : ne jamais compter une place qui n'a pas été prise.
  const debited =
    row?.new_key_count !== null && row?.new_key_count !== undefined;

  if (status === "reserved" && debited) {
    const usedAfter = usedBefore + cost;
    return {
      limit,
      remaining: Math.max(0, limit - usedAfter),
      reserved: true,
      used: usedAfter,
    };
  }

  return {
    limit,
    reason: status === "account" ? "account" : "key",
    remaining: 0,
    reserved: false,
    used: usedBefore,
  };
}

export async function releaseApiRequestQuota(
  sql: SqlClient,
  apiKey: string,
  cost = 1,
  periodStart?: string
): Promise<void> {
  const amount = Math.max(1, Math.trunc(cost));
  // La période de réservation est indispensable : sans elle, une libération
  // arrivée après le reset hebdomadaire créditait la semaine SUIVANTE (jusqu'à
  // `cost` requêtes gratuites à cheval sur deux périodes). GREATEST empêche en
  // outre un compteur négatif si la ligne a été remise à zéro entre-temps.
  if (periodStart) {
    await sql`
      UPDATE mprojects_api_keys
      SET request_count = GREATEST(request_count - ${amount}::int, 0)
      WHERE api_key = ${apiKey}::text
        AND usage_period_start = ${periodStart}::date
    `;
    return;
  }
  await sql`
    UPDATE mprojects_api_keys
    SET request_count = GREATEST(request_count - ${amount}::int, 0)
    WHERE api_key = ${apiKey}::text
  `;
}

/**
 * Décide si la place réservée doit être rendue après le handler.
 *
 * Un succès (200, 201, 204, …) consomme la place. Seul un échec — exception
 * ou statut >= 400 — est remboursé, sauf si le handler a lui-même débité le
 * coût complet (images).
 */
export function shouldReleaseQuota(params: {
  handlerDebited: boolean;
  handlerError: unknown;
  status: number;
}): boolean {
  return (
    Boolean(params.handlerError) ||
    params.status >= 400 ||
    params.handlerDebited
  );
}

export type ApiQuotaGateResult =
  | {
      status: "reserved";
      limit: number;
      remaining: number;
      used: number;
    }
  | {
      status: "account_exhausted";
      limit: number;
      used: number;
    }
  | {
      status: "key_exhausted";
      limit: number;
      used: number;
    }
  | {
      status: "unavailable";
      error: unknown;
    };

/**
 * Porte de quota appelée par le middleware AVANT le handler.
 * Une indisponibilité de l'autorité ne laisse jamais passer : elle se traduit
 * par `unavailable`, que l'appelant doit convertir en 503 explicite.
 */
export async function reserveApiQuotaOrRefuse(
  sql: SqlClient,
  params: ReserveApiQuotaParams
): Promise<ApiQuotaGateResult> {
  try {
    const reservation = await reserveApiRequestQuota(sql, params);
    if (reservation.reserved) {
      return {
        limit: reservation.limit,
        remaining: reservation.remaining,
        status: "reserved",
        used: reservation.used,
      };
    }
    return {
      limit: reservation.limit,
      status:
        reservation.reason === "key" ? "key_exhausted" : "account_exhausted",
      used: reservation.used,
    };
  } catch (error) {
    return { error, status: "unavailable" };
  }
}
