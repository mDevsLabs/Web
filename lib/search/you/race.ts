import "server-only";

import { createHash } from "node:crypto";
import { getRedisClient } from "@/lib/cache/redis-client";

/**
 * Durée de mise en pause d'un couple `(hash(clé), endpoint)` après une erreur
 * d'authentification ou de crédit (`401`, `402`, `403`). Évite de marteler
 * plusieurs endpoints en parallèle et de saturer les logs avant le repli.
 * La pause est également répliquée dans Redis afin d'être partagée entre
 * instances serverless (évite de retenter une clé épuisée à chaque cold start).
 */
export const YOU_AUTH_COOLDOWN_MS = 15 * 60_000;
const YOU_AUTH_COOLDOWN_STATUSES = new Set([401, 402, 403]);
const YOU_COOLDOWN_REDIS_PREFIX = "search:you:cooldown:";
const youKeyCooldowns = new Map<string, number>();

function hashYouKeyPrefix(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 12);
}

function cooldownKeyFor(key: string, endpoint: string): string {
  return `${hashYouKeyPrefix(key)}|${endpoint}`;
}

function redisCooldownKeyFor(id: string): string {
  return `${YOU_COOLDOWN_REDIS_PREFIX}${id}`;
}

async function persistYouCooldownInRedis(
  id: string,
  untilMs: number
): Promise<void> {
  if (!process.env.REDIS_URL?.trim()) {
    return;
  }
  try {
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return;
    }
    const ttlSeconds = Math.max(1, Math.ceil((untilMs - Date.now()) / 1000));
    await redis.set(redisCooldownKeyFor(id), String(untilMs), {
      EX: ttlSeconds,
    });
  } catch {
    // Repli mémoire silencieux.
  }
}

/**
 * Hydrate le cache mémoire local des pauses `401`/`402`/`403` depuis Redis
 * pour éviter qu'un cold start ne relance immédiatement une clé épuisée.
 */
export async function syncYouKeyCooldownsFromRedis(
  keys: readonly string[],
  endpoint: string,
  now = Date.now()
): Promise<void> {
  if (keys.length === 0 || !process.env.REDIS_URL?.trim()) {
    return;
  }
  try {
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return;
    }
    await Promise.all(
      keys.map(async (key) => {
        const id = cooldownKeyFor(key, endpoint);
        if ((youKeyCooldowns.get(id) ?? 0) > now) {
          return;
        }
        const raw = await redis.get(redisCooldownKeyFor(id)).catch(() => null);
        const until = raw ? Number(raw) : 0;
        if (Number.isFinite(until) && until > now) {
          youKeyCooldowns.set(id, until);
        }
      })
    );
  } catch {
    // Repli mémoire silencieux.
  }
}

export function isYouKeyCoolingDown(
  key: string,
  endpoint: string,
  now = Date.now()
): boolean {
  const id = cooldownKeyFor(key, endpoint);
  const until = youKeyCooldowns.get(id);
  if (until === undefined) {
    return false;
  }
  if (now >= until) {
    youKeyCooldowns.delete(id);
    return false;
  }
  return true;
}

export function recordYouHttpError(params: {
  endpoint: string;
  key: string;
  now?: number;
  status: number;
}): void {
  const { endpoint, key, status } = params;
  if (status === 404) {
    return;
  }
  const now = params.now ?? Date.now();
  if (YOU_AUTH_COOLDOWN_STATUSES.has(status)) {
    const id = cooldownKeyFor(key, endpoint);
    const alreadyCooling = (youKeyCooldowns.get(id) ?? 0) > now;
    const untilMs = now + YOU_AUTH_COOLDOWN_MS;
    youKeyCooldowns.set(id, untilMs);
    void persistYouCooldownInRedis(id, untilMs);
    if (!alreadyCooling) {
      console.warn(
        `[mAI-Search] You.com ${endpoint} -> HTTP ${status} (clé mise en pause 15 min)`
      );
    }
    return;
  }
  console.warn(`[mAI-Search] You.com ${endpoint} -> HTTP ${status}`);
}

export function resetYouKeyCooldowns(): void {
  youKeyCooldowns.clear();
}

/**
 * Récupère les clés You.com disponibles dans l'environnement.
 */
