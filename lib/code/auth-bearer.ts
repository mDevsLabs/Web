import "server-only";

import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import type { MaiUser } from "@/lib/auth/session";

const MAX_BEARER_TOKEN_LENGTH = 8192;

/**
 * Extrait le jeton Bearer depuis l'en-tête `Authorization` uniquement.
 * Aucun identifiant n'est lu dans l'URL (query string) pour éviter les fuites
 * dans les journaux d'accès ou les en-têtes `Referer`.
 */
export function extractBearerToken(request: Request): string | null {
  const rawHeader = request.headers.get("authorization");
  if (!rawHeader) {
    return null;
  }
  const match = rawHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return null;
  }
  const token = match[1]?.trim() ?? "";
  if (
    !token ||
    token.length > MAX_BEARER_TOKEN_LENGTH ||
    token === "null" ||
    token === "undefined"
  ) {
    return null;
  }
  return token;
}

export type CodeBearerAuthResult =
  | {
      ok: true;
      token: string;
      user: MaiUser;
      userId: string;
    }
  | {
      ok: false;
      response: Response;
    };

/**
 * Authentifie un appel provenant de `mai` CLI ou de `mAI Code` via Bearer JWT.
 * L'autorité est vérifiée côté Neon/Redis par `requireUser(token)`.
 */
export async function requireCodeBearerUser(
  request: Request
): Promise<CodeBearerAuthResult> {
  const token = extractBearerToken(request);
  if (!token) {
    return {
      ok: false,
      response: errorResponse("auth_required", {
        message:
          "Session mAI manquante ou invalide. Connectez-vous avec votre compte mAI.",
        status: 401,
      }),
    };
  }

  const auth = await requireUser(token);
  if (!auth) {
    return {
      ok: false,
      response: errorResponse("auth_required", {
        message:
          "Votre session mAI a expiré ou a été révoquée. Reconnectez-vous.",
        status: 401,
      }),
    };
  }

  return {
    ok: true,
    token,
    user: auth.user,
    userId: auth.userId,
  };
}
