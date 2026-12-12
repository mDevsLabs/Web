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
import { getCronBaseUrl } from "@/lib/cron/base-url";
import { getClientIp, normalizeIp } from "@/lib/net/client-ip";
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

const LOOPBACK_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** Vrai si la requête vise la machine locale (et non un hôte distant). */
export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  const withoutPort =
    host.includes(":") && host.indexOf(":") === host.lastIndexOf(":")
      ? host.slice(0, host.indexOf(":"))
      : host;
  return (
    withoutPort === "localhost" ||
    withoutPort === "127.0.0.1" ||
    withoutPort === "::1"
  );
}

/**
 * Environnements où un défaut permissif est inacceptable.
 *
 * S-09 : fail-closed par défaut dès que `NODE_ENV` n'est pas explicitement
 * `"development"` ou dès qu'un marqueur de déploiement, CI ou conteneur est
 * détecté.
 */
export function isDeployedRuntime(env: Env = process.env): boolean {
  if (env.NODE_ENV !== "development") {
    return true;
  }
  return Boolean(
    env.VERCEL ||
      env.VERCEL_ENV ||
      env.CI ||
      env.STAGING ||
      env.RAILWAY_ENVIRONMENT ||
      env.FLY_APP_NAME ||
      env.RENDER ||
      env.HEROKU_APP_NAME ||
      env.K_SERVICE ||
      env.KUBERNETES_SERVICE_HOST ||
      env.ECS_CONTAINER_METADATA_URI ||
      env.ECS_CONTAINER_METADATA_URI_V4 ||
      env.CONTAINER ||
      env.DOCKER_CONTAINER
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

  // Si le serveur dev n'est pas lié strictement à la boucle locale (ex. --host
  // 0.0.0.0), l'en-tête Host est falsifiable à distance : bypass refusé.
  const bindHost = env.MAI_DEV_BIND_HOST?.trim();
  if (bindHost && !isLoopbackHostname(bindHost)) {
    return { ok: false, reason: "bypass_refused" };
  }

  // Rejeter toute requête relayée par un proxy ou portant une IP non loopback.
  if (request.headers.get("forwarded")) {
    return { ok: false, reason: "bypass_refused" };
  }
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (forwardedHost && !isLoopbackHostname(forwardedHost)) {
    return { ok: false, reason: "bypass_refused" };
  }
  const xff = request.headers.get("x-forwarded-for");
  const xRealIp = request.headers.get("x-real-ip");
  if (xff || xRealIp) {
    const clientIp = normalizeIp(getClientIp(request.headers));
    if (!clientIp || !LOOPBACK_IPS.has(clientIp)) {
      return { ok: false, reason: "bypass_refused" };
    }
  }
  const hostHeader = request.headers.get("host");
  if (hostHeader && !isLoopbackHostname(hostHeader)) {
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

/**
 * Vérification asynchrone préférée pour les routes CRON : valide en priorité
 * la signature cryptographique `Upstash-Signature` lorsque QStash est configuré,
 * sinon retombe sur `authorizeCronRequest` (`CRON_SECRET` par en-tête, fail-closed).
 */
export async function authorizeCronRequestAsync(
  request: Request,
  env: Env = process.env
): Promise<CronAuthDecision> {
  const signature =
    request.headers.get("upstash-signature") ??
    request.headers.get("Upstash-Signature");
  const currentSigningKey = sanitizeSecret(env.QSTASH_CURRENT_SIGNING_KEY);
  const nextSigningKey = sanitizeSecret(env.QSTASH_NEXT_SIGNING_KEY);

  if (signature && currentSigningKey) {
    try {
      const { Receiver } = await import("@upstash/qstash");
      const receiver = new Receiver({
        currentSigningKey,
        devMode: false,
        ...(nextSigningKey ? { nextSigningKey } : {}),
      });
      const body = await request.clone().text();
      const base = getCronBaseUrl(env);
      let expectedUrl: string | undefined;
      if (base) {
        try {
          const parsedReq = new URL(request.url);
          const parsedBase = new URL(base);
          expectedUrl = `${parsedBase.origin}${parsedReq.pathname}${parsedReq.search}`;
        } catch {
          expectedUrl = undefined;
        }
      }
      const valid = await receiver.verify({
        body,
        signature,
        ...(expectedUrl ? { url: expectedUrl } : {}),
      });
      return valid ? { ok: true } : { ok: false, reason: "invalid_secret" };
    } catch {
      return { ok: false, reason: "invalid_secret" };
    }
  }

  return authorizeCronRequest(request, env);
}
