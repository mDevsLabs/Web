/**
 * Frontière d'identité transitoire.
 *
 * Les tables historiques (`Chat`, `Project`, `cloud_files`,
 * `mprojects_api_keys`, `user_quota_boosts`, …) contiennent dans leur colonne
 * `userId`/`user_id` tantôt l'ID canonique, tantôt l'e-mail, tantôt le
 * pseudonyme. Cette confusion a deux conséquences : un pseudonyme purement
 * numérique (`"42"`) se confond avec un ID, et une adresse e-mail recyclée
 * rouvre les données de l'ancien titulaire.
 *
 * Invariant : **l'écriture n'accepte que `users.id`**. La tolérance en lecture
 * (e-mail / pseudonyme) est transitoire et ne s'active que si l'exploitant pose
 * explicitement `CHAT_OWNER_LEGACY_MATCH=true`, le temps de la migration
 * canonique (`scripts/migrate-chat-owner-canonical.ts`).
 *
 * Invariant de base (documenté dans `AGENTS.md`) : `users.email` et
 * `users.username` doivent être uniques sans tenir compte de la casse
 * (`UNIQUE (lower(email))`, `UNIQUE (lower(username))`).
 */

import "server-only";

import * as connection from "@/lib/db/queries/connection";
import { legacyIdentityMatchEnabled } from "./legacy-identity";

export { legacyIdentityMatchEnabled } from "./legacy-identity";

/**
 * Pseudonyme valide : 2 à 30 caractères, minuscules/chiffres/underscore, et
 * au moins une lettre ou un underscore. Un pseudonyme purement numérique est
 * refusé : il se confondrait avec un ID dans les colonnes polymorphes.
 */
export const USERNAME_PATTERN = /^(?=.*[a-z_])[a-z0-9_]{2,30}$/;
export const NUMERIC_USERNAME_PATTERN = /^[0-9]+$/;

export function isValidUsername(value: string): boolean {
  return USERNAME_PATTERN.test(value);
}

/** Requête d'audit : comptes dont le pseudonyme est purement numérique. */
export const NUMERIC_USERNAME_AUDIT_SQL = `
  SELECT id::text AS id, username, email
  FROM users
  WHERE username ~ '^[0-9]+$'
  ORDER BY id
`;

export type CanonicalIdentity = {
  email: string | null;
  id: string;
  username: string | null;
};

export type IdentityCandidates = {
  email?: string | null;
  userId: string;
  username?: string | null;
};

/**
 * Variantes acceptables en LECTURE. Sans le drapeau legacy, seule l'identité
 * canonique est renvoyée — y compris quand l'appelant fournit un e-mail.
 */
export function readIdentityCandidates(params: IdentityCandidates): string[] {
  const candidates = new Set<string>();
  if (params.userId) {
    candidates.add(params.userId);
  }
  if (legacyIdentityMatchEnabled()) {
    if (params.email) {
      candidates.add(params.email);
    }
    if (params.username) {
      candidates.add(params.username);
    }
  }
  return [...candidates].filter(Boolean);
}

/**
 * Résout une identité brute vers `users.id`. L'ID exact gagne toujours ; les
 * correspondances e-mail/pseudonyme ne sont tentées que sous le drapeau
 * legacy, avec un `ORDER BY` déterministe (la correspondance exacte d'abord).
 */
export async function resolveCanonicalIdentity(
  rawIdentifier: string
): Promise<CanonicalIdentity | null> {
  const identifier = String(rawIdentifier || "").trim();
  if (!identifier) {
    return null;
  }
  try {
    const legacy = legacyIdentityMatchEnabled();
    const query = legacy
      ? `SELECT id::text AS id, email, username
         FROM users
         WHERE id::text = $1::text
            OR (email IS NOT NULL AND lower(email) = lower($1::text))
            OR (username IS NOT NULL AND lower(username) = lower($1::text))
         ORDER BY (id::text = $1::text) DESC, id
         LIMIT 1`
      : `SELECT id::text AS id, email, username
         FROM users
         WHERE id::text = $1::text
         ORDER BY id
         LIMIT 1`;
    const hasDbUrl = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    if (hasDbUrl && typeof connection.getHttpSql === "function") {
      const httpSql = connection.getHttpSql();
      const rows = (await httpSql.query(query, [
        identifier,
      ])) as CanonicalIdentity[];
      return rows[0] ?? null;
    }
    await connection.dbReady();
    const sql = connection.getRawClient();
    if (!sql) {
      return null;
    }
    const rows = (await sql.unsafe(query, [identifier])) as CanonicalIdentity[];
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Variantes de LECTURE résolues depuis la table `users`. En mode strict, seul
 * l'ID canonique est conservé : c'est le seul identifiant immuable.
 */
export async function resolveReadIdentityVariants(
  params: IdentityCandidates
): Promise<string[]> {
  const variants = new Set<string>(readIdentityCandidates(params));
  if (!legacyIdentityMatchEnabled()) {
    return [...variants];
  }
  const identity = await resolveCanonicalIdentity(params.userId);
  if (identity) {
    for (const value of [identity.id, identity.email, identity.username]) {
      if (value) {
        variants.add(value);
      }
    }
  }
  return [...variants].filter(Boolean);
}

/**
 * Résout l'identifiant canonique `users.id` exclusivement par adresse e-mail
 * normalisée (`lower(email)`), sans aucune correspondance polymorphe sur
 * `users.id` ni `users.username`.
 */
export async function resolveCanonicalUserIdByEmail(
  email: string | null | undefined
): Promise<string | null> {
  const normalized = email?.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) {
    return null;
  }
  try {
    const query = `SELECT id::text AS id
       FROM users
       WHERE email IS NOT NULL AND LOWER(email) = LOWER($1::text)
       ORDER BY id
       LIMIT 1`;
    const hasDbUrl = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    if (hasDbUrl && typeof connection.getHttpSql === "function") {
      const httpSql = connection.getHttpSql();
      const rows = (await httpSql.query(query, [normalized])) as Array<{
        id: string | null;
      }>;
      return rows[0]?.id ?? null;
    }
    await connection.dbReady();
    const sql = connection.getRawClient();
    if (!sql) {
      return null;
    }
    const rows = (await sql.unsafe(query, [normalized])) as Array<{
      id: string | null;
    }>;
    return rows[0]?.id ?? null;
  } catch {
    return null;
  }
}
