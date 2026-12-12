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
 * Relais d'un appareil connecté vers le backend historique.
 *
 * Mêmes règles que la liste (`../route.ts`) : session locale obligatoire,
 * `Bearer` issu du cookie vérifié uniquement, adresse calculée par le bord.
 * L'identifiant est encodé dans le chemin sortant : un `id` contenant `/` ou
 * `..` ne doit pas permettre de viser un autre point d'entrée du backend.
 */

const MAX_BODY_BYTES = 8000;

type DeviceRelayContext = {
  authorization: string;
  id: string;
  userAgent: string | null;
};

async function authorizeAndResolve(
  req: NextRequest,
  params: Promise<{ id: string }>
): Promise<
  { ok: true; context: DeviceRelayContext } | { ok: false; response: Response }
> {
  const session = await requireUser();
  if (!session) {
    return {
      ok: false,
      response: errorResponse("auth_required", {
        message: "Connectez-vous pour gérer vos appareils.",
      }),
    };
  }

  const ip = getClientIp(req.headers);
  const rateLimit = await checkApiRateLimit({
    action: "site_devices",
    ip,
    userId: session.userId,
  });
  if (!rateLimit.allowed) {
    return {
      ok: false,
      response: errorResponse("rate_limited", {
        message: "Trop de requêtes. Veuillez réessayer plus tard.",
      }),
    };
  }

  const authorization = await resolveAuthorizationHeader();
  if (!authorization) {
    return {
      ok: false,
      response: errorResponse("auth_required", {
        message: "Session expirée. Reconnectez-vous.",
      }),
    };
  }

  const { id } = await params;
  return {
    context: {
      authorization,
      id: encodeURIComponent(id),
      userAgent: req.headers.get("user-agent"),
    },
    ok: true,
  };
}

function deviceUrl(id: string): string {
  return `${DEVICES_BACKEND_URL}/${id}`;
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // L'autorisation passe AVANT la lecture du corps : une requête anonyme ne
  // doit pas coûter un parsing, et un `id` n'est résolu qu'après contrôle.
  const auth = await authorizeAndResolve(req, params);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) {
      return errorResponse("payload_too_large", {
        message: "Corps de requête trop volumineux.",
      });
    }
    const body = JSON.parse(raw || "{}") as unknown;
    const res = await fetch(deviceUrl(auth.context.id), {
      body: JSON.stringify(body),
      headers: {
        ...buildDeviceRelayHeaders({
          authorization: auth.context.authorization,
          userAgent: auth.context.userAgent,
        }),
        "Content-Type": "application/json",
      },
      method: "PUT",
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (error) {
    logError("PUT /api/site/v1/devices/[id]", error);
    return NextResponse.json(
      { error: "Erreur proxy de mise à jour" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authorizeAndResolve(req, params);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const res = await fetch(deviceUrl(auth.context.id), {
      headers: buildDeviceRelayHeaders({
        authorization: auth.context.authorization,
        userAgent: auth.context.userAgent,
      }),
      method: "DELETE",
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (error) {
    logError("DELETE /api/site/v1/devices/[id]", error);
    return NextResponse.json(
      { error: "Erreur proxy de suppression" },
      { status: 500 }
    );
  }
}
