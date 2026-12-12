import { type NextRequest, NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getClientIp } from "@/lib/net/client-ip";
import { checkApiRateLimit } from "@/lib/ratelimit";
import {
  buildDeviceRelayHeaders,
  DEVICES_BACKEND_URL,
} from "@/lib/site/device-relay";
import { resolveAuthorizationHeader } from "@/lib/site/session-bearer";

/**
 * Relais des appareils connectés vers le backend historique.
 *
 * Trois règles, acquises ensemble parce que chacune suffit à ouvrir le relais :
 *
 *  1. la session est établie ICI (`requireUser()`) avant tout appel sortant ;
 *  2. le `Bearer` transmis vient exclusivement du cookie httpOnly vérifié —
 *     un `Authorization` fourni par le client n'est jamais relayé ;
 *  3. `x-forwarded-for` n'est pas transmis du tout : l'adresse du client ne
 *     sert qu'au rate-limit local (`getClientIp`), l'aval se fie à la
 *     connexion réelle plutôt qu'à un en-tête que le client contrôle.
 */

export async function GET(req: NextRequest) {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour consulter vos appareils.",
    });
  }

  const ip = getClientIp(req.headers);
  const rateLimit = await checkApiRateLimit({
    action: "site_devices",
    ip,
    userId: session.userId,
  });
  if (!rateLimit.allowed) {
    return errorResponse("rate_limited", {
      message: "Trop de requêtes. Veuillez réessayer plus tard.",
    });
  }

  const authHeader = await resolveAuthorizationHeader();
  if (!authHeader) {
    return errorResponse("auth_required", {
      message: "Session expirée. Reconnectez-vous.",
    });
  }

  try {
    const res = await fetch(DEVICES_BACKEND_URL, {
      headers: buildDeviceRelayHeaders({
        authorization: authHeader,
        userAgent: req.headers.get("user-agent"),
      }),
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (error) {
    logError("GET /api/site/v1/devices", error);
    return NextResponse.json(
      { error: "Erreur proxy de récupération des appareils" },
      { status: 500 }
    );
  }
}
