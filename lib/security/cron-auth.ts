/**
 * GARDE D'AUTHENTIFICATION DES ROUTES CRON — FAIL-CLOSED PAR DÉFAUT.
 *
 * Les cinq ticks (`app/api/cron/**`) reposaient sur
 * `NODE_ENV === "production"` pour refuser un appel sans `CRON_SECRET`. Une
 * preview Vercel exécute bien un bundle de production, mais un déploiement de
 * staging lancé en mode développement, ou tout environnement déployé dont
 * `NODE_ENV` n'est pas `production`, laissait les ticks OUVERS : n'importe qui
 * pouvait déclencher un run Agent, publier des messages planifiés ou répliquer
 * des notifications.
 *
 * Règle :
 *   1. un `CRON_SECRET` configuré est la seule autorité — en-tête uniquement ;
 *   2. sans secret, TOUT environnement déployé (prod, `VERCEL*`, `CI`,
 *      `STAGING`) refuse ;
 *   3. le bypass local n'existe que sur demande explicite
 *      (`ALLOW_LOCAL_CRON_BYPASS=true`) ET sur un hôte loopback. Un appel
 *      distant pendant `next dev` reste refusé.
 */
import { Receiver } from "@upstash/qstash";
import { sanitizeSecret, verifyCronAuth } from "./timing";

export const CRON_LOCAL_BYPASS_ENV = "ALLOW_LOCAL_CRON_BYPASS";

export type CronAuthRefusalReason =
  | "bypass_refused"
  | "invalid_secret"
  | "missing_secret";

export type CronAuthDecision =
  | { ok: true }
  | { ok: false; reason: CronAuthRefusalReason };

type Env = Record<string, string | undefined>;

/** Vrai si la requête vise la machine locale (et non un hôte distant). */
export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

/**
 * Environnements où un défaut permissif est inacceptable.
 *
 * `NODE_ENV` reste couvert pour les déploiements hors Vercel ; `VERCEL` et
 * `VERCEL_ENV` couvrent les previews, quel que soit le mode du bundle.
 */
export function isDeployedRuntime(env: Env = process.env): boolean {
  return (
    env.NODE_ENV === "production" ||
    Boolean(env.VERCEL) ||
    Boolean(env.VERCEL_ENV) ||
    env.CI === "true" ||
    env.CI === "1" ||
    env.STAGING === "true" ||
    Boolean(env.STAGING) ||
    Boolean(env.RAILWAY_ENVIRONMENT) ||
    Boolean(env.FLY_APP_NAME)
  );
}

export function authorizeCronRequest(
  request: Request,
  env: Env = process.env
): CronAuthDecision {
  const secret = sanitizeSecret(env.CRON_SECRET);
  if (secret) {
    return verifyCronAuth(request, secret)
      ? { ok: true }
      : { ok: false, reason: "invalid_secret" };
  }

  if (isDeployedRuntime(env)) {
    return { ok: false, reason: "missing_secret" };
  }

  if (sanitizeSecret(env[CRON_LOCAL_BYPASS_ENV]) !== "true") {
    return { ok: false, reason: "bypass_refused" };
  }

  let hostname: string;
  try {
    hostname = new URL(request.url).hostname;
  } catch {
    return { ok: false, reason: "bypass_refused" };
  }

  return isLoopbackHostname(hostname)
    ? { ok: true }
    : { ok: false, reason: "bypass_refused" };
}
