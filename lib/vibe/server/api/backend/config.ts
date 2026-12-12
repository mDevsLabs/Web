// @ts-nocheck
// ---------------------------------------------------------------------------
// PORTAGE HÔTE — copie fidèle de config.ts (backend Val Town).
// Transformations : imports .ts sans extension, npm:hono -> hono,
// Deno.env -> process.env, KV SQLite remplacé par un stub (config.ts).
// Ce code Deno n'était pas dans le périmètre de types du projet ; il est
// exécuté tel quel par Next, sans réécriture métier.
// ---------------------------------------------------------------------------
// Portage hôte : le KV SQLite de Val Town n'existe plus. Les parcours
// e-mail (codes de vérification) ne sont pas servis par Next ; le stub ne
// sert plus qu'à neutraliser les requêtes de révocation historiques. Le
// rate-limit partagé, lui, passe désormais par le moteur Redis de l'hôte
// (`lib/ratelimit.ts`) : un stub qui renvoie toujours zéro ligne laissait
// toutes les limites Vibe inopérantes.
const sqlite = {
  execute: async (..._args: any[]): Promise<{ rows: any[] }> => ({
    rows: [],
  }),
};
import { type NeonQueryFunction, neon } from "@neondatabase/serverless";
import { jwtVerify, SignJWT } from "jose";
import postgres from "postgres";
import { getClientIp } from "@/lib/net/client-ip";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";
import { checkKeyedRateLimit } from "@/lib/ratelimit";
import {
  AccountBlockedError,
  AccountNotFoundError,
  AuthAuthorityUnavailableError,
  evaluateRevocationProbes,
} from "./auth-revocation";

// ─────────────────────────────────────────────
// Config & Données
// ─────────────────────────────────────────────
export const JWT_EXPIRY = "7d";
export const BCRYPT_ROUNDS = 12;
const MAX_VERIFICATION_ATTEMPTS = 5;

