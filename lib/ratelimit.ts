import { createHash } from "node:crypto";

import { getRedisClient } from "@/lib/cache/redis-client";
import { isProductionEnvironment } from "@/lib/constants";
import { ChatbotError } from "@/lib/errors";
import { isServerlessPreview } from "@/lib/runtime/platform";

const _MAX_MESSAGES = 10;
const TTL_SECONDS = 60 * 60;

export type ChatRateLimitScope = "chat" | "code";

const CHAT_RATE_LIMITS: Record<
  ChatRateLimitScope,
  { ip: number; user: number }
> = {
  chat: { ip: 200, user: 120 },
  code: { ip: 500, user: 300 },
};

// ─── Indisponibilité de l'infrastructure de limitation ───────────────────────
//
// En production, les seaux mémoire sont locaux à chaque instance serverless :
// avec N instances, les limites effectives sont multipliées par N (CWE-770).
// Ils ne sont donc PLUS un repli silencieux : Redis est obligatoire, et son
// absence fait échouer les routes qui dépensent (chat IA, génération d'images,
// contournement de maintenance). Les autres routes gardent un repli borné,
// explicitement journalisé et resserré, pour ne pas rendre tout le produit
// indisponible à cause d'un compteur.

const RATE_LIMIT_UNAVAILABLE_MESSAGE =
  "Le service de limitation de débit est momentanément indisponible. " +
  "Réessayez dans quelques minutes.";

export class RateLimitUnavailableError extends Error {
  readonly code = "rate_limit_unavailable";

  constructor(message = RATE_LIMIT_UNAVAILABLE_MESSAGE) {
    super(message);
    this.name = "RateLimitUnavailableError";
  }
}

// Plafond de secours volontairement bas : il ne doit jamais élargir le budget
// d'une route non critique, seulement le réduire pendant l'incident.
const PRODUCTION_FALLBACK_MAX_ATTEMPTS = 5;
const INCIDENT_LOG_INTERVAL_MS = 60_000;
let lastIncidentLogAt = 0;

function logRateLimitIncident(scope: string): void {
  const now = Date.now();
  if (now - lastIncidentLogAt < INCIDENT_LOG_INTERVAL_MS) {
    return;
  }
  lastIncidentLogAt = now;
  console.error(
    `[ratelimit] INCIDENT INFRASTRUCTURE (${scope}) : Redis indisponible en production. ` +
      "Les routes critiques échouent en fail-closed ; les autres appliquent un plafond de secours conservateur."
  );
}

function productionFallbackPolicy(policy: BucketPolicy): BucketPolicy {
  return {
    limit: Math.max(
      1,
      Math.min(policy.limit, PRODUCTION_FALLBACK_MAX_ATTEMPTS)
    ),
    windowSeconds: policy.windowSeconds,
  };
}

if (isProductionEnvironment && !process.env.REDIS_URL) {
  if (isServerlessPreview()) {
    console.warn(
      "[ratelimit] Preview serverless (Cloudflare/Netlify) sans REDIS_URL : repli mémoire borné par isolat actif."
    );
  } else {
    console.error(
      "[ratelimit] CRITIQUE : REDIS_URL est absent en production. Sans Redis, " +
        "les limites par instance sont contournables par distribution (CWE-770) : " +
        "le chat IA, la génération d'images et le contournement de maintenance " +
        "répondront 503 au lieu de servir un quota élargi."
    );
  }
}

// Repli en mémoire borné (évite d'interroger Neon à chaque message lorsque
// Redis est absent, en cours d'initialisation ou en erreur).
function enforceMemoryChatRateLimit(
  ip: string | undefined,
  userId?: string,
  scope: ChatRateLimitScope = "chat"
): void {
  const limits = CHAT_RATE_LIMITS[scope];
  const now = Date.now();
  if (userId) {
    const userCheck = checkMemoryBucket(
      `${scope}:user:${userId}`,
      { limit: limits.user, windowSeconds: TTL_SECONDS },
      now
    );
    if (!userCheck.allowed) {
      throw new ChatbotError("rate_limit:chat");
    }
  }
  if (ip) {
    const ipCheck = checkMemoryBucket(
      `${scope}:ip:${ip}`,
      { limit: limits.ip, windowSeconds: TTL_SECONDS },
      now
    );
    if (!ipCheck.allowed) {
      throw new ChatbotError("rate_limit:chat");
    }
  }
}

