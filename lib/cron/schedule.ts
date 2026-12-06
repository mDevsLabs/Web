import "server-only";
import { Client } from "@upstash/qstash";

/**
 * Ordonnancement événementiel via Upstash QStash.
 *
 * Au lieu d'interroger Neon périodiquement pour chercher les tâches échues,
 * chaque création/replanification programme un réveil exact à `echeance` sur
 * l'endpoint CRON cible (`/api/cron/planning` ou `/api/cron/agent`).
 *
 * Garde-fou : actif uniquement lorsque `CRON_EVENT_DRIVEN === "on"` et que
 * `QSTASH_TOKEN` ainsi que l'URL publique de l'application sont disponibles.
 */

export type PlanifierReveilParams = {
  /** Chemin relatif (ex. "/api/cron/planning") ou URL complète. */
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

export function getCronBaseUrl(): string | null {
  const explicit =
    process.env.APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.AUTH_URL?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, "");
  }

  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) {
    return vercelProd.startsWith("http")
      ? vercelProd.replace(/\/+$/, "")
      : `https://${vercelProd.replace(/\/+$/, "")}`;
  }

  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    return vercelUrl.startsWith("http")
      ? vercelUrl.replace(/\/+$/, "")
      : `https://${vercelUrl.replace(/\/+$/, "")}`;
  }

  return null;
}

function resolveTargetUrl(route: string): string | null {
  if (/^https?:\/\//i.test(route)) {
    return route;
  }
  const base = getCronBaseUrl();
  if (!base) {
    return null;
  }
  const normalizedRoute = route.startsWith("/") ? route : `/${route}`;
  return `${base}${normalizedRoute}`;
}

export async function planifierReveil(
  params: PlanifierReveilParams
): Promise<PlanifierReveilResult> {
  if (process.env.CRON_EVENT_DRIVEN !== "on") {
    return { reason: "disabled", scheduled: false };
  }

  const token = process.env.QSTASH_TOKEN?.trim();
  const targetUrl = resolveTargetUrl(params.route);
  if (!(token && targetUrl)) {
    console.warn(
      "[cron/schedule] QSTASH_TOKEN ou URL d'application manquante — réveil non programmé"
    );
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
  const cronSecret = process.env.CRON_SECRET?.trim();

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
      headers: cronSecret
        ? { Authorization: `Bearer ${cronSecret}` }
        : undefined,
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
    console.error(
      "[cron/schedule] Échec de programmation QStash (non bloquant):",
      error
    );
    return { reason: "error", scheduled: false };
  }
}
