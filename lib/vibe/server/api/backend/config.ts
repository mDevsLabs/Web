// @ts-nocheck
// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
// Portage hôte : le KV SQLite de Val Town n'existe plus. Les parcours
// e-mail (codes de vérification) ne sont pas servis par Next ; le stub ne
// sert plus qu'à neutraliser les requêtes de révocation historiques. Le
// rate-limit partagé, lui, passe désormais par le moteur Redis de l'hôte
// (`lib/ratelimit.ts`) : un stub qui renvoie toujours zéro ligne laissait
// toutes les limites Vibe inopérantes.

import { jwtVerify } from "jose";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";
import {
  AccountBlockedError,
  AccountNotFoundError,
  AuthAuthorityUnavailableError,
  evaluateRevocationProbes,
} from "./auth-revocation";
import { getDb, getJwtSecret } from "./config-db";
import {
  hashSessionToken,
  readTokenJti,
  tokenFingerprintLabel,
  tokenJtiLabel,
  VIBE_TOKEN_AUDIENCE,
  VIBE_TOKEN_ISSUER,
  VIBE_TOKEN_MAX_LIFETIME_SECONDS,
  VIBE_TOKEN_TYPE,
  verifyLocalVibeTicket,
} from "./config-tokens";
import { sqlite } from "./config-verification";

// ─────────────────────────────────────────────
// Config & Données
// ─────────────────────────────────────────────
export const BCRYPT_ROUNDS = 12;

export type Tier = "Free" | "Plus" | "Pro" | "Max";

const TIER_ALIASES: Record<string, Tier> = {
  free: "Free",
  gratuit: "Free",
  max: "Max",
  plus: "Plus",
  pro: "Pro",
};

/**
 * Normalise n'importe quelle représentation de forfait venant de la base, d'une clé API
 * ou d'un JWT ("gratuit", " PRO ", "max") en tier canonique.
 * Une valeur vide ou inconnue retombe sur "Free", comme l'ancien `MAP[t] || MAP["Free"]`.
 */
export function normalizeTier(tier?: string | null): Tier {
  return (
    TIER_ALIASES[
      String(tier || "")
        .trim()
        .toLowerCase()
    ] || "Free"
  );
}

export function isPaidTier(tier?: string | null): boolean {
  return normalizeTier(tier) !== "Free";
}

// Limites de tokens mAI hebdomadaires (Input + Output). Miroir de
// `lib/plans/tier-limits.ts` (source unique de vérité côté hôte).
export const TIER_LIMITS: Record<Tier, number> = {
  Free: 20_000_000,
  Max: 100_000_000,
  Plus: 40_000_000,
  Pro: 60_000_000,
};

/**
 * Plafond mAI hebdomadaire du forfait, lu sur le moteur de quota de l'hôte.
 *
 * Il valait `Number.MAX_SAFE_INTEGER` : Vibe écrivait bien dans
 * `weekly_usage` mais ne bloquait jamais, si bien qu'un compte pouvait
 * dépasser sans fin le plafond appliqué au chat mAI. Un forfait illisible
 * retombe sur `free` — la limite se réduit, elle ne s'étend jamais.
 */
export function getTierMaiTokenLimit(tier?: string | null): number {
  return getTierChatWeeklyLimit(tier);
}

// Limites de tokens Speech hebdomadaires
export const TIER_SPEECH_LIMITS: Record<Tier, number> = {
  Free: 30_000_000,
  Max: 300_000_000,
  Plus: 75_000_000,
  Pro: 150_000_000,
};

export function getTierSpeechLimit(tier?: string | null): number {
  return TIER_SPEECH_LIMITS[normalizeTier(tier)];
}

// Limites de requêtes API hebdomadaires (remise à zéro le lundi 00:00 UTC)
export const TIER_REQUEST_LIMITS: Record<Tier, number> = {
  Free: 500,
  Max: 7500,
  Plus: 1500,
  Pro: 3000,
};

export function getTierRequestLimit(tier?: string | null): number {
  return TIER_REQUEST_LIMITS[normalizeTier(tier)];
}

/**
 * La tolérance e-mail/pseudonyme est une décision d'exploitation explicite.
 * Sans elle, seule l'identité canonique est comparée.
 */
