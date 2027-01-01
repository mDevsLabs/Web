import "server-only";

import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import type { MaiUser } from "@/lib/auth/session";
import { extractBearerToken } from "@/lib/code/auth-bearer";

export type DualAuthResult =
  | {
      ok: true;
      surface: "cli" | "web";
      token?: string;
      user: MaiUser;
      userId: string;
    }
  | {
      ok: false;
      response: Response;
    };

/**
 * Authentifie un appel provenant soit du CLI (`Authorization: Bearer <jwt>`),
 * soit de mAI Web (cookie de session HttpOnly).
 */
export async function requireCodeOrWebUser(
  request: Request
): Promise<DualAuthResult> {
  const bearer = extractBearerToken(request);
  if (bearer) {
    const auth = await requireUser(bearer);
    if (!auth) {
      return {
        ok: false,
        response: errorResponse("auth_required", {
          message:
            "Votre session CLI a expiré ou a été révoquée. Reconnectez-vous avec « mai login ».",
          status: 401,
        }),
      };
    }
    return {
      ok: true,
      surface: "cli",
      token: bearer,
      user: auth.user,
      userId: auth.userId,
    };
  }

  const webAuth = await requireUser();
  if (!webAuth) {
    return {
      ok: false,
      response: errorResponse("auth_required", {
        message: "Authentification requise.",
        status: 401,
      }),
    };
  }

  return {
    ok: true,
    surface: "web",
    user: webAuth.user,
    userId: webAuth.userId,
  };
}