// ─────────────────────────────────────────────
// Rate limiting en mémoire (par clé : ip ou user)
// ─────────────────────────────────────────────
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  // `>=` et non `>` : à l'instant exact d'expiration la fenêtre est close, et
  // la fenêtre annoncée vaut `windowMs`, pas `windowMs + 1`.
  if (!bucket || now >= bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/**
 * Limiteur PARTAGÉ pour les parcours de sécurité Vibe qui doivent couvrir
 * plusieurs isolates : connexion, inscription, vérification de code, messages
 * mAI, jetons SSE, indicateur de frappe.
 *
 * Le compteur vit dans Redis (`lib/ratelimit.ts`), pas dans un stub qui
 * répondait toujours zéro ligne — ce qui rendait `hits` toujours égal à 1 et
 * neutralisait chaque limite. Quand Redis est indisponible, le moteur applique
 * son repli borné et journalisé (5 essais en production) : la requête n'est
 * jamais « autorisée sans limite » par silence.
 */
export async function rateLimitShared(
  key: string,
  limit: number,
  windowMs: number
): Promise<boolean> {
  try {
    const result = await checkKeyedRateLimit({
      key: `vibe:${key}`,
      limit,
      windowSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
    });
    return result.allowed;
  } catch (error) {
    // Le moteur ne lève que si son propre repli est cassé : refuser est le
    // seul choix qui ne transforme pas une panne en absence de limite.
    console.error(
      "[ratelimit] Limiteur partagé Vibe indisponible:",
      error instanceof Error ? error.message : String(error)
    );
    return false;
  }
}

/**
 * Adresse cliente pour les limites de sécurité.
 *
 * L'extraction est déléguée au helper canonique `getClientIp` : la k-ième
 * entrée de X-Forwarded-For en partant de la FIN, avec `TRUSTED_PROXY_COUNT`
 * pour la topologie. Une copie locale (première ou dernière entrée) était
 * soit falsifiable par le client, soit fausse derrière plusieurs proxys.
 */
export function clientIp(c: any): string {
  return getClientIp({
    get: (name: string) => c.req.header(name) ?? null,
  });
}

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
  Free: 10_000_000,
  Max: 50_000_000,
  Plus: 20_000_000,
  Pro: 30_000_000,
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
  const denoValue = (globalThis as any).Deno?.env?.get?.(
    "CHAT_OWNER_LEGACY_MATCH"
  );
  const processValue =
    typeof process === "undefined"
      ? undefined
      : process.env?.CHAT_OWNER_LEGACY_MATCH;
  return (denoValue ?? processValue) === "true";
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

let _cachedDb: NeonQueryFunction<false, false> | null = null;
let _lastDbUrl: string | null = null;
let _cachedTxDb: ReturnType<typeof postgres> | null = null;
let _lastTxDbUrl: string | null = null;

export function getDb() {
  const rawUrl =
    (typeof (globalThis as any).Deno === "undefined"
      ? null
      : process.env["DATABASE_URL"]) ||
    (typeof process === "undefined" ? null : process.env?.DATABASE_URL);
  if (!rawUrl) {
    throw new Error("DATABASE_URL not set");
  }

  // Activer automatiquement le mode connection pooler Neon (-pooler) si disponible
  let url = rawUrl;
  if (url.includes(".neon.tech") && !url.includes("-pooler")) {
    url = url.replace(/@([^:]+)(\.neon\.tech)/, "@$1-pooler$2");
  }

  if (!_cachedDb || _lastDbUrl !== url) {
    _cachedDb = neon<false, false>(url);
    _lastDbUrl = url;
  }
  return _cachedDb;
}

/**
 * Exécute un bloc SQL dans une transaction PostgreSQL interactive (BEGIN /
 * COMMIT / ROLLBACK). Si le client retourné par `getDb()` expose `.begin`
 * (ex. postgres.js ou mock de test), on l'utilise directement ; sinon on ouvre
 * un client `postgres` dédié compatible avec `SELECT ... FOR UPDATE`.
 */
export async function withTransaction<T>(
  fn: (tx: any) => Promise<T>
): Promise<T> {
  const db = getDb() as any;
  if (typeof db?.begin === "function") {
    return await db.begin(fn);
  }
  const rawUrl =
    (typeof (globalThis as any).Deno === "undefined"
      ? null
      : process.env["DATABASE_URL"]) ||
    (typeof process === "undefined" ? null : process.env?.DATABASE_URL);
  if (!rawUrl) {
    throw new Error("DATABASE_URL not set");
  }
  let url = rawUrl;
  if (url.includes(".neon.tech") && !url.includes("-pooler")) {
    url = url.replace(/@([^:]+)(\.neon\.tech)/, "@$1-pooler$2");
  }
  if (!_cachedTxDb || _lastTxDbUrl !== url) {
    _cachedTxDb = postgres(url, {
      connect_timeout: 10,
      idle_timeout: 5,
      max: 3,
      prepare: false,
    });
    _lastTxDbUrl = url;
  }
  return await _cachedTxDb.begin(fn);
}

export function getJwtSecret(): Uint8Array {
  const denoSecret =
    typeof Deno === "undefined"
      ? null
      : process.env["MAI_JWT_SECRET"] || process.env["JWT_SECRET"];
  const nodeSecret =
    typeof process === "undefined"
      ? null
      : process.env.MAI_JWT_SECRET || process.env.JWT_SECRET;
  const secret = denoSecret || nodeSecret || "";
  const encoded = new TextEncoder().encode(secret);
  if (encoded.byteLength < 32) {
    throw new Error(
      "MAI_JWT_SECRET doit être configuré avec au moins 32 octets."
    );
  }
  return encoded;
}

export const VIBE_TOKEN_ISSUER = "mai-vibe";
export const VIBE_TOKEN_AUDIENCE = "mai-vibe-api";
export const VIBE_TOKEN_TYPE = "vibe_auth";
const VIBE_TOKEN_MAX_LIFETIME_SECONDS = 7 * 24 * 60 * 60 + 60;

// ─────────────────────────────────────────────
// Helpers d'authentification & Utilitaires
// ─────────────────────────────────────────────
export async function signToken(
  payload: Record<string, unknown>
): Promise<string> {
  const signer = new SignJWT({
    ...payload,
    typ: VIBE_TOKEN_TYPE,
  })
    .setProtectedHeader({ alg: "HS256", typ: VIBE_TOKEN_TYPE })
    .setIssuer(VIBE_TOKEN_ISSUER)
    .setAudience(VIBE_TOKEN_AUDIENCE)
    .setIssuedAt();
  // Une `exp` explicite fait AUTORITÉ. Elle était écrasée par le TTL par
  // défaut (7 j), ce qui transformait le jeton local de 60 s en jeton de
  // semaine : le repli ne doit s'appliquer qu'à un appelant qui n'a rien
  // demandé.
  if (payload.exp === undefined || payload.exp === null) {
    signer.setExpirationTime(JWT_EXPIRY);
  }
  return signer.sign(getJwtSecret());
}

/**
 * Empreinte SHA-256 d'un jeton de session : la liste noire et
 * `connected_devices` ne doivent plus contenir de JWT en clair.
 */
export async function hashSessionToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Libellé de révocation d'un jeton : son empreinte, jamais le jeton. */
export function tokenFingerprintLabel(hash: string): string {
  return `sha256:${hash}`;
}

/** Libellé de révocation d'une session précise (portée par le jeton). */
export function tokenJtiLabel(jti: string): string {
  return `jti:${jti}`;
}

/**
 * Lit le `jti` d'un JWT déjà vérifié pour révoquer sans stocker le jeton brut.
 */
export function readTokenJti(token: string): string | null {
  try {
    const encoded = token.split(".")[1];
    if (!encoded) return null;
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))
      )
    ) as { jti?: unknown };
    return typeof json.jti === "string" && json.jti ? json.jti : null;
  } catch {
    return null;
  }
}