function legacyIdentityMatchEnabled(): boolean {
  return process.env?.CHAT_OWNER_LEGACY_MATCH === "true";
}

/**
 * Calcule l'augmentation temporaire de quota active pour un utilisateur et un type de service.
 *
 * `user_id` est comparé à l'ID canonique (et à la cible globale `all`). Les
 * variantes héritées (e-mail, pseudonyme) ne sont admises qu'en lecture et
 * uniquement sous `CHAT_OWNER_LEGACY_MATCH=true`, le temps de la migration.
 */
export async function getUserQuotaBoost(
  sql: any,
  // Identifiant Vibe (entier) ou compte mAI (chaîne) : la comparaison SQL
  // caste en texte, les deux natures d'identifiant sont acceptées.
  userId: string | number | null | undefined,
  quotaType: "mai" | "api" | "images" | "audio"
): Promise<number> {
  if (!sql || !userId) return 0;
  try {
    const ownerIds = new Set<string>([String(userId)]);
    if (legacyIdentityMatchEnabled()) {
      const identities = await sql`
        SELECT id::text AS id, email, username
        FROM users
        WHERE id::text = ${userId}::text
           OR (email IS NOT NULL AND LOWER(email) = LOWER(${userId}::text))
           OR (username IS NOT NULL AND LOWER(username) = LOWER(${userId}::text))
        ORDER BY (id::text = ${userId}::text) DESC, id
        LIMIT 1
      `;
      const identity = identities[0];
      if (identity) {
        for (const value of [identity.id, identity.email, identity.username]) {
          if (value) ownerIds.add(String(value));
        }
      }
    }
    const rows = await sql`
      SELECT COALESCE(SUM(boost_amount), 0) as total_boost
      FROM user_quota_boosts
      WHERE (
        user_id = 'all'
        OR user_id = ANY(${[...ownerIds]}::text[])
      )
        AND quota_type = ${quotaType}
        AND is_active = TRUE
        AND starts_at <= NOW()
        AND expires_at >= NOW()
    `;
    return Number(rows[0]?.total_boost || 0);
  } catch {
    return 0;
  }
}

// Limites quotidiennes de génération d'images
export const TIER_DAILY_IMAGE_LIMITS: Record<Tier, number> = {
  Free: 5,
  Max: 35,
  Plus: 10,
  Pro: 20,
};

// Quotas Vibe retirés : plus de plafond journalier d'images. La fonction est
// conservée pour le décompte d'usage et renvoie une valeur inatteignable.
export function getTierDailyImageLimit(_tier?: string | null): number {
  return Number.MAX_SAFE_INTEGER;
}

// Nombre de Stories Vibe publiables par jour. Table à part de
// TIER_DAILY_IMAGE_LIMITS : une story n'est pas une image générée par l'IA, et
// partager les compteurs corromprait les deux quotas (voyez
// vibe_story_usage_daily dans la migration 026).
//
// `null` = illimité, réservé au forfait Max — la valeur n'est PAS ramenée à un
// nombre par un quelconque défaut : l'appelant doit traiter `null` explicitement.
//
// Ce quota n'est jamais affiché dans /settings (choix produit) : il n'a donc pas
// de pendant dans lib/plans/tier-limits.ts, côté Next.
export const TIER_DAILY_STORY_LIMITS: Record<Tier, number | null> = {
  Free: 1,
  Max: null,
  Plus: 5,
  Pro: 10,
};

/** Limite quotidienne de stories — retirée : `null` vaut illimité, donc
 *  aucune publication n'est plus refusée pour quota. */
export function getTierDailyStoryLimit(_tier?: string | null): number | null {
  return null;
}

// Coût en requêtes API par image générée (multiplié par le nombre d'images demandées)
export const TIER_IMAGE_REQUEST_COST: Record<Tier, number> = {
  Free: 100,
  Max: 10,
  Plus: 50,
  Pro: 25,
};

export function getTierImageRequestCost(tier?: string | null): number {
  return TIER_IMAGE_REQUEST_COST[normalizeTier(tier)];
}

// Limites de stockage Cloud par tier (en octets)
const GIB = 1024 * 1024 * 1024;

export const STORAGE_LIMITS_BYTES: Record<Tier, number> = {
  Free: 10 * GIB,
  Max: 60 * GIB,
  Plus: 20 * GIB,
  Pro: 40 * GIB,
};

