import "server-only";
import { Client } from "@upstash/qstash";
import { getCronBaseUrl } from "@/lib/cron/base-url";
import { masquer } from "@/lib/cron/log-mask";
import {
  hasCloudflareEnvMarker,
  isNetlifyRuntime,
} from "@/lib/runtime/platform";
import { isLoopbackHostname } from "@/lib/security/cron-auth";
import { sanitizeSecret } from "@/lib/security/timing";

export { getCronBaseUrl };

/**
 * Ordonnancement événementiel via Upstash QStash.
 *
 * Au lieu d'interroger Neon périodiquement pour chercher les tâches échues,
 * chaque création/replanification programme un réveil exact à `echeance` sur
 * l'endpoint CRON cible (`/api/cron/planning` ou `/api/cron/agent`).
 *
 * Garde-fou : actif uniquement lorsque `CRON_EVENT_DRIVEN === "on"` et que
 * `QSTASH_TOKEN` ainsi que l'URL publique HTTPS de l'application sont valides.
 * Un chemin absolu est refusé, `http://` est refusé hors loopback local, et
 * `CRON_SECRET` n'est plus transmis lorsque la signature `Upstash-Signature`
 * (`QSTASH_CURRENT_SIGNING_KEY`) est activée.
 */

const ALLOWED_CRON_ROUTE_RE = /^\/api\/cron\/[a-z0-9-]+$/;

export type PlanifierReveilParams = {
  /** Chemin relatif autorisé (ex. "/api/cron/planning"). */
  route: string;
  /** Date/heure cible du réveil (Date, timestamp ms ou chaîne ISO). */
  echeance: Date | number | string;
  /** Charge JSON optionnelle transmise au webhook. */
  payload?: Record<string, unknown>;
  /** Identifiant de déduplication QStash optionnel. */
  deduplicationId?: string;
};

export type PlanifierReveilResult =
  | { scheduled: true; messageId: string | null; notBefore: number }
  | {
      scheduled: false;
      reason: "disabled" | "missing_config" | "invalid_date" | "error";
    };

let cachedClient: Client | null = null;
let cachedToken: string | null = null;

export function resetQstashClientForTests(): void {
  cachedClient = null;
  cachedToken = null;
}

function getQstashClient(token: string): Client {
  if (!cachedClient || cachedToken !== token) {
    cachedClient = new Client({ token });
    cachedToken = token;
  }
  return cachedClient;
}

function resolveTargetUrl(route: string): string | null {
  const trimmedRoute = route.trim();
  if (!ALLOWED_CRON_ROUTE_RE.test(trimmedRoute)) {
    return null;
  }

  const base = getCronBaseUrl();
  if (!base) {
    return null;
  }

  let parsedBase: URL;
  try {
    parsedBase = new URL(base);
  } catch {
    return null;
  }

  if (parsedBase.username || parsedBase.password) {
    return null;
  }

  const isHttps = parsedBase.protocol === "https:";
  const isLocalDevHttp =
    parsedBase.protocol === "http:" &&
    isLoopbackHostname(parsedBase.hostname) &&
    process.env.NODE_ENV !== "production" &&
    !process.env.VERCEL &&
    !process.env.VERCEL_ENV &&
    !hasCloudflareEnvMarker() &&
    !isNetlifyRuntime();

  if (!isHttps && !isLocalDevHttp) {
    return null;
  }

  try {
    const resolved = new URL(trimmedRoute, parsedBase.origin);
    if (
      resolved.origin !== parsedBase.origin ||
      resolved.pathname !== trimmedRoute
    ) {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

export function isEventDrivenCronEnabled(): boolean {
  return process.env.CRON_EVENT_DRIVEN === "on";
}

export async function planifierReveil(
  params: PlanifierReveilParams
): Promise<PlanifierReveilResult> {
  if (!isEventDrivenCronEnabled()) {
    return { reason: "disabled", scheduled: false };
  }

  const token = process.env.QSTASH_TOKEN?.trim();
  const targetUrl = resolveTargetUrl(params.route);
  if (!(token && targetUrl)) {
    return { reason: "missing_config", scheduled: false };
  }

  const echeanceDate =
    params.echeance instanceof Date
      ? params.echeance
      : new Date(params.echeance);
  const echeanceMs = echeanceDate.getTime();
  if (!Number.isFinite(echeanceMs)) {
    return { reason: "invalid_date", scheduled: false };
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const notBefore = Math.max(nowSeconds, Math.floor(echeanceMs / 1000));
  const hasQstashSigning = Boolean(
    sanitizeSecret(process.env.QSTASH_CURRENT_SIGNING_KEY)
  );
  const cronSecret = sanitizeSecret(process.env.CRON_SECRET);
  const headers =
    !hasQstashSigning && cronSecret
      ? { Authorization: `Bearer ${cronSecret}` }
      : undefined;

  try {
    const client = getQstashClient(token);
    const response = await client.publishJSON({
      body: params.payload ?? {
        source: "qstash",
        scheduledAt: echeanceDate.toISOString(),
      },
      ...(params.deduplicationId
        ? { deduplicationId: params.deduplicationId }
        : {}),
      headers,
      notBefore,
      retries: 2,
      url: targetUrl,
    });

    const messageId =
      typeof response === "object" &&
      response !== null &&
      "messageId" in response &&
      typeof response.messageId === "string"
        ? response.messageId
        : null;

    return { messageId, notBefore, scheduled: true };
  } catch (error) {
    // Le détail masqué est conservé à titre diagnostique avant le retour
    // structuré ; l'appelant émet l'alerte unique via `observeWakeScheduleResult`.
    void masquer(error instanceof Error ? error.message : String(error));
    return { reason: "error", scheduled: false };
  }
}