export function getYouApiKeys(): string[] {
  const keys: string[] = [];
  const candidateKeys = [
    process.env.YOU_API_KEY_1,
    process.env.YOU_API_KEY_2,
    process.env.YOU_API_KEY_3,
    process.env.YOU_API_KEY_4,
    process.env.YOU_API_KEY_5,
    process.env.YOU_API_KEY,
    process.env.YDC_API_KEY,
  ];

  for (const k of candidateKeys) {
    const clean = k?.trim();
    if (clean && !keys.includes(clean)) {
      keys.push(clean);
    }
  }

  return keys;
}

/**
 * Renvoie la première tentative qui aboutit, les autres étant abandonnées.
 *
 * C'est le cœur de la rapidité de mAI Search. Les tentatives étaient
 * SÉQUENTIELLES : trois clés et trois points d'entrée, c'est neuf requêtes
 * les unes après les autres, chacune bornée à quatre secondes. Une clé
 * expirée suffisait donc à faire attendre l'utilisateur plus de trente
 * secondes pour un résultat qui était disponible sur la clé suivante.
 *
 * Ici, les tentatives d'un même tour partent EN PARALLÈLE et la première
 * réponse exploitable gagne. Le délai maximal d'un tour passe de « clés ×
 * points d'entrée × 4 s » à « 4 s », et les tours restants ne sont tentés que
 * si le tour courant échoue — donc jamais dans le cas courant.
 */
export const YOU_RACE_CANCELLED_REASON = "race_cancelled";

const youRaceTelemetry = {
  errors: 0,
  raceCancelled: 0,
  timeouts: 0,
  wins: 0,
};

export function getYouRaceTelemetry() {
  return { ...youRaceTelemetry };
}

export function resetYouRaceTelemetry(): void {
  youRaceTelemetry.errors = 0;
  youRaceTelemetry.raceCancelled = 0;
  youRaceTelemetry.timeouts = 0;
  youRaceTelemetry.wins = 0;
}

function isTimeoutError(error: unknown, timeoutSignal: AbortSignal): boolean {
  if (timeoutSignal.aborted) return true;
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" ||
      timeoutSignal.reason === error ||
      error.message.toLowerCase().includes("timed out"))
  );
}

export function recordYouAttemptFailure(params: {
  error: unknown;
  label: string;
  raceSignal?: AbortSignal;
  timeoutSignal: AbortSignal;
}): void {
  const { error, label, raceSignal, timeoutSignal } = params;
  if (raceSignal?.aborted && raceSignal.reason === YOU_RACE_CANCELLED_REASON) {
    youRaceTelemetry.raceCancelled += 1;
    // Journalisation opt-in uniquement : les annulations de course perdue sont
    // nominales et saturaient les logs lors des recherches approfondies.
    if (process.env.MAI_DEBUG_SEARCH === "1") {
      console.info(
        JSON.stringify({
          event: "you_search_attempt",
          outcome: "race_cancelled",
          target: label,
        })
      );
    }
    return;
  }
  if (isTimeoutError(error, timeoutSignal)) {
    youRaceTelemetry.timeouts += 1;
    console.warn(
      JSON.stringify({
        event: "you_search_attempt",
        outcome: "timeout",
        target: label,
      })
    );
    return;
  }
  youRaceTelemetry.errors += 1;
}

/**
 * Exécute les tentatives d'un même tour EN PARALLÈLE : dès que la première
 * répond avec une valeur non nulle, toutes les tentatives perdantes encore en
 * vol sont annulées immédiatement (`AbortController.abort`) afin de ne pas
 * consommer de crédits You.com supplémentaires.
 */
export async function raceFirst<T>(
  tentatives: Array<(signal: AbortSignal) => Promise<T | null>>
): Promise<T | null> {
  if (tentatives.length === 0) {
    return null;
  }
  const controllers = tentatives.map(() => new AbortController());
  let winnerIndex = -1;

  try {
    return await Promise.any(
      tentatives.map(async (tentative, index) => {
        const valeur = await tentative(controllers[index].signal);
        if (valeur === null || valeur === undefined) {
          throw new Error("empty_attempt");
        }
        if (winnerIndex === -1) {
          winnerIndex = index;
          youRaceTelemetry.wins += 1;
          for (let j = 0; j < controllers.length; j += 1) {
            if (j !== index && !controllers[j].signal.aborted) {
              controllers[j].abort(YOU_RACE_CANCELLED_REASON);
            }
          }
        }
        return valeur;
      })
    );
  } catch {
    return null;
  }
}