function unwrapRedisEntry(entry: unknown): unknown {
  if (Array.isArray(entry) && entry.length >= 2) {
    if (entry[0] !== null && entry[0] !== undefined) {
      throw entry[0];
    }
    return entry[1];
  }
  return entry;
}

function toRedisNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

/**
 * Parse par position d'émission le MULTI `[INCR user, EXPIRE user, INCR ip, EXPIRE ip]`
 * (BUG-13) : l'ancien parsing ignorait la position et lisait le retour 0/1
 * d'EXPIRE comme compteur IP.
 */
export function parseIpMultiResults(
  rawResults: unknown,
  hasUser: boolean,
  hasIp: boolean
): { ipCount: number | null; userCount: number | null } {
  if (!Array.isArray(rawResults)) {
    return { ipCount: null, userCount: null };
  }
  if (hasUser && hasIp) {
    return {
      ipCount: toRedisNumber(unwrapRedisEntry(rawResults[2])),
      userCount: toRedisNumber(unwrapRedisEntry(rawResults[0])),
    };
  }
  if (hasUser) {
    return {
      ipCount: null,
      userCount: toRedisNumber(unwrapRedisEntry(rawResults[0])),
    };
  }
  if (hasIp) {
    return {
      ipCount: toRedisNumber(unwrapRedisEntry(rawResults[0])),
      userCount: null,
    };
  }
  return { ipCount: null, userCount: null };
}

/**
 * Parse par position d'émission le MULTI `[INCR key, EXPIRE key, TTL key]`
 * (BUG-13) : `TTL` est à l'index 2, pas 1.
 */
export function parseBucketMultiResults(
  rawResults: unknown,
  fallbackWindowSeconds: number
): { count: number; ttl: number } {
  if (!Array.isArray(rawResults)) {
    return { count: 0, ttl: fallbackWindowSeconds };
  }
  const count = toRedisNumber(unwrapRedisEntry(rawResults[0])) ?? 0;
  const rawTtl = toRedisNumber(unwrapRedisEntry(rawResults[2]));
  const ttl = rawTtl !== null && rawTtl > 0 ? rawTtl : fallbackWindowSeconds;
  return { count, ttl };
}

export async function checkIpRateLimit(
  ip: string | undefined,
  userId?: string,
  scope: ChatRateLimitScope = "chat"
) {
  const limits = CHAT_RATE_LIMITS[scope];
  // En dev, on rate-limit aussi si REDIS_URL présent (évite bypass)
  const shouldCheck = isProductionEnvironment || !!process.env.REDIS_URL;
  if (!shouldCheck) {
    return;
  }

  const redis = await getRedisClient();
  const hasRedis = !!redis?.isReady;

  if (!hasRedis) {
    if (isProductionEnvironment && !isServerlessPreview()) {
      logRateLimitIncident(scope);
      throw new RateLimitUnavailableError();
    }
    enforceMemoryChatRateLimit(ip, userId, scope);
    return;
  }

  const userKey = `rate:${scope}:user:${userId}`;
  const ipKey = `ip-rate-limit:${scope}:${ip}`;

  try {
    const multi = redis?.multi();
    if (userId) {
      multi.incr(userKey);
      multi.expire(userKey, TTL_SECONDS, "NX" as any);
    }
    if (ip) {
      multi.incr(ipKey);
      multi.expire(ipKey, TTL_SECONDS, "NX" as any);
    }
    const rawResults = (await multi.exec()) as unknown as unknown[];
    const { ipCount, userCount } = parseIpMultiResults(
      rawResults,
      Boolean(userId),
      Boolean(ip)
    );

    if (typeof userCount === "number" && userCount > limits.user) {
      throw new ChatbotError("rate_limit:chat");
    }
    if (typeof ipCount === "number" && ipCount > limits.ip) {
      throw new ChatbotError("rate_limit:chat");
    }
  } catch (error) {
    if (error instanceof ChatbotError) {
      throw error;
    }
    if (error instanceof RateLimitUnavailableError) {
      throw error;
    }
    if (isProductionEnvironment && !isServerlessPreview()) {
      logRateLimitIncident(scope);
      throw new RateLimitUnavailableError();
    }
    console.warn(
      `[ratelimit] Échec Redis pour le rate limit ${scope}, repli mémoire:`,
      error instanceof Error ? error.message : error
    );
    enforceMemoryChatRateLimit(ip, userId, scope);
  }
}