export async function verifyToken(
  token: string
): Promise<Record<string, unknown>> {
  // Valider d’abord la signature, l’algorithme, l’émetteur, l’audience, le `typ`
  // et l’expiration : un jeton SSE (`sse_stream`), PIN ou autre usage signé
  // avec le même secret ne doit jamais ouvrir les routes Vibe standard.
  const { payload } = await jwtVerify(token, getJwtSecret(), {
    algorithms: ["HS256"],
    audience: VIBE_TOKEN_AUDIENCE,
    issuer: VIBE_TOKEN_ISSUER,
    requiredClaims: ["exp", "iat", "iss", "aud", "typ"],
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
  // noire ni de l'expiration.
  const subject = payload.sub ? String(payload.sub) : "";
  if (subject) {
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
      const tokenVersion = Number((payload as { ver?: unknown }).ver ?? 0);
      if (
        Number.isFinite(tokenVersion) &&
        tokenVersion !== Number(users[0].token_version || 0)
      ) {
        throw new Error("Token révoqué.");
      }
    } catch (error) {
      if (
        error instanceof AccountBlockedError ||
        error instanceof AccountNotFoundError
      ) {
        throw error;
      }
      if (error instanceof Error && error.message === "Token révoqué.") {
        throw error;
      }
      throw new AuthAuthorityUnavailableError("État du compte indisponible.");
    }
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
  if (typeof Deno === "undefined" && process.env.REDIS_URL?.trim()) {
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
        // `connected_devices.token_hash` porte l'empreinte nue.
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

/** Révoque une ligne `connected_devices` telle qu'elle est stockée. */
export async function blacklistDeviceRecord(
  stored: string | null | undefined,
  jti?: string | null
): Promise<void> {
  if (stored) {
    await blacklistTokenValue(String(stored));
  }
  if (jti) {
    await blacklistTokenValue(tokenJtiLabel(String(jti)));
  }
}

/**
 * Révoque toutes les sessions d'un compte : incrémente `users.token_version`
 * puis met en liste noire chaque appareil enregistré.
 */
export async function revokeAllUserSessions(
  userId: string,
  options?: { deleteDevices?: boolean; keepToken?: string | null }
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

  try {
    const sql = getDb();
    const devices = await sql`
      SELECT id, token, token_hash, token_jti
      FROM connected_devices
      WHERE user_id = ${userId}::text
    `;
    for (const row of devices) {
      const stored = row.token_hash || row.token;
      if (!stored) continue;
      if (options?.keepToken && stored === options.keepToken) continue;
      await blacklistDeviceRecord(stored, row.token_jti);
    }
    if (options?.deleteDevices !== false) {
      await sql`DELETE FROM connected_devices WHERE user_id = ${userId}::text`;
    }
  } catch (error) {
    // Auxiliaire : la version de session a déjà invalidé les jetons.
    console.error(
      "[revocation] mise en liste noire des appareils incomplète:",
      { message: error instanceof Error ? error.message : String(error) }
    );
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

export function parseUserAgent(ua: string) {
  const uaLower = ua.toLowerCase();
  let os = "linux";
  let osVersion = "Linux";

  if (uaLower.includes("iphone")) {
    os = "apple";
    osVersion = "iPhone (iOS)";
  } else if (uaLower.includes("ipad")) {
    os = "apple";
    osVersion = "iPad (iPadOS)";
  } else if (uaLower.includes("mac os") || uaLower.includes("macintosh")) {
    os = "apple";
    osVersion = "macOS";
  } else if (
    uaLower.includes("windows nt 10.0") ||
    uaLower.includes("windows 11") ||
    uaLower.includes("windows 10")
  ) {
    os = "microsoft";
    osVersion = "Windows 10/11";
  } else if (uaLower.includes("win")) {
    os = "microsoft";
    osVersion = "Windows";
  } else if (uaLower.includes("android")) {
    os = "google";
    osVersion = "Android";
  } else if (uaLower.includes("ubuntu")) {
    os = "linux";
    osVersion = "Ubuntu Linux";
  } else if (uaLower.includes("debian")) {
    os = "linux";
    osVersion = "Debian Linux";
  } else if (uaLower.includes("fedora")) {
    os = "linux";
    osVersion = "Fedora Linux";
  }

  let model = "Navigateur Web";
  let version = "";

  if (uaLower.includes("mai-cli") || uaLower.includes("mai cli")) {
    model = "mAI CLI";
    version = "Terminal";
  } else if (uaLower.includes("pulse-extension") || uaLower.includes("pulse")) {
    model = "Pulse Extension";
    version = "Extension";
  } else if (uaLower.includes("edg/")) {
    model = "Microsoft Edge";
    const match = ua.match(/Edg\/([0-9.]+)/i);
    if (match) {
      version = `v${match[1].split(".")[0]}`;
    }
  } else if (uaLower.includes("opr/") || uaLower.includes("opera/")) {
    model = "Opera";
    const match = ua.match(/(?:OPR|Opera)\/([0-9.]+)/i);
    if (match) {
      version = `v${match[1].split(".")[0]}`;
    }
  } else if (uaLower.includes("chrome/")) {
    model = "Google Chrome";
    const match = ua.match(/Chrome\/([0-9.]+)/i);
    if (match) {
      version = `v${match[1].split(".")[0]}`;
    }
  } else if (uaLower.includes("firefox/")) {
    model = "Mozilla Firefox";
    const match = ua.match(/Firefox\/([0-9.]+)/i);
    if (match) {
      version = `v${match[1].split(".")[0]}`;
    }
  } else if (uaLower.includes("safari/") && !uaLower.includes("chrome")) {
    model = "Apple Safari";
    const match = ua.match(/Version\/([0-9.]+)/i);
    if (match) {
      version = `v${match[1].split(".")[0]}`;
    }
  }

  const fullVersion = version ? `${osVersion} • ${version}` : osVersion;
  const osLabel =
    os === "apple"
      ? "Apple"
      : os === "microsoft"
        ? "Windows"
        : os === "google"
          ? "Google"
          : "Linux";
  const deviceName = `${model} (${osLabel})`;

  return {
    device_model: model,
    device_name: deviceName,
    device_version: fullVersion,
    os,
  };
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

// ─────────────────────────────────────────────
// E-mails & Vérification (SQLite)
// ─────────────────────────────────────────────
let sqliteReady = false;

export async function initSQLite() {
  if (sqliteReady) return;
  await sqlite.execute(`
    CREATE TABLE IF NOT EXISTS verification_codes (
      email TEXT,
      code TEXT,
      action TEXT,
      expires_at DATETIME,
      attempts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (email, action)
    );
  `);
  // Migration additive pour les bases SQLite déjà créées.
  const verificationCodeColumns = await sqlite.execute(
    "PRAGMA table_info(verification_codes)"
  );
  if (
    !verificationCodeColumns.rows.some(
      (row: any) => String(row[1]) === "attempts"
    )
  ) {
    await sqlite.execute(
      "ALTER TABLE verification_codes ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0"
    );
  }
  await sqlite.execute(`
    CREATE TABLE IF NOT EXISTS token_blacklist (
      token TEXT PRIMARY KEY,
      revoked_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await sqlite.execute(`
    CREATE TABLE IF NOT EXISTS request_rate_limits (
      bucket_key TEXT PRIMARY KEY,
      hits INTEGER NOT NULL DEFAULT 0,
      reset_at INTEGER NOT NULL
    );
  `);
  sqliteReady = true;
  console.log("[SQLite] Tables de vérification initialisées.");
}

export async function generateVerificationCode(
  email: string,
  action: string
): Promise<string> {
  // Assure que les tables SQLite existent (retry si l'init au démarrage a échoué)
  await initSQLite();

  const isDeletion = action === "delete_account";
  const length = isDeletion ? 8 : 6;
  const min = 10 ** (length - 1);
  const max = 10 ** length - 1;
  // Crypto PRNG (corrige Math.random prévisible)
  const range = max - min;
  const randomValue =
    crypto.getRandomValues(new Uint32Array(1))[0] / 0xff_ff_ff_ff;
  const code = Math.floor(min + randomValue * range)
    .toString()
    .padStart(length, "0");
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString(); // 10 minutes

  await sqlite.execute({
    args: [email, code, action, expiresAt],
    sql: "INSERT OR REPLACE INTO verification_codes (email, code, action, expires_at, attempts) VALUES (?, ?, ?, ?, 0)",
  });

  return code;
}

/**
 * Régénère le code d'une demande DÉJÀ existante, sans remettre le compteur
 * d'essais à zéro. Renvoie null si aucune demande vivante n'existe : un renvoi
 * ne crée jamais de code pour une adresse ou une action arbitraire.
 */
export async function regenerateVerificationCode(
  email: string,
  action: string
): Promise<{ code: string; expiresAt: string } | null> {
  await initSQLite();
  const current = await sqlite.execute({
    args: [email, action],
    sql: "SELECT code, attempts, expires_at FROM verification_codes WHERE email = ? AND action = ?",
  });
  if (current.rows.length === 0) {
    return null;
  }
  const [, attemptsRaw, expiresAtRaw] = current.rows[0] as any[];
  const attempts = Number(attemptsRaw || 0);
  const expiresAtMs = new Date(String(expiresAtRaw)).getTime();
  if (
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= Date.now() ||
    attempts >= MAX_VERIFICATION_ATTEMPTS
  ) {
    return null;
  }
  const length = action === "delete_account" ? 8 : 6;
  const min = 10 ** (length - 1);
  const max = 10 ** length - 1;
  const randomValue =
    crypto.getRandomValues(new Uint32Array(1))[0] / 0xff_ff_ff_ff;
  const code = Math.floor(min + randomValue * (max - min))
    .toString()
    .padStart(length, "0");
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  const updated = await sqlite.execute({
    args: [code, expiresAt, email, action, attempts],
    sql: "UPDATE verification_codes SET code = ?, expires_at = ? WHERE email = ? AND action = ? AND attempts = ? RETURNING email",
  });
  if (updated.rows.length === 0) {
    // Course avec une vérification concurrente : ne jamais ressusciter un code.
    return null;
  }
  return { code, expiresAt };
}

export async function verifyVerificationCode(
  email: string,
  code: string,
  action: string
): Promise<boolean> {
  await initSQLite();

  const now = new Date().toISOString();
  const normalizedCode = String(code).trim();
  // La consommation et le compteur sont atomiques pour résister aux essais concurrents.
  const accepted = await sqlite.execute({
    args: [email, normalizedCode, action, now, MAX_VERIFICATION_ATTEMPTS],
    sql: "DELETE FROM verification_codes WHERE email = ? AND code = ? AND action = ? AND expires_at >= ? AND attempts < ? RETURNING email",
  });
  if (accepted.rows.length > 0) {
    return true;
  }

  const failedAttempt = await sqlite.execute({
    args: [email, action, normalizedCode, now, MAX_VERIFICATION_ATTEMPTS],
    sql: "UPDATE verification_codes SET attempts = attempts + 1 WHERE email = ? AND action = ? AND code != ? AND expires_at >= ? AND attempts < ? RETURNING attempts",
  });
  if (
    failedAttempt.rows.length > 0 &&
    Number(failedAttempt.rows[0][0]) >= MAX_VERIFICATION_ATTEMPTS
  ) {
    await sqlite.execute({
      args: [email, action],
      sql: "DELETE FROM verification_codes WHERE email = ? AND action = ?",
    });
  } else if (failedAttempt.rows.length === 0) {
    // Nettoie un code expiré ou déjà verrouillé.
    await sqlite.execute({
      args: [email, action, now, MAX_VERIFICATION_ATTEMPTS],
      sql: "DELETE FROM verification_codes WHERE email = ? AND action = ? AND (expires_at < ? OR attempts >= ?)",
    });
  }

  return false;
}

export { sqlite };