export function getTierStorageLimitBytes(tier?: string | null): number {
  return STORAGE_LIMITS_BYTES[normalizeTier(tier)];
}

// Taille maximale d'UN SEUL fichier envoyé via /upload-file (images, vidéos,
// documents d'un post ou d'un message). À ne pas confondre avec
// STORAGE_LIMITS_BYTES ci-dessus, qui est le quota de stockage Cloud cumulé.
//
// Le plafonnement par forfait rétablit la parole tenue par l'interface
// (`lib/vibe/services/tierLimits.ts` annonçait 1 Go aux payants alors que le
// serveur refusait tout ce qui dépassait 50 Mo, quel que soit le compte).
//
// La borne des Stories Vibe (50 Mo, tous forfaits) est un contrat produit
// distinct : elle est recontrôlée à la création de la story, pas ici.
const MIB = 1024 * 1024;

export const MEDIA_UPLOAD_LIMITS_BYTES: Record<Tier, number> = {
  Free: 50 * MIB,
  Max: GIB,
  Plus: GIB,
  Pro: GIB,
};

/**
 * Taille maximale autorisée pour un envoi, selon le forfait.
 * Un forfait illisible retombe sur `Free` : la limite se réduit, ne s'étend jamais.
 */
export function getTierMediaUploadLimitBytes(tier?: string | null): number {
  return MEDIA_UPLOAD_LIMITS_BYTES[normalizeTier(tier)];
}