// Alias pour compat
export const checkUserRateLimit = checkIpRateLimit;

// ─────────────────────────────────────────────
// Rate limiting des Server Actions d'authentification
// ─────────────────────────────────────────────

export type AuthRateLimitAction =
  | "cli_browser_approve"
  | "cli_browser_poll"
  | "cli_browser_start"
  | "cli_refresh"
  | "login"
  | "oauth_start"
  | "passkey_verify"
  | "verify_login"
  | "verify_totp"
  | "register"
  | "verify_register"
  | "resend_code";

type BucketPolicy = { limit: number; windowSeconds: number };

const AUTH_RATE_LIMITS: Record<
  AuthRateLimitAction,
  { identifier: BucketPolicy; ip: BucketPolicy }
> = {
  cli_browser_approve: {
    identifier: { limit: 20, windowSeconds: 900 },
    ip: { limit: 40, windowSeconds: 900 },
  },
  cli_browser_poll: {
    identifier: { limit: 180, windowSeconds: 900 },
    ip: { limit: 180, windowSeconds: 900 },
  },
  cli_browser_start: {
    identifier: { limit: 20, windowSeconds: 900 },
    ip: { limit: 20, windowSeconds: 900 },
  },
  cli_refresh: {
    identifier: { limit: 120, windowSeconds: 900 },
    ip: { limit: 120, windowSeconds: 900 },
  },
  login: {
    identifier: { limit: 5, windowSeconds: 600 },
    ip: { limit: 20, windowSeconds: 3600 },
  },
  oauth_start: {
    identifier: { limit: 20, windowSeconds: 900 },
    ip: { limit: 40, windowSeconds: 900 },
  },
  passkey_verify: {
    identifier: { limit: 10, windowSeconds: 600 },
    ip: { limit: 30, windowSeconds: 3600 },
  },
  register: {
    identifier: { limit: 3, windowSeconds: 3600 },
    ip: { limit: 5, windowSeconds: 3600 },
  },
  resend_code: {
    identifier: { limit: 3, windowSeconds: 900 },
    ip: { limit: 10, windowSeconds: 3600 },
  },
  verify_login: {
    identifier: { limit: 10, windowSeconds: 600 },
    ip: { limit: 30, windowSeconds: 3600 },
  },
  verify_register: {
    identifier: { limit: 10, windowSeconds: 600 },
    ip: { limit: 30, windowSeconds: 3600 },
  },
  // Challenge 2FA TOTP au login : verrouillage après 5 échecs / 10 min.
  verify_totp: {
    identifier: { limit: 5, windowSeconds: 600 },
    ip: { limit: 20, windowSeconds: 3600 },
  },
};

export type AuthRateLimitResult =
  { allowed: true } | { allowed: false; retryAfterSeconds: number };

// Repli mémoire (fenêtre fixe) : actif quand Redis est absent/indisponible,
// pour ne jamais laisser les actions d'auth sans aucune protection.
const memoryBuckets = new Map<string, { count: number; resetAt: number }>();
// Plafond dur du repli mémoire : sans éviction, un attaquant qui fait varier la
// clé (IP, identifiant) faisait croître la Map sans borne jusqu'à l'OOM — un
// déni de service déclenché par le rate-limit lui-même. `Map` conserve l'ordre
// d'insertion : la première clé est la plus ancienne.
const MEMORY_BUCKETS_MAX = 10_000;

