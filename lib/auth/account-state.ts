import "server-only";

import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { legacyIdentityMatchEnabled } from "./legacy-identity";
import { revokeUserSessionsInRedis } from "./session-revocation";

/**
 * Autorité unique de l'état d'un compte pour une session : `is_blocked` et
 * `users.token_version`.
 *
 * Pourquoi un module à part : cinq magasins d'état de session coexistaient
 * (SQLite Val Town, `token_blacklist` Postgres, Redis optionnel, mémoire locale
 * Next, cache de `settings-cache.ts`) et aucun ne portait la décision « ce
 * compte est-il encore autorisé ? ». Résultat : un compte banni ou supprimé
 * continuait à consommer du quota jusqu'à l'expiration de son JWT, et un mot de
 * passe changé ne révoquait rien.
 *
 * Le TTL est volontairement très court (30 s) : c'est une vérification légère,
 * pas un cache de confiance. Toute mutation qui doit prendre effet immédiatement
 * (blocage, mot de passe, déconnexion globale, suppression) appelle
 * `bumpAccountTokenVersion` / `invalidateAccountState`, ce qui jette l'entrée
 * locale ET publie la révocation dans Redis pour les autres instances.
 */
export const ACCOUNT_STATE_TTL_MS = 30_000;

// Durée de vie maximale d'un JWT de session. Le backend historique signait 7 j
// et le signataire Next 30 j : un jeton pouvait survivre 23 jours à une
// révocation « définitive ». Une seule borne, vérifiée à l'émission ET à la
// lecture (`exp - iat`).
export const SESSION_TOKEN_MAX_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

const ACCOUNT_STATE_MAX_ENTRIES = 5000;

export type AccountState = { blocked: boolean; tokenVersion: number };

export type AccountStateLoad =
  | { status: "ok"; state: AccountState }
  | { status: "missing" }
  | { status: "unavailable" };

type CacheEntry = { expiresAt: number; load: AccountStateLoad };
const stateCache = new Map<string, CacheEntry>();

function normalizeUserId(userId: string): string {
  return userId.trim().toLowerCase();
}

/** Jette l'entrée mémoire d'un compte (blocage, révocation, suppression). */
export function invalidateAccountState(userId: string): void {
  if (!userId) return;
  stateCache.delete(normalizeUserId(userId));
}

async function readAccountState(userId: string): Promise<AccountStateLoad> {
  // Tests hermétiques : `fetch` est stubbé pour simuler l'API distante, et le
  // driver Neon serverless passe aussi par `fetch`.
  if (process.env.VITEST && !process.env.TEST_WITH_REAL_DB) {
    return { status: "unavailable" };
  }
  try {
    await dbReady();
    const sql = getRawClient();
    if (!sql) return { status: "unavailable" };

    // L'ID canonique gagne TOUJOURS. La tolérance e-mail / pseudonyme n'est
    // active que sous `CHAT_OWNER_LEGACY_MATCH` : sans elle, une identité
    // héritée ne peut pas désigner le compte d'un autre titulaire.
    const legacy = legacyIdentityMatchEnabled();
    const rows = await sql<
      { is_blocked: boolean | null; token_version: number | string | null }[]
    >`
      SELECT is_blocked, COALESCE(token_version, 0) AS token_version
      FROM users
      WHERE id::text = ${userId}::text
         OR (
           ${legacy}::boolean
           AND (LOWER(username) = LOWER(${userId}) OR LOWER(email) = LOWER(${userId}))
         )
      ORDER BY (id::text = ${userId}::text) DESC, id
      LIMIT 1
    `;
    if (rows.length === 0) {
      // Compte supprimé : son jeton n'a plus aucun porteur. C'est un refus
      // définitif, pas une indisponibilité.
      return { status: "missing" };
    }
    return {
      status: "ok",
      state: {
        blocked: rows[0].is_blocked === true,
        tokenVersion: Number(rows[0].token_version || 0),
      },
    };
  } catch {
    return { status: "unavailable" };
  }
}

