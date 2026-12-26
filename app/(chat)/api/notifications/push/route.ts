import { NextResponse } from "next/server";
import {
  BODY_LIMITS,
  readBoundedBody,
  readBoundedJsonBody,
} from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import {
  countActivePushSubscriptions,
  disablePushSubscription,
  getVapidConfig,
  isWebPushConfigured,
  savePushSubscription,
} from "@/lib/notifications/push";
import { validatePushSubscriptionInput } from "@/lib/notifications/push-crypto";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { validateAndResolveUrl } from "@/lib/web/ssrf";

/**
 * Gestion des souscriptions Web Push de l'utilisateur connecté.
 * - `GET` : expose si VAPID+coffre sont configurés, la clé publique et le
 *   nombre d'appareils actifs (aucun endpoint ni clé privée exposé).
 * - `POST` : valide la PushSubscription (HTTPS public, p256dh/auth) et
 *   l'enregistre chiffrée au repos.
 * - `DELETE` : désactive l'endpoint donné (ou tous ceux du compte).
 */
export async function GET() {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const configured = isWebPushConfigured();
  const vapid = getVapidConfig();
  const count = configured
    ? await countActivePushSubscriptions(session.userId)
    : 0;
  return NextResponse.json(
    {
      configured,
      count,
      publicKey: configured && vapid ? vapid.publicKey : null,
      subscribed: count > 0,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }

  if (!isWebPushConfigured()) {
    return errorResponse("service_unavailable", {
      message: "Les notifications push sont momentanément indisponibles.",
      status: 503,
    });
  }

  const bodyResult = await readBoundedBody(request, 8192);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message:
        bodyResult.reason === "too_large"
          ? "Requête trop volumineuse."
          : "Corps de requête illisible.",
      status: bodyResult.reason === "too_large" ? 413 : 400,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", { message: "JSON invalide." });
  }

  const validation = validatePushSubscriptionInput(parsedJson);
  if (!validation.ok) {
    return errorResponse("invalid_request", {
      message: validation.message,
      status: 400,
    });
  }

  // Résolution DNS immédiate à l'enregistrement : refuse tout nom public qui
  // pointe vers une adresse interne/privée/boucle locale (anti-SSRF).
  const resolvedEndpoint = await validateAndResolveUrl(
    validation.subscription.endpoint
  );
  if (
    resolvedEndpoint.error !== undefined ||
    resolvedEndpoint.host.url.protocol !== "https:"
  ) {
    return errorResponse("invalid_request", {
      message:
        "Endpoint push refusé : l'hôte ne résout pas vers une adresse HTTPS publique valide.",
      status: 400,
    });
  }

  const saved = await savePushSubscription({
    subscription: validation.subscription,
    userAgent: request.headers.get("user-agent"),
    userId: session.userId,
  });

  return NextResponse.json(
    { id: saved.id, subscribed: true },
    { headers: { "Cache-Control": "no-store" }, status: 201 }
  );
}

export async function DELETE(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }

  let endpoint: string | undefined;
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data as { endpoint?: unknown };
    if (typeof body?.endpoint === "string" && body.endpoint.trim()) {
      endpoint = body.endpoint.trim();
    }
  } catch {
    // Corps vide accepté : désactive toutes les souscriptions du compte.
  }

  const disabled = await disablePushSubscription({
    endpoint,
    userId: session.userId,
  });

  return NextResponse.json(
    { disabled, subscribed: false },
    { headers: { "Cache-Control": "no-store" } }
  );
}