export async function verifyToken(
  token: string
): Promise<Record<string, unknown>> {
  // Chemin rapide intra-processus : un ticket émis par `registerLocalVibeTicket`
  // après vérification de la session hôte et de `users.is_blocked` évite le
  // coût crypto HS256/SHA-256 et les deux requêtes SQL redondantes.
  const localTicket = verifyLocalVibeTicket(token);
  if (localTicket) {
    return localTicket.payload;
  }

  // Valider d’abord la signature, l’algorithme, l’émetteur, l’audience, le `typ`
  // et l’expiration : un jeton SSE (`sse_stream`), PIN ou autre usage signé
  // avec le même secret ne doit jamais ouvrir les routes Vibe standard.
  const { payload } = await jwtVerify(token, getJwtSecret(), {
    algorithms: ["HS256"],
    audience: VIBE_TOKEN_AUDIENCE,
    issuer: VIBE_TOKEN_ISSUER,
    requiredClaims: ["exp", "iat", "iss", "aud", "typ", "sub"],
  });
  if (
    payload.iss !== VIBE_TOKEN_ISSUER ||
    payload.typ !== VIBE_TOKEN_TYPE ||
    payload.typ === "sse_stream" ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number" ||
    payload.exp - payload.iat > VIBE_TOKEN_MAX_LIFETIME_SECONDS
  ) {
    throw new Error("Token Vibe invalide.");
  }

  const tokenHash = await hashSessionToken(token);
  const fingerprint = tokenFingerprintLabel(tokenHash);
  const jti =
    typeof payload.jti === "string" && payload.jti
      ? tokenJtiLabel(payload.jti)
      : "jti:";
  const revocationKeys = [fingerprint, jti];

  // Une seule autorité « révoqué » suffit. Une autorité muette rend l'état
  // INCONNU : le jeton n'est alors jamais accepté sur sa seule signature.
  // F-20 : le JWT brut n'est JAMAIS transmis en paramètre SQL.
  const revocation = await evaluateRevocationProbes([
    async () => {
      try {
        for (const key of revocationKeys) {
          const result = await sqlite.execute({
            args: [key],
            sql: "SELECT 1 FROM token_blacklist WHERE token = ?",
          });
          if (result?.rows?.length) return "revoked" as const;
        }
        return "active" as const;
      } catch {
        return "unavailable" as const;
      }
    },
    async () => {
      try {
        const sql = getDb();
        const rows = await sql`
          SELECT 1 FROM token_blacklist
          WHERE token IN (${revocationKeys[0]}, ${revocationKeys[1]})
             OR (
               token NOT LIKE 'sha256:%'
               AND token NOT LIKE 'jti:%'
               AND encode(sha256(convert_to(token, 'UTF8')), 'hex') = ${tokenHash}
             )
          LIMIT 1
        `;
        return rows.length > 0 ? ("revoked" as const) : ("active" as const);
      } catch {
        return "unavailable" as const;
      }
    },
  ]);
  if (revocation === "revoked") throw new Error("Token révoqué.");
  if (revocation === "unknown") {
    throw new AuthAuthorityUnavailableError(
      "État de révocation du jeton indisponible."
    );
  }

  // L'état du compte est vérifié à chaque usage du jeton : un blocage, une
  // suppression ou un changement de mot de passe ne dépendent ni de la liste
  // noire ni de l'expiration. Un sujet absent ou vide est toujours refusé
  // (fail-closed : jamais de saut du contrôle de révocation).
  const subject = typeof payload.sub === "string" ? payload.sub.trim() : "";
  if (!subject) {
    throw new Error("Token Vibe invalide.");
  }

  const rawVer = (payload as { ver?: unknown }).ver;
  const tokenVersion =
    rawVer === undefined
      ? 0
      : typeof rawVer === "number" && Number.isInteger(rawVer) && rawVer >= 0
        ? rawVer
        : Number.NaN;
  if (!Number.isFinite(tokenVersion)) {
    throw new Error("Token Vibe invalide.");
  }

  try {
    const sql = getDb();
    // L'identité exacte gagne toujours ; les variantes ne sont interrogées
    // qu'en mode legacy, avec un ordre déterministe.
    const users = legacyIdentityMatchEnabled()
      ? await sql`
          SELECT is_blocked, COALESCE(token_version, 0) AS token_version
          FROM users
          WHERE id::text = ${subject}::text
             OR (username IS NOT NULL AND LOWER(username) = LOWER(${subject}::text))
             OR (email IS NOT NULL AND LOWER(email) = LOWER(${subject}::text))
          ORDER BY (id::text = ${subject}::text) DESC, id
          LIMIT 1
        `
      : await sql`
          SELECT is_blocked, COALESCE(token_version, 0) AS token_version
          FROM users
          WHERE id::text = ${subject}::text
          LIMIT 1
        `;
    if (users.length === 0) {
      throw new AccountNotFoundError();
    }
    if (users[0].is_blocked === true) {
      throw new AccountBlockedError();
    }
    if (tokenVersion !== Number(users[0].token_version || 0)) {
      throw new Error("Token révoqué.");
    }
  } catch (error) {
    if (
      error instanceof AccountBlockedError ||
      error instanceof AccountNotFoundError
    ) {
      throw error;
    }
    if (
      error instanceof Error &&
      (error.message === "Token révoqué." ||
        error.message === "Token Vibe invalide.")
    ) {
      throw error;
    }
    throw new AuthAuthorityUnavailableError("État du compte indisponible.");
  }

  return payload as Record<string, unknown>;
}

/**
 * Écrit une valeur de révocation dans les deux autorités (SQLite et Postgres).
 */
