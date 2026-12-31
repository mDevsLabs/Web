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
import { BODY_LIMITS } from "@/lib/api/bounded-body";
import { getCronBaseUrl } from "@/lib/cron/base-url";
import { getClientIp, normalizeIp } from "@/lib/net/client-ip";
import {
  hasCloudflareEnvMarker,
  isNetlifyRuntime,
} from "@/lib/runtime/platform";
import { sanitizeSecret, verifyCronAuth } from "./timing";

export const CRON_LOCAL_BYPASS_ENV = "ALLOW_LOCAL_CRON_BYPASS";

export type CronAuthRefusalReason =
  "bypass_refused" | "invalid_secret" | "misconfigured" | "missing_secret";

export type CronAuthDecision =
  { ok: true } | { ok: false; reason: CronAuthRefusalReason };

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
      hasCloudflareEnvMarker(env) ||
      isNetlifyRuntime(env) ||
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

  // SEC-36 : le bypass cron local exige MAI_DEV_BIND_HOST explicitement loopback
  // (jamais inconnu, sinon l'en-tête Host est falsifiable sur le LAN).
  const bindHost = env.MAI_DEV_BIND_HOST?.trim();
  if (!bindHost || !isLoopbackHostname(bindHost)) {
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

/** URL publique attendue par la signature QStash, `null` si la base manque. */
function resolveExpectedCronUrl(request: Request, env: Env): string | null {
  const base = getCronBaseUrl(env);
  if (!base) {
    return null;
  }
  try {
    const parsedReq = new URL(request.url);
    return `${new URL(base).origin}${parsedReq.pathname}${parsedReq.search}`;
  } catch {
    return null;
  }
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
    // Sans URL de base, la signature ne serait liée à aucune route : un message
    // signé pour un tick pourrait être rejoué sur un autre. Refus fail-closed.
    const expectedUrl = resolveExpectedCronUrl(request, env);
    if (!expectedUrl) {
      console.error(
        "[cron-auth] qstash_refused reason=misconfigured detail=base_url_missing_or_invalid"
      );
      return { ok: false, reason: "misconfigured" };
    }
    try {
      const { Receiver } = await import("@upstash/qstash");
      const receiver = new Receiver({
        currentSigningKey,
        devMode: false,
        ...(nextSigningKey ? { nextSigningKey } : {}),
      });
      // SEC-35 : lecture bornée du corps AVANT matérialisation et vérification QStash.
      // Ne pas `await reader.cancel()` sur une branche `request.clone()` : dans undici,
      // l'annulation d'une seule branche d'un tee() attend la seconde branche et bloque.
      const maxBytes = BODY_LIMITS.IMPORT_OR_WEBHOOK;
      const declaredLength = Number(
        request.headers.get("content-length") ?? "0"
      );
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        return { ok: false, reason: "invalid_secret" };
      }
      const cloned = request.clone();
      let bodyText = "";
      if (cloned.body) {
        const reader = cloned.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          total += value.byteLength;
          if (total > maxBytes) {
            void reader.cancel().catch(() => {});
            reader.releaseLock();
            return { ok: false, reason: "invalid_secret" };
          }
          chunks.push(value);
        }
        reader.releaseLock();
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        bodyText = new TextDecoder("utf-8", { fatal: true }).decode(merged);
      }
      const valid = await receiver.verify({
        body: bodyText,
        signature,
        url: expectedUrl,
      });
      return valid ? { ok: true } : { ok: false, reason: "invalid_secret" };
    } catch {
      return { ok: false, reason: "invalid_secret" };
    }
  }

  return authorizeCronRequest(request, env);
}