function setMemoryBucket(
  key: string,
  value: { count: number; resetAt: number }
): void {
  if (memoryBuckets.size >= MEMORY_BUCKETS_MAX && !memoryBuckets.has(key)) {
    const now = Date.now();
    for (const [candidate, entry] of memoryBuckets) {
      if (now >= entry.resetAt) {
        memoryBuckets.delete(candidate);
      }
    }
  }
  while (memoryBuckets.size >= MEMORY_BUCKETS_MAX && !memoryBuckets.has(key)) {
    const oldest = memoryBuckets.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    memoryBuckets.delete(oldest);
  }
  memoryBuckets.set(key, value);
}

function checkMemoryBucket(
  key: string,
  policy: BucketPolicy,
  now: number
): AuthRateLimitResult {
  const entry = memoryBuckets.get(key);
  if (!entry || now >= entry.resetAt) {
    setMemoryBucket(key, {
      count: 1,
      resetAt: now + policy.windowSeconds * 1000,
    });
    if (memoryBuckets.size > MEMORY_BUCKETS_MAX) {
      for (const [k, v] of memoryBuckets) {
        if (now >= v.resetAt) {
          memoryBuckets.delete(k);
        }
      }
    }
    return { allowed: true };
  }
  entry.count += 1;
  if (entry.count > policy.limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true };
}

function hashIdentifier(identifier: string): string {
  return createHash("sha256")
    .update(identifier.toLowerCase().trim())
    .digest("hex")
    .slice(0, 32);
}