async function blacklistTokenValue(value: string): Promise<void> {
  if (!value) return;
  const expiresAt = new Date(
    Date.now() + 14 * 24 * 60 * 60 * 1000
  ).toISOString();
  let recorded = false;
  try {
    await sqlite.execute({
      args: [value],
      sql: "INSERT OR IGNORE INTO token_blacklist (token) VALUES (?)",
    });
    recorded = true;
  } catch (error) {
    console.error(
      "[revocation] écriture SQLite de la liste noire impossible:",
      { message: error instanceof Error ? error.message : String(error) }
    );
  }
  try {
    const sql = getDb();
    await sql`INSERT INTO token_blacklist (token, revoked_at, expires_at) VALUES (${value}, NOW(), ${expiresAt}::timestamp) ON CONFLICT (token) DO NOTHING`;
    recorded = true;
  } catch (error) {
    console.error(
      "[revocation] écriture PostgreSQL de la liste noire impossible:",
      { message: error instanceof Error ? error.message : String(error) }
    );
  }
  if (!recorded) {
    throw new Error(
      "Révocation impossible : aucune autorité de liste noire n'a répondu."
    );
  }

  // Le chemin rapide de `lib/auth/session.ts` ne lit QUE Redis : une révocation
  // écrite uniquement dans `token_blacklist` restait invisible jusqu'à
  // l'expiration du JWT, et un appareil « supprimé » continuait d'être accepté.
  if (process.env.REDIS_URL?.trim()) {
    try {
      const {
        revokeJtiInRedis,
        revokeTokenHashInRedis,
        revokeTokenInRedis,
      } = await import("@/lib/auth/session-revocation");
      if (value.startsWith("sha256:")) {
        await revokeTokenHashInRedis(value);
      } else if (value.startsWith("jti:")) {
        await revokeJtiInRedis(value);
      } else if (/^[a-f0-9]{64}$/i.test(value)) {
        // Une empreinte nue (64 caractères hexadécimaux) est aussi acceptée.
        await revokeTokenHashInRedis(value);
      } else {
        await revokeTokenInRedis(value);
      }
    } catch (error) {
      console.error("[revocation] révocation Redis impossible:", {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

/** Révoque UNE session par son jeton, sans jamais persister le JWT. */
export async function blacklistSessionToken(
  token: string,
  jti?: string | null
): Promise<void> {
  if (!token) return;
  await blacklistTokenValue(
    tokenFingerprintLabel(await hashSessionToken(token))
  );
  if (jti) {
    await blacklistTokenValue(tokenJtiLabel(jti));
  }
}

/**
 * Révoque toutes les sessions d'un compte : incrémente `users.token_version`,
 * ce qui invalide tous les jetons déjà émis.
 */
export async function revokeAllUserSessions(
  userId: string
): Promise<number | null> {
  if (!userId) return null;
  let nextVersion: number | null = null;

  try {
    const sql = getDb();
    const rows = await sql`
      UPDATE users
      SET token_version = COALESCE(token_version, 0) + 1
      WHERE id::text = ${userId}::text
      RETURNING COALESCE(token_version, 0) AS token_version
    `;
    if (rows.length > 0) {
      nextVersion = Number(rows[0].token_version || 0);
    }
  } catch (error) {
    console.error(
      "[revocation] incrément de users.token_version impossible:",
      { message: error instanceof Error ? error.message : String(error) }
    );
    throw new Error("Révocation de toutes les sessions impossible.");
  }

  return nextVersion;
}

export async function blacklistToken(token: string) {
  if (!token) return;
  await blacklistSessionToken(token, readTokenJti(token));
  // Nettoyage opportuniste des vieux tokens
  try {
    const sql = getDb();
    await sql`DELETE FROM token_blacklist WHERE expires_at < NOW() OR revoked_at < NOW() - INTERVAL '14 days'`;
  } catch (error) {
    console.warn("[revocation] purge PostgreSQL de la liste noire ignorée:", {
      message: error instanceof Error ? error.message : String(error),
    });
  }
  try {
    await sqlite.execute({
      args: [],
      sql: "DELETE FROM token_blacklist WHERE revoked_at < datetime('now', '-14 days')",
    });
  } catch (error) {
    console.warn("[revocation] purge SQLite de la liste noire ignorée:", {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

export function extractToken(req: Request): string | null {
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) {
    return null;
  }
  return auth.slice(7);
}

export function getWeekData() {
  const now = new Date();
  const day = now.getUTCDay() || 7;

  const weekStart = new Date(now);
  weekStart.setUTCDate(now.getUTCDate() - (day - 1));
  weekStart.setUTCHours(0, 0, 0, 0);

  const nextReset = new Date(weekStart);
  nextReset.setUTCDate(weekStart.getUTCDate() + 7);

  return {
    nextResetIso: nextReset.toISOString(),
    weekStartStr: weekStart.toISOString().split("T")[0],
  };
}

export {
  clientIp,
  rateLimit,
  rateLimitShared,
} from "./config-rate-limit";
export { getDb, getJwtSecret, withTransaction } from "./config-db";
export {
  generateVerificationCode,
  initSQLite,
  regenerateVerificationCode,
  verifyVerificationCode,
} from "./config-verification";
export { sqlite };
export {
  hashSessionToken,
  readTokenJti,
  tokenFingerprintLabel,
  tokenJtiLabel,
  VIBE_TOKEN_AUDIENCE,
  VIBE_TOKEN_ISSUER,
  VIBE_TOKEN_TYPE,
};
export {
  JWT_EXPIRY,
  registerLocalVibeTicket,
  signToken,
} from "./config-tokens";
