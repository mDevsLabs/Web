import "server-only";

import { errorResponse } from "@/lib/api/error-response";
import { getClientIp } from "@/lib/net/client-ip";
import {
  type ApiRateLimitAction,
  checkApiRateLimit,
  RateLimitUnavailableError,
} from "@/lib/ratelimit";

/**
 * Limite une route API coûteuse et renvoie la réponse 429 si le budget est
 * dépassé.
 *
 * Renvoie `null` quand la requête est autorisée, pour que l'appelant continue
 * avec `if (limited) return limited;`. Le refus porte un en-tête `Retry-After`
 * exploitable par le client, ce que ne faisait pas `checkIpRateLimit`.
 */
export async function enforceApiRateLimit(params: {
  action: ApiRateLimitAction;
  request: Request;
  userId?: string | null;
}): Promise<Response | null> {
  let result: Awaited<ReturnType<typeof checkApiRateLimit>>;
  try {
    result = await checkApiRateLimit({
      action: params.action,
      // Une seule implémentation de l'extraction d'IP : `ipAddress()` de
      // @vercel/functions ne lit que `x-real-ip` (falsifiable hors Vercel) et
      // ignore la chaîne `x-forwarded-for` et `TRUSTED_PROXY_COUNT`.
      ip: getClientIp(params.request.headers),
      userId: params.userId ?? null,
    });
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) {
      // Fail-closed : une route coûteuse ne s'exécute pas sans compteur
      // partagé, sinon le budget serait multiplié par le nombre d'instances.
      return errorResponse("service_unavailable", {
        headers: { "Retry-After": "60" },
        message:
          "Le service de limitation de débit est momentanément indisponible. Réessayez dans quelques minutes.",
      });
    }
    throw error;
  }
  if (result.allowed) {
    return null;
  }
  return errorResponse("rate_limited", {
    details: { retryAfterSeconds: result.retryAfterSeconds },
    headers: { "Retry-After": String(result.retryAfterSeconds) },
    message:
      "Trop de requêtes. Réessayez dans quelques minutes, la limite est relevée chaque heure.",
  });
}