async function checkRedisBucket(
  key: string,
  policy: BucketPolicy
): Promise<AuthRateLimitResult | null> {
  const redis = await getRedisClient();
  if (!redis?.isReady) {
    return null;
  }
  try {
    const multi = redis.multi();
    multi.incr(key);
    multi.expire(key, policy.windowSeconds, "NX" as any);
    multi.ttl(key);
    const results = (await multi.exec()) as unknown as unknown[];
    const { count, ttl } = parseBucketMultiResults(
      results,
      policy.windowSeconds
    );
    if (count > policy.limit) {
      return { allowed: false, retryAfterSeconds: Math.max(1, ttl) };
    }
    return { allowed: true };
  } catch (error) {
    console.warn(
      "[ratelimit] Échec Redis pour l'auth, repli mémoire:",
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

async function checkBucket(
  key: string,
  policy: BucketPolicy,
  options?: { critical?: boolean; scope?: string }
): Promise<AuthRateLimitResult> {
  const redisResult = await checkRedisBucket(key, policy);
  if (redisResult) {
    return redisResult;
  }
  if (isProductionEnvironment) {
    logRateLimitIncident(options?.scope ?? "bucket");
    if (options?.critical && !isServerlessPreview()) {
      throw new RateLimitUnavailableError();
    }
    return checkMemoryBucket(key, productionFallbackPolicy(policy), Date.now());
  }
  return checkMemoryBucket(key, policy, Date.now());
}

/**
 * Seau nommé pour un appelant hors des familles auth/API — aujourd'hui le
 * backend Vibe (connexion, inscription, vérification de code, messages mAI,
 * indicateur de frappe).
 *
 * Passe par le MÊME moteur que le reste du produit : Redis partagé, et un
 * repli mémoire borné (5 essais en production) qui est journalisé. Le repli
 * n'est jamais « autorisé sans limite » : c'est précisément ce que le stub
 * SQLite de Vibe faisait, en laissant passer chaque requête.
 */
export function clearKeyedRateLimitsForTests(): void {
  memoryBuckets.clear();
}

export async function checkKeyedRateLimit(params: {
  critical?: boolean;
  key: string;
  limit: number;
  scope?: string;
  windowSeconds: number;
}): Promise<AuthRateLimitResult> {
  return await checkBucket(
    params.key,
    { limit: params.limit, windowSeconds: params.windowSeconds },
    { critical: params.critical, scope: params.scope ?? "vibe" }
  );
}

export async function checkAuthRateLimit(params: {
  action: AuthRateLimitAction;
  identifier?: string;
  ip?: string;
}): Promise<AuthRateLimitResult> {
  const { action, identifier, ip } = params;
  const policies = AUTH_RATE_LIMITS[action];

  if (identifier?.trim()) {
    const result = await checkBucket(
      `auth:${action}:id:${hashIdentifier(identifier)}`,
      policies.identifier
    );
    if (!result.allowed) {
      return result;
    }
  }

  if (ip && ip !== "unknown") {
    const result = await checkBucket(`auth:${action}:ip:${ip}`, policies.ip);
    if (!result.allowed) {
      return result;
    }
  }

  return { allowed: true };
}

// ─── Conversations sécurisées ─────────────────────────────────────────────
//
// Le PIN est court (4 à 6 chiffres) : sans limitation, un visiteur pourrait
// épuiser l'espace en quelques secondes. Le seau est indexé par conversation
// ET par utilisateur : un visiteur ne peut pas verrouiller les autres, et un
// propriétaire qui se trompe cinq fois attend la fenêtre suivante. Le même
// seau couvre la vérification du PIN actuel lors d'un changement/retrait.
const CHAT_PIN_ATTEMPT_POLICY: BucketPolicy = {
  limit: 5,
  windowSeconds: 15 * 60,
};
const CHAT_PIN_RESET_SEND_POLICY: BucketPolicy = {
  limit: 5,
  windowSeconds: 60 * 60,
};

function chatPinAttemptKey(chatId: string, userId: string): string {
  return `chat-pin:attempt:${hashIdentifier(`${chatId}:${userId}`)}`;
}

export async function checkChatPinAttempt({
  chatId,
  userId,
}: {
  chatId: string;
  userId: string;
}): Promise<AuthRateLimitResult> {
  return await checkBucket(
    chatPinAttemptKey(chatId, userId),
    CHAT_PIN_ATTEMPT_POLICY
  );
}

// Un PIN correct remet le compteur à zéro : un utilisateur qui se trompe deux
// fois puis réussit ne doit pas rester pénalisé pour la fenêtre suivante.
export async function resetChatPinAttempt({
  chatId,
  userId,
}: {
  chatId: string;
  userId: string;
}): Promise<void> {
  const key = chatPinAttemptKey(chatId, userId);
  memoryBuckets.delete(key);
  const redis = await getRedisClient();
  if (redis?.isReady) {
    try {
      await redis.del(key);
    } catch (error) {
      console.warn(
        "[ratelimit] Échec de remise à zéro du seau PIN:",
        error instanceof Error ? error.message : error
      );
    }
  }
}

export async function checkChatPinResetSend({
  chatId,
  userId,
}: {
  chatId: string;
  userId: string;
}): Promise<AuthRateLimitResult> {
  return await checkBucket(
    `chat-pin:reset:${hashIdentifier(`${chatId}:${userId}`)}`,
    CHAT_PIN_RESET_SEND_POLICY
  );
}
//
// `checkIpRateLimit` ne couvre que le Chat et l'Agent (routes partagées avec
// le runtime). Les autres routes qui déclenchent une dépense — génération
// d'image, synthèse vocale, traduction, résumé mémoire — en étaient exemptes,
// alors qu'elles consomment le quota de l'utilisateur.
//
// Même mécanique que l'authentification : deux seaux (utilisateur, IP), Redis
// avec repli mémoire borné, seuils regroupés ici pour rester lisibles.
export type ApiRateLimitAction =
  | "article_comment"
  | "article_comment_vote"
  | "image_generation"
  | "image_proxy"
  | "audio_generation"
  | "integration_token"
  | "memory_import"
  | "memory_summary"
  | "message_execute"
  | "mcp_create"
  | "mcp_test"
  | "file_upload"
  | "github_proxy"
  | "chat_bulk"
  | "connector_sync"
  | "deep_research"
  | "web_search"
  | "quizzly_report"
  | "plan_upgrade_code"
  | "plan_downgrade"
  | "passkey_manage"
  | "profile_credentials"
  | "totp_manage"
  | "music_write"
  | "chat_mutation"
  | "apps_write";

type ApiRateLimitResult =
  { allowed: true } | { allowed: false; retryAfterSeconds: number };

// Actions qui dépensent réellement (appel modèle payant, image) : pendant un
// incident Redis, elles refusent plutôt que de servir un budget élargi par le
// nombre d'instances. `web_search` conserve son plafond de secours resserré
// (vérifié par tests/unit/ratelimit-fail-closed.test.ts).
const CRITICAL_API_ACTIONS: ReadonlySet<ApiRateLimitAction> = new Set([
  "image_generation",
  "memory_summary",
]);

// Les seuils par utilisateur sont plus stricts que les seuils par IP : un IP
// partagée (entreprise, box) ne doit pas être pénalisée par l'usage d'une
// seule personne, alors qu'un compte ne doit pas pouvoir marteler.
const API_RATE_LIMITS: Record<
  ApiRateLimitAction,
  { user: BucketPolicy; ip: BucketPolicy }
> = {
  // Publication / modification / suppression de commentaires d'articles du site.
  article_comment: {
    ip: { limit: 40, windowSeconds: 3600 },
    user: { limit: 20, windowSeconds: 3600 },
  },
  // Votes « Utile » / « Inutile » sur les commentaires d'articles du site.
  article_comment_vote: {
    ip: { limit: 240, windowSeconds: 3600 },
    user: { limit: 120, windowSeconds: 3600 },
  },
  audio_generation: {
    ip: { limit: 90, windowSeconds: 3600 },
    user: { limit: 30, windowSeconds: 3600 },
  },
  // Synchronisation incrémentale manuelle d'index de connecteur.
  connector_sync: {
    ip: { limit: 40, windowSeconds: 3600 },
    user: { limit: 20, windowSeconds: 3600 },
  },
  // Lancement de jobs Deep Research (quota global vérifié en plus).
  deep_research: {
    ip: { limit: 30, windowSeconds: 3600 },
    user: { limit: 15, windowSeconds: 3600 },
  },
  // Archivage/suppression en masse d'historique.
  chat_bulk: {
    ip: { limit: 100, windowSeconds: 3600 },
    user: { limit: 30, windowSeconds: 3600 },
  },
  file_upload: {
    ip: { limit: 100, windowSeconds: 3600 },
    user: { limit: 30, windowSeconds: 3600 },
  },
  // Proxys publics GitHub du site vitrine (/api/site/github/*) : protège le
  // quota anonyme amont (60 req/h par IP serveur) et la mémoire/CPU du BFF.
  github_proxy: {
    ip: { limit: 60, windowSeconds: 3600 },
    user: { limit: 60, windowSeconds: 3600 },
  },
  // Génération d'image : la dépense la plus unitaire du produit.
  image_generation: {
    ip: { limit: 60, windowSeconds: 3600 },
    user: { limit: 20, windowSeconds: 3600 },
  },
  // Proxy d'images : chaque appel télécharge jusqu'à 5 Mo chez un tiers.
  // Sans seau, la route était un relais ouvert (cookie forgé + cache 1 jour).
  image_proxy: {
    ip: { limit: 180, windowSeconds: 3600 },
    user: { limit: 120, windowSeconds: 3600 },
  },
  // Échange du code OAuth d'un connecteur : requête sortante + écriture de jeton.
  integration_token: {
    ip: { limit: 30, windowSeconds: 3600 },
    user: { limit: 10, windowSeconds: 3600 },
  },
  // `/api/mcp/test` déclenche une requête sortante vers une URL fournie : la
  // route la plus exposée à l'amplification.
  mcp_test: {
    ip: { limit: 30, windowSeconds: 3600 },
    user: { limit: 10, windowSeconds: 3600 },
  },
  // Création d'un serveur MCP : la découverte automatique (`fetchMcpTools`)
  // émet elle aussi une requête réseau sortante.
  mcp_create: {
    ip: { limit: 30, windowSeconds: 3600 },
    user: { limit: 10, windowSeconds: 3600 },
  },
  // Import mémoire : la borne est déjà sur la taille du tableau ; le rate limit
  // borne le nombre d'appels qui entraînent des écritures en série.
  memory_import: {
    ip: { limit: 15, windowSeconds: 3600 },
    user: { limit: 5, windowSeconds: 3600 },
  },
  memory_summary: {
    ip: { limit: 60, windowSeconds: 3600 },
    user: { limit: 20, windowSeconds: 3600 },
  },
  // Exécution manuelle d'un envoi planifié : une génération complète.
  message_execute: {
    ip: { limit: 60, windowSeconds: 3600 },
    user: { limit: 20, windowSeconds: 3600 },
  },
  // Vérification du mot de passe actuel (profil, e-mail) : chaque essai
  // exécute un bcrypt complet. Sans seau, la route était un oracle de force
  // brute et un amplificateur CPU pour un compte connecté.
  profile_credentials: {
    ip: { limit: 60, windowSeconds: 900 },
    user: { limit: 15, windowSeconds: 900 },
  },
  // Retour au forfait Free : protection anti-spam.
  plan_downgrade: {
    ip: { limit: 30, windowSeconds: 900 },
    user: { limit: 10, windowSeconds: 900 },
  },
  // Activation d'un code d'upgrade : aligné sur 10 essais / 15 min par compte.
  plan_upgrade_code: {
    ip: { limit: 30, windowSeconds: 900 },
    user: { limit: 10, windowSeconds: 900 },
  },
  // Enrôlement / activation / désactivation / régénération TOTP.
  totp_manage: {
    ip: { limit: 30, windowSeconds: 900 },
    user: { limit: 10, windowSeconds: 900 },
  },
  // Activation, ajout, renommage et suppression des clés d'accès (Passkeys).
  passkey_manage: {
    ip: { limit: 30, windowSeconds: 900 },
    user: { limit: 15, windowSeconds: 900 },
  },
  // Signalement Quizzly : écrit une ligne que l'équipe doit modérer. Une
  // rafale pollue la file même sans dépense IA ; déduplication côté requête.
  quizzly_report: {
    ip: { limit: 20, windowSeconds: 3600 },
    user: { limit: 5, windowSeconds: 600 },
  },
  // Mutations mAI Music (playlists, favoris, préférences, import partage).
  music_write: {
    ip: { limit: 240, windowSeconds: 3600 },
    user: { limit: 120, windowSeconds: 3600 },
  },
  // Duplication, partage et exécution de plans de conversation.
  chat_mutation: {
    ip: { limit: 120, windowSeconds: 3600 },
    user: { limit: 60, windowSeconds: 3600 },
  },
  // Gestion et banc de test d'applications communautaires mAI Tools.
  apps_write: {
    ip: { limit: 120, windowSeconds: 3600 },
    user: { limit: 60, windowSeconds: 3600 },
  },
  // Recherche Web publique : chaque appel engage les clés You.com de la
  // plateforme et plusieurs requêtes sortantes de repli.
  web_search: {
    ip: { limit: 120, windowSeconds: 3600 },
    user: { limit: 120, windowSeconds: 3600 },
  },
};

export async function checkApiRateLimit(params: {
  action: ApiRateLimitAction;
  userId?: string | null;
  ip?: string | null;
}): Promise<ApiRateLimitResult> {
  const policies = API_RATE_LIMITS[params.action];
  const { userId, ip } = params;
  const options = {
    critical: CRITICAL_API_ACTIONS.has(params.action),
    scope: params.action,
  };

  if (userId?.trim()) {
    const result = await checkBucket(
      `api:${params.action}:user:${hashIdentifier(userId)}`,
      policies.user,
      options
    );
    if (!result.allowed) {
      return result;
    }
  }

  // L'IP n'est pas hachée : elle n'est pas un identifiant de compte et le
  // conserver en clair garde les compteurs lisibles dans un `SCAN` Redis.
  if (ip && ip !== "unknown") {
    const result = await checkBucket(
      `api:${params.action}:ip:${ip}`,
      policies.ip,
      options
    );
    if (!result.allowed) {
      return result;
    }
  }

  return { allowed: true };
}

// ─── Contournement de maintenance ────────────────────────────────────────────
//
// Le code d'accès déverrouille TOUT le site pendant une maintenance : c'est le
// secret le plus rentable à deviner. Deux seaux suffisent : un par IP (5
// essais / 15 min) et un global (20 / 15 min), qui borne une attaque répartie
// sur plusieurs adresses. Le compteur d'essais est aussi renvoyé : la route
// invalide le code au-delà du seuil, de sorte qu'une attaque prolongée ne
// laisse pas un secret devinable indéfiniment.
const MAINTENANCE_BYPASS_IP_POLICY: BucketPolicy = {
  limit: 5,
  windowSeconds: 15 * 60,
};
const MAINTENANCE_BYPASS_GLOBAL_POLICY: BucketPolicy = {
  limit: 20,
  windowSeconds: 15 * 60,
};

async function incrementBucket(
  key: string,
  policy: BucketPolicy
): Promise<{ count: number; retryAfterSeconds: number }> {
  const redis = await getRedisClient();
  if (!redis?.isReady && isProductionEnvironment && !isServerlessPreview()) {
    // Le code de contournement déverrouille TOUT le site : sans compteur
    // partagé, une attaque distribuée multiplierait son budget par le nombre
    // d'instances. Fail-closed en production ; repli mémoire borné toléré
    // uniquement sur preview serverless (Cloudflare / Netlify).
    logRateLimitIncident("maintenance_bypass");
    throw new RateLimitUnavailableError();
  }
  if (redis?.isReady) {
    try {
      const multi = redis.multi();
      multi.incr(key);
      multi.expire(key, policy.windowSeconds, "NX" as any);
      multi.ttl(key);
      const results = (await multi.exec()) as unknown as unknown[];
      const { count, ttl } = parseBucketMultiResults(
        results,
        policy.windowSeconds
      );
      return {
        count: count > 0 ? count : 1,
        retryAfterSeconds: Math.max(1, ttl),
      };
    } catch (error) {
      if (isProductionEnvironment && !isServerlessPreview()) {
        logRateLimitIncident("maintenance_bypass");
        throw new RateLimitUnavailableError();
      }
      console.warn(
        "[ratelimit] Échec Redis pour le bypass de maintenance, repli mémoire:",
        error instanceof Error ? error.message : error
      );
    }
  }

  const now = Date.now();
  const entry = memoryBuckets.get(key);
  if (!entry || now >= entry.resetAt) {
    setMemoryBucket(key, {
      count: 1,
      resetAt: now + policy.windowSeconds * 1000,
    });
    return { count: 1, retryAfterSeconds: policy.windowSeconds };
  }
  entry.count += 1;
  return {
    count: entry.count,
    retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
  };
}

export type MaintenanceBypassAttempt = {
  allowed: boolean;
  globalAttempts: number;
  ipAttempts: number;
  retryAfterSeconds: number;
};

/**
 * Compte une tentative de contournement et indique si elle est autorisée.
 * L'IP est hachée : une adresse n'est pas un identifiant de compte et les
 * clés conservent une longueur bornée.
 */
export async function checkMaintenanceBypassAttempt(
  ip: string | null | undefined
): Promise<MaintenanceBypassAttempt> {
  const globalBucket = await incrementBucket(
    "maintenance:bypass:global",
    MAINTENANCE_BYPASS_GLOBAL_POLICY
  );
  const ipBucket = await incrementBucket(
    `maintenance:bypass:ip:${hashIdentifier(ip?.trim() || "unknown")}`,
    MAINTENANCE_BYPASS_IP_POLICY
  );

  return {
    allowed:
      globalBucket.count <= MAINTENANCE_BYPASS_GLOBAL_POLICY.limit &&
      ipBucket.count <= MAINTENANCE_BYPASS_IP_POLICY.limit,
    globalAttempts: globalBucket.count,
    ipAttempts: ipBucket.count,
    retryAfterSeconds: Math.max(
      globalBucket.retryAfterSeconds,
      ipBucket.retryAfterSeconds
    ),
  };
}