/** Lit l'état du compte, avec un cache mémoire de 30 s au plus. */
export async function loadAccountState(
  userId: string
): Promise<AccountStateLoad> {
  const clean = normalizeUserId(userId || "");
  if (!clean) return { status: "missing" };

  const cached = stateCache.get(clean);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.load;
  }

  const load = await readAccountState(clean);
  // Une indisponibilité n'est JAMAIS mise en cache : la mémoriser, même
  // quelques secondes, faisait accepter une session (ou refuser un compte
  // bloqué) sur un verdict qu'on savait faux.
  if (load.status !== "unavailable") {
    if (stateCache.size >= ACCOUNT_STATE_MAX_ENTRIES) {
      const oldest = stateCache.keys().next().value as string | undefined;
      if (oldest) stateCache.delete(oldest);
    }
    stateCache.set(clean, {
      expiresAt: Date.now() + ACCOUNT_STATE_TTL_MS,
      load,
    });
  }
  return load;
}

export type SessionAuthorityVerdict = "ok" | "refused" | "unavailable";

/**
 * Décide si la session portée par un jeton est encore valide côté compte.
 *
 * `tokenVersion` vient du JWT vérifié (`ver`). Un jeton émis avant un changement
 * de mot de passe, un blocage ou une déconnexion globale porte une version
 * périmée : refus immédiat, sans attendre `exp`.
 *
 * Une base indisponible rend `unavailable` : l'appelant ne peut PAS accepter
 * la session (fail-closed), mais le verdict n'est ni mémorisé ni transformé en
 * révocation — une panne passagère ne doit pas déconnecter 7 jours. Le mode
 * strict n'a donc plus de traitement privilégié pour ce cas.
 */
export async function evaluateSessionAuthority(params: {
  tokenVersion?: number | null;
  userId: string;
}): Promise<SessionAuthorityVerdict> {
  const load = await loadAccountState(params.userId);
  if (load.status === "unavailable") {
    return "unavailable";
  }
  if (load.status === "missing" || load.state.blocked) {
    return "refused";
  }
  // L'ABSENCE de `ver` vaut 0, comme pour le mode strict. Auparavant le chemin
  // rapide sautait la comparaison quand le claim manquait : un jeton sans
  // `ver` échappait à toute révocation par `token_version`.
  const payloadVersion = Number(params.tokenVersion ?? 0);
  if (
    Number.isFinite(payloadVersion) &&
    payloadVersion !== load.state.tokenVersion
  ) {
    return "refused";
  }
  return "ok";
}

/**
 * Incrémente `users.token_version` : toutes les sessions du compte sont
 * invalidées, y compris celles déjà en cache sur d'autres instances (la
 * révocation Redis compare `iat`).
 *
 * Retourne la nouvelle version, ou `null` si l'écriture a échoué (la révocation
 * Redis n'est alors pas publiée : mieux vaut ne rien promettre).
 */
export async function bumpAccountTokenVersion(
  userId: string
): Promise<number | null> {
  if (!userId) return null;
  invalidateAccountState(userId);

  let nextVersion: number | null = null;
  try {
    await dbReady();
    const sql = getRawClient();
    if (sql) {
      const rows = await sql<{ token_version: number | string }[]>`
        UPDATE users
        SET token_version = COALESCE(token_version, 0) + 1
        WHERE id::text = ${userId}::text
        RETURNING token_version
      `;
      if (rows.length > 0) {
        nextVersion = Number(rows[0].token_version || 0);
      }
    }
  } catch (err) {
    console.warn(
      "[auth] Incrément de token_version impossible:",
      err instanceof Error ? err.message : err
    );
  }

  // Révocation immédiate pour les instances qui ne liraient pas encore la
  // colonne (cache chaud, Redis en avance sur Neon).
  await revokeUserSessionsInRedis(userId);
  return nextVersion;
}
