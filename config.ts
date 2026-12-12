import { sqlite } from "https://esm.town/v/std/sqlite";
import { type NeonQueryFunction, neon } from "npm:@neondatabase/serverless";
import { jwtVerify, SignJWT } from "npm:jose";
import type {} from "./api-context.ts";
import {
  AccountBlockedError,
  AccountNotFoundError,
  AuthAuthorityUnavailableError,
  evaluateRevocationProbes,
} from "./auth-revocation.ts";

// ─────────────────────────────────────────────
// Config & Données
// ─────────────────────────────────────────────
export const JWT_EXPIRY = "7d";
// Miroir Deno de `lib/auth/password-hashing.ts` (runtime distinct, pas
// d'import possible) : les deux valeurs doivent rester à 12.
export const BCRYPT_ROUNDS = 12;
const MAX_VERIFICATION_ATTEMPTS = 5;

// ─────────────────────────────────────────────
// Rate limiting en mémoire (par clé : ip ou user)
// ─────────────────────────────────────────────
// La `Map` n'était jamais purgée : chaque IP, adresse e-mail ou compte testé
// laissait une entrée vivante jusqu'au recyclage du processus. Un attaquant
// pouvait donc faire croître la mémoire sans borne (DoS). Trois garde-fous :
// balayage périodique des fenêtres expirées, plafond d'entrées, et éviction
// FIFO des plus anciennes quand le plafond est atteint.
export const MAX_RATE_LIMIT_BUCKETS = 5000;
const RATE_LIMIT_SWEEP_INTERVAL_MS = 60_000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
let lastRateLimitSweepAt = 0;

function purgeExpiredRateBuckets(now: number): void {
  for (const [key, bucket] of rateBuckets) {
    if (now >= bucket.resetAt) rateBuckets.delete(key);
  }
  lastRateLimitSweepAt = now;
}

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): boolean {
  const now = Date.now();
  // Le balayage est opportuniste : au plus une fois par minute. Balayer à
  // chaque requête coûterait O(n) par appel une fois le plafond atteint ; le
  // plafond lui-même reste garanti par l'éviction FIFO ci-dessous.
  if (now - lastRateLimitSweepAt >= RATE_LIMIT_SWEEP_INTERVAL_MS) {
    purgeExpiredRateBuckets(now);
  }
  const bucket = rateBuckets.get(key);
  // `>=` et non `>` : à l'instant exact d'expiration la fenêtre est close, et
  // la fenêtre annoncée vaut `windowMs`, pas `windowMs + 1`.
  if (!bucket || now >= bucket.resetAt) {
    if (bucket) rateBuckets.delete(key);
    // `Map` conserve l'ordre d'insertion : la première clé est la plus ancienne.
    while (rateBuckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      const oldest = rateBuckets.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      rateBuckets.delete(oldest);
    }
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/** Nombre d'entrées vivantes — diagnostic et tests de bornage. */
export function rateLimitBucketCount(): number {
  return rateBuckets.size;
}

/** Réinitialise le seau local (tests isolés et rechargement à chaud). */
export function resetRateLimitBucketsForTests(): void {
  rateBuckets.clear();
  lastRateLimitSweepAt = 0;
}

/**
 * Limiteur PARTAGÉ (SQLite Val Town) pour les parcours de sécurité qui doivent
 * couvrir plusieurs isolates : connexion, inscription, vérification de code,
 * renvoi de code. Un compteur uniquement en mémoire se contourne en répartissant
 * les requêtes sur plusieurs instances.
 *
 * Politique d'indisponibilité : repli explicite sur le seau LOCAL (dégradé,
 * journalisé). Un attaquant ne gagne alors qu'un facteur « nombre d'isolates »,
 * jamais une absence totale de limite, et les utilisateurs légitimes ne sont
 * pas enfermés dehors par une panne de SQLite.
 */
export async function rateLimitShared(
  key: string,
  limit: number,
  windowMs: number
): Promise<boolean> {
  const now = Date.now();
  const resetAt = now + windowMs;
  try {
    await initSQLite();
    const result = await sqlite.execute({
      args: [key, resetAt, now, now, resetAt],
      sql: `INSERT INTO request_rate_limits (bucket_key, hits, reset_at)
            VALUES (?, 1, ?)
            ON CONFLICT(bucket_key) DO UPDATE SET
              hits = CASE WHEN request_rate_limits.reset_at <= ? THEN 1 ELSE request_rate_limits.hits + 1 END,
              reset_at = CASE WHEN request_rate_limits.reset_at <= ? THEN ? ELSE request_rate_limits.reset_at END
            RETURNING hits`,
    });
    const hits = Number(result?.rows?.[0]?.[0] ?? 1);
    return hits <= limit;
  } catch (error) {
    console.error(
      "[ratelimit] Limiteur partagé indisponible, repli local:",
      error instanceof Error ? error.message : String(error)
    );
    return rateLimit(key, limit, windowMs);
  }
}

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[0-9a-f:]+$/i;

function normalizeIp(value: string | undefined): string | null {
  const raw = String(value || "").trim();
  if (!raw) return null;
  let candidate = raw;
  if (candidate.startsWith("[")) {
    const closing = candidate.indexOf("]");
    candidate = closing > 0 ? candidate.slice(1, closing) : candidate;
  } else if (candidate.includes(":")) {
    // « 198.51.100.4:8080 » : le suffixe est un port, pas une adresse IPv6.
    const lastColon = candidate.lastIndexOf(":");
    const hostPart = candidate.slice(0, lastColon);
    const portPart = candidate.slice(lastColon + 1);
    if (IPV4_RE.test(hostPart) && /^\d+$/.test(portPart)) {
      candidate = hostPart;
    }
  }
  candidate = candidate.trim();
  if (IPV4_RE.test(candidate)) {
    const octets = candidate.split(".").map(Number);
    if (octets.every((o) => Number.isInteger(o) && o >= 0 && o <= 255)) {
      return candidate;
    }
    return null;
  }
  if (IPV6_RE.test(candidate) && candidate.includes(":")) {
    return candidate.toLowerCase();
  }
  return null;
}

const DEFAULT_TRUSTED_PROXY_COUNT = 1;

/**
 * Lit `TRUSTED_PROXY_COUNT`. Toute valeur absente, non entière ou < 1 retombe
 * sur 1 : une topologie illisible ne doit jamais élargir la confiance accordée
 * à l'en-tête.
 */
export function resolveTrustedProxyCount(
  raw: string | null | undefined = (globalThis as any).Deno?.env?.get?.(
    "TRUSTED_PROXY_COUNT"
  ) ??
    (typeof process === "undefined"
      ? undefined
      : process.env?.TRUSTED_PROXY_COUNT)
): number {
  const parsed = Number.parseInt(String(raw ?? "").trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return DEFAULT_TRUSTED_PROXY_COUNT;
  }
  return parsed;
}

/**
 * Adresse cliente fail-closed pour les limites de sécurité (contrat aligné sur
 * `lib/net/client-ip.ts`).
 *
 * L'en-tête `x-forwarded-for` est rejeté en entier dès qu'une entrée n'est pas
 * une IP valide ou que la chaîne est plus courte que `TRUSTED_PROXY_COUNT`,
 * puis on retombe sur `x-real-ip` puis `"unknown"`. Sinon on extrait la k-ième
 * IP en partant de la fin (`k = TRUSTED_PROXY_COUNT`).
 */
export function clientIp(
  c: any,
  trustedProxyCount: number = resolveTrustedProxyCount()
): string {
  const depth =
    Number.isSafeInteger(trustedProxyCount) && trustedProxyCount >= 1
      ? trustedProxyCount
      : DEFAULT_TRUSTED_PROXY_COUNT;
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((part: string) => part.trim());
    if (parts.length >= depth) {
      const normalized = parts.map((part: string) => normalizeIp(part));
      if (
        normalized.every((value: string | null): value is string =>
          Boolean(value)
        )
      ) {
        const candidate = normalized.at(-depth);
        if (candidate !== undefined) {
          return candidate;
        }
      }
    }
  }
  return normalizeIp(c.req.header("x-real-ip")) || "unknown";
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

/** Ordre strict des forfaits : Free < Plus < Pro < Max. */
export const TIER_ORDER: readonly Tier[] = ["Free", "Plus", "Pro", "Max"];

/**
 * Rang du forfait (Free = 0). Sert à refuser une RÉTROGRADATION par code :
 * un compte Max qui saisit un code Plus ne doit pas descendre.
 */
export function getTierRank(tier?: string | null): number {
  const index = TIER_ORDER.indexOf(normalizeTier(tier));
  return index < 0 ? 0 : index;
}

// Limites de tokens mAI hebdomadaires (Input + Output)
export const TIER_LIMITS: Record<Tier, number> = {
  Free: 10_000_000,
  Max: 50_000_000,
  Plus: 20_000_000,
  Pro: 30_000_000,
};

export function getTierMaiTokenLimit(tier?: string | null): number {
  return TIER_LIMITS[normalizeTier(tier)];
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
export function legacyIdentityMatchEnabled(): boolean {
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
 * Résout les variantes d'identifiant autorisées pour la lecture de compteurs
 * historiques (`user_quota_boosts`, `weekly_speech_usage`,
 * `mprojects_daily_image_usage`).
 *
 * Par défaut, seul l'identifiant canonique (`users.id`) est retenu ; l'e-mail
 * et le pseudonyme ne sont ajoutés que si `CHAT_OWNER_LEGACY_MATCH=true`.
 */
export async function resolveReadOwnerIds(
  sql: any,
  userId: string | number | null | undefined
): Promise<string[]> {
  if (!userId) return [];
  const ownerIds = new Set<string>([String(userId)]);
  if (!sql || !legacyIdentityMatchEnabled()) {
    return [...ownerIds];
  }
  try {
    const identities = await sql`
      SELECT id::text AS id, email, username
      FROM users
      WHERE id::text = ${userId}::text
         OR email = ${userId}::text
         OR username = ${userId}::text
      ORDER BY (id::text = ${userId}::text) DESC
      LIMIT 1
    `;
    const identity = identities[0];
    if (identity) {
      for (const value of [identity.id, identity.email, identity.username]) {
        if (value) ownerIds.add(String(value));
      }
    }
  } catch {
    // Tolérant : l'identifiant canonique seul reste retenu.
  }
  return [...ownerIds];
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
    const ownerIds = await resolveReadOwnerIds(sql, userId);
    const rows = await sql`
      SELECT COALESCE(SUM(boost_amount), 0) as total_boost
      FROM user_quota_boosts
      WHERE (
        user_id = 'all'
        OR user_id = ANY(${ownerIds}::text[])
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

export function getTierDailyImageLimit(tier?: string | null): number {
  return TIER_DAILY_IMAGE_LIMITS[normalizeTier(tier)];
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

/** Limite quotidienne de stories. `null` = illimité (Max) : aucune vérification. */
export function getTierDailyStoryLimit(tier?: string | null): number | null {
  return TIER_DAILY_STORY_LIMITS[normalizeTier(tier)];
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

export function getDb() {
  const rawUrl =
    (typeof (globalThis as any).Deno === "undefined"
      ? null
      : (globalThis as any).Deno.env?.get("DATABASE_URL")) ||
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

export function getJwtSecret(): Uint8Array {
  const denoSecret =
    typeof Deno === "undefined"
      ? null
      : Deno.env.get("MAI_JWT_SECRET") || Deno.env.get("JWT_SECRET");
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

// ─────────────────────────────────────────────
// Helpers d'authentification & Utilitaires
// ─────────────────────────────────────────────
export async function signToken(
  payload: Record<string, unknown>
): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(JWT_EXPIRY)
    .sign(getJwtSecret());
}

/**
 * Empreinte SHA-256 d'un jeton de session.
 *
 * La liste noire et `connected_devices` ne doivent plus contenir de JWT en
 * clair : une fuite de base permettait de rejouer n'importe quelle session.
 * Le hachage est calculé avec WebCrypto, disponible en Deno comme en Node.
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
 * Lit le `jti` d'un JWT déjà vérifié. Utilisé au moment de l'émission pour
 * enregistrer l'appareil sans conserver le jeton.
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
  // Valider d’abord la signature et l’expiration : aucun accès réseau pour un JWT invalide.
  const { payload } = await jwtVerify(token, getJwtSecret(), {
    requiredClaims: ["exp"],
  });

  // Valeurs recherchées dans la liste noire : le jeton brut (entrées
  // historiques), son empreinte SHA-256 et son `jti` (révocation par appareil).
  const fingerprint = tokenFingerprintLabel(await hashSessionToken(token));
  const jti =
    typeof payload.jti === "string" && payload.jti
      ? tokenJtiLabel(payload.jti)
      : "jti:";
  const revocationKeys = [token, fingerprint, jti];

  // Une seule autorité « révoqué » suffit. Une autorité muette rend l'état
  // INCONNU : le jeton n'est alors jamais accepté sur sa seule signature, et
  // l'appelant reçoit une erreur temporaire (503) au lieu d'un refus définitif.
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
          WHERE token IN (${revocationKeys[0]}, ${revocationKeys[1]}, ${revocationKeys[2]})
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

  // L'état du compte est vérifié à chaque usage du jeton : un blocage ou une
  // suppression ne dépend ni de la liste noire ni de l'expiration.
  const subject = payload.sub ? String(payload.sub) : "";
  if (subject) {
    try {
      const sql = getDb();
      // L'identité exacte gagne toujours. Les variantes ne sont interrogées
      // qu'en mode legacy, avec un ordre déterministe : `LIMIT 1` sans
      // `ORDER BY` pouvait retenir un compte homonyme arbitraire.
      const users = legacyIdentityMatchEnabled()
        ? await sql`
            SELECT is_blocked, COALESCE(token_version, 0) AS token_version FROM users
            WHERE id::text = ${subject}::text
               OR username = ${subject}::text
               OR email = ${subject}::text
            ORDER BY (id::text = ${subject}::text) DESC
            LIMIT 1
          `
        : await sql`
            SELECT is_blocked, COALESCE(token_version, 0) AS token_version FROM users
            WHERE id::text = ${subject}::text
            LIMIT 1
          `;
      if (users.length === 0) {
        // Jeton signé d'un compte supprimé : refus définitif (401), sinon un
        // `sub` orphelin gardait l'accès pendant 7 jours.
        throw new AccountNotFoundError();
      }
      if (users[0].is_blocked === true) {
        throw new AccountBlockedError();
      }
      // Version de session : un mot de passe changé, un blocage ou une
      // déconnexion globale incrémentent `users.token_version`. Un jeton émis
      // avant porte une version périmée et ne vaut plus rien.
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
 * Révocation d'un jeton par valeur brute — API historique conservée.
 *
 * Elle n'écrit plus le JWT en clair : seule son empreinte (et son `jti`) entre
 * en liste noire, comme pour `blacklistSessionToken`.
 */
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

/**
 * Écrit une valeur de révocation dans les deux autorités (SQLite Val Town et
 * PostgreSQL). Une seule réponse « révoqué » suffit à refuser un jeton ; en
 * revanche une autorité muette ne vaut jamais « non révoqué » (cf. verifyToken).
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
  // Fail-closed : si AUCUNE autorité n'a enregistré la révocation, l'appelant
  // doit le savoir. Continuer en silence laissait un jeton compromis actif.
  if (!recorded) {
    throw new Error(
      "Révocation impossible : aucune autorité de liste noire n'a répondu."
    );
  }
}

/**
 * Révoque UNE session par son jeton, sans jamais persister le JWT.
 *
 * Seules l'empreinte SHA-256 et, si elle est connue, l'identifiant de session
 * (`jti`) entrent dans la liste noire. C'est le point d'entrée unique que
 * `devices.ts` doit utiliser — l'ancien code n'écrivait que dans SQLite, ignoré
 * par la résolution de session Next.
 */
export async function blacklistSessionToken(
  token: string,
  jti?: string | null
): Promise<void> {
  if (!token) return;
  const fingerprint = tokenFingerprintLabel(await hashSessionToken(token));
  await blacklistTokenValue(fingerprint);
  if (jti) {
    await blacklistTokenValue(tokenJtiLabel(jti));
  }
}

/**
 * Révoque une ligne de `connected_devices` telle qu'elle est stockée :
 * l'empreinte (`sha256:…`) ou, pour les entrées historiques, le JWT brut.
 *
 * Le jeton n'est PAS rehaché ici : la valeur persistée est déjà l'identifiant
 * de révocation. C'est l'entrée utilisée par `DELETE /v1/devices/:id`.
 */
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
 * Révoque TOUTES les sessions d'un compte : incrémente `users.token_version`
 * (les jetons déjà émis portent l'ancienne version) puis met en liste noire
 * chaque appareil enregistré.
 *
 * `keepToken` (facultatif) permet de conserver la session courante lors d'une
 * déconnexion « tous les autres appareils ».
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
    // `token_version` est l'autorité de révocation : sans son incrément, TOUS
    // les jetons émis restent valides. L'erreur remonte (fail-closed).
    console.error("[revocation] incrément de users.token_version impossible:", {
      message: error instanceof Error ? error.message : String(error),
    });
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
      // Les entrées historiques portent le JWT brut (déjà en base), les
      // nouvelles portent l'empreinte : `verifyToken` reconnaît les deux.
      await blacklistTokenValue(String(stored));
      if (row.token_jti) {
        await blacklistTokenValue(tokenJtiLabel(String(row.token_jti)));
      }
    }

    if (options?.deleteDevices !== false) {
      await sql`DELETE FROM connected_devices WHERE user_id = ${userId}::text`;
    }
  } catch (error) {
    // Auxiliaire : la version de session a déjà invalidé les jetons. On trace
    // l'incohérence (lignes d'appareils résiduelles) sans bloquer l'appelant.
    console.error(
      "[revocation] mise en liste noire des appareils incomplète:",
      { message: error instanceof Error ? error.message : String(error) }
    );
  }

  return nextVersion;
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

/**
 * Entier uniforme dans `[min, max]`.
 *
 * L'ancien calcul `randomValue = uint32 / 0xffffffff` pouvait valoir exactement
 * `1` (puis `Math.floor(min + range)` sortait de la borne) et n'était pas
 * uniforme sur la plage. Le tirage par rejet écarte les valeurs qui
 * dépasseraient le plus grand multiple exact de la plage.
 */
export function randomIntInclusive(min: number, max: number): number {
  if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
    throw new RangeError("randomIntInclusive: bornes invalides");
  }
  const range = max - min + 1;
  const rejectionLimit = Math.floor(0x1_00_00_00_00 / range) * range;
  let value = 0;
  do {
    value = crypto.getRandomValues(new Uint32Array(1))[0];
  } while (value >= rejectionLimit);
  return min + (value % range);
}

/** Code numérique à `length` chiffres, jamais plus court (zéros de tête). */
export function generateNumericCode(length: number): string {
  const min = 10 ** (length - 1);
  const max = 10 ** length - 1;
  return String(randomIntInclusive(min, max)).padStart(length, "0");
}

const VERIFICATION_CODE_TTL_MS = 10 * 60_000;
// Un appel rapproché à /register ne doit ni changer le code déjà envoyé, ni
// remettre le compteur d'essais à zéro.
const VERIFICATION_CODE_COOLDOWN_MS = 60_000;

export async function generateVerificationCode(
  email: string,
  action: string
): Promise<string | null> {
  // Assure que les tables SQLite existent (retry si l'init au démarrage a échoué)
  await initSQLite();

  const current = await sqlite.execute({
    args: [email, action],
    sql: "SELECT code, attempts, expires_at FROM verification_codes WHERE email = ? AND action = ?",
  });
  if (current.rows.length > 0) {
    const [currentCode, attemptsRaw, expiresAtRaw] = current.rows[0] as any[];
    const attempts = Number(attemptsRaw || 0);
    const expiresAtMs = new Date(String(expiresAtRaw)).getTime();
    const stillValid = Number.isFinite(expiresAtMs) && expiresAtMs > Date.now();

    // Verrou d'essais encore vivant : ne JAMAIS réémettre un code, sinon
    // l'appelant rejouerait cinq essais à volonté.
    if (stillValid && attempts >= MAX_VERIFICATION_ATTEMPTS) {
      return null;
    }

    // Cooldown : le code déjà émis est renvoyé tel quel, compteur intact.
    const issuedAtMs = expiresAtMs - VERIFICATION_CODE_TTL_MS;
    if (
      stillValid &&
      Number.isFinite(issuedAtMs) &&
      Date.now() - issuedAtMs < VERIFICATION_CODE_COOLDOWN_MS
    ) {
      return String(currentCode);
    }
  }

  const isDeletion = action === "delete_account";
  const length = isDeletion ? 8 : 6;
  const code = generateNumericCode(length);
  const expiresAt = new Date(
    Date.now() + VERIFICATION_CODE_TTL_MS
  ).toISOString();
  const now = new Date().toISOString();

  // `ON CONFLICT` (et non `INSERT OR REPLACE`) : le compteur d'essais survit à
  // une réémission tant que la fenêtre courante est vivante. Il n'est remis à
  // zéro qu'après EXPIRATION, c'est-à-dire au début d'une nouvelle fenêtre.
  await sqlite.execute({
    args: [email, code, action, expiresAt, now],
    sql: `INSERT INTO verification_codes (email, code, action, expires_at, attempts)
          VALUES (?, ?, ?, ?, 0)
          ON CONFLICT(email, action) DO UPDATE SET
            code = excluded.code,
            expires_at = excluded.expires_at,
            attempts = CASE WHEN verification_codes.expires_at <= ? THEN 0 ELSE verification_codes.attempts END`,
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
  const code = generateNumericCode(length);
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
    // La ligne verrouillée est CONSERVÉE jusqu'à expiration : la supprimer
    // permettait à un nouvel appel à /register de repartir de zéro et de
    // relancer cinq essais sur une adresse qui n'est pas la sienne.
  } else if (failedAttempt.rows.length === 0) {
    // Nettoie uniquement les codes EXPIRÉS. Un code verrouillé (attempts >=
    // MAX) est conservé jusqu'à son expiration : le supprimer ici rouvrirait
    // la fenêtre d'essais au prochain /register.
    await sqlite.execute({
      args: [email, action, now],
      sql: "DELETE FROM verification_codes WHERE email = ? AND action = ? AND expires_at < ?",
    });
  }

  return false;
}

export { sqlite };
