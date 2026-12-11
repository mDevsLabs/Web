import { jwtVerify } from "jose";
import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { SESSION_TOKEN_MAX_LIFETIME_SECONDS } from "@/lib/auth/account-state";
import { readMaiJwtSecret } from "@/lib/auth/jwt-secret";
import { isMaiSessionRevoked, resolveMaiSession } from "@/lib/auth/session";
import {
  MAI_SESSION_AUDIENCES,
  MAI_SESSION_ISSUER,
  MAI_SESSION_REQUIRED_CLAIMS,
  MAI_SESSION_TOKEN_TYPE,
} from "@/lib/auth/session-claims";
import { MAI_SESSION_COOKIE_NAMES } from "@/lib/constants";
import {
  DEV_PREVIEW_TIER,
  DEV_PREVIEW_USER_ID,
  isDevPreviewToken,
} from "@/lib/dev/preview";
import { isDevPreviewRequestAllowed } from "@/lib/dev/preview-request";

/**
 * Vérification serveur de la session mAI (JWT HS256 signé par le backend Val Town).
 * L'identité provient exclusivement du token signé ou validé par le backend — jamais d'un en-tête ou d'un champ non vérifié.
 */

export type SessionIdentity = {
  userId: string;
  tier: string;
};

function getSecret(): Uint8Array | null {
  return readMaiJwtSecret();
}

export async function verifyMaiSessionToken(
  token: string | null | undefined
): Promise<SessionIdentity | null> {
  const secret = getSecret();
  if (!secret || !token) return null;
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
      audience: [...MAI_SESSION_AUDIENCES],
      issuer: MAI_SESSION_ISSUER,
      requiredClaims: [...MAI_SESSION_REQUIRED_CLAIMS],
    });
    if (
      payload.iss !== MAI_SESSION_ISSUER ||
      payload.typ !== MAI_SESSION_TOKEN_TYPE
    ) {
      return null;
    }
    // Borne inconditionnelle alignée sur `lib/auth/session.ts` : aucun jeton
    // de plus de 7 jours ne peut être accepté côté Site même si sa signature
    // correspond.
    if (
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number" ||
      payload.exp * 1000 <= Date.now() ||
      payload.exp - payload.iat > SESSION_TOKEN_MAX_LIFETIME_SECONDS + 60
    ) {
      return null;
    }
    const userId = typeof payload.sub === "string" ? payload.sub.trim() : "";
    if (!userId) return null;
    return {
      tier: typeof payload.tier === "string" ? payload.tier : "Free",
      userId,
    };
  } catch {
    return null;
  }
}

/**
 * Résolution de l'identité de session.
 *
 * L'API émettrice est l'autorité : un refus explicite (401/403 : jeton révoqué,
 * compte bloqué) invalide la session et ses caches, même si la signature
 * locale reste valide. La signature locale n'est utilisée que si l'API est
 * injoignable (panne réseau), jamais pour contredire un refus connu.
 */
export async function resolveSessionIdentity(
  token: string | null | undefined,
  options?: { strict?: boolean }
): Promise<SessionIdentity | null> {
  const cleanToken = token?.trim();
  // Même confinement que `resolveMaiSession` : un hôte non loopback ne reçoit
  // jamais l'identité de démonstration, quel que soit l'environnement.
  if (
    (await isDevPreviewRequestAllowed()) &&
    (!cleanToken || isDevPreviewToken(cleanToken))
  ) {
    return {
      tier: DEV_PREVIEW_TIER,
      userId: DEV_PREVIEW_USER_ID,
    };
  }
  if (!cleanToken) return null;

  // Un refus déjà établi ne peut pas être annulé par une signature locale.
  if (isMaiSessionRevoked(cleanToken)) {
    return null;
  }

  const resolution = await resolveMaiSession(cleanToken, options);
  if (resolution.status === "ok") {
    const user = resolution.user;
    if (user.id || user.email) {
      return {
        tier: user.tier || "Free",
        userId: user.id || user.email,
      };
    }
    return null;
  }
  if (resolution.status === "refused") {
    return null;
  }

  // API injoignable : repli local explicite en mode non strict uniquement.
  if (options?.strict) {
    return null;
  }
  const localIdentity = await verifyMaiSessionToken(cleanToken);
  return localIdentity;
}

export async function resolveSessionIdentityStrict(
  token: string | null | undefined
): Promise<SessionIdentity | null> {
  return resolveSessionIdentity(token, { strict: true });
}

function readSessionCookie(store: {
  get: (name: string) => { value: string } | undefined;
}): string {
  for (const name of MAI_SESSION_COOKIE_NAMES) {
    const value = store.get(name)?.value;
    if (value) return value;
  }
  return "";
}

function extractToken(req: NextRequest): string {
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (bearer) return bearer;
  return readSessionCookie(req.cookies);
}

export type SessionAuthResult =
  | { ok: true; identity: SessionIdentity }
  | { ok: false; response: NextResponse };

export async function authenticateSession(
  req: NextRequest
): Promise<SessionAuthResult> {
  const identity = await resolveSessionIdentity(extractToken(req));
  if (!identity) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: {
            code: "unauthorized",
            message: "Session invalide ou expirée. Reconnectez-vous.",
          },
        },
        { status: 401 }
      ),
    };
  }
  return { identity, ok: true };
}

/** Pour les Server Actions : identité dérivée du cookie de session signé ou validé. */
export async function getSessionIdentity(): Promise<SessionIdentity | null> {
  const store = await cookies();
  const token = readSessionCookie(store);
  return resolveSessionIdentity(token);
}

/** Variante stricte (Neon / API obligatoire) pour les actions d'administration et de support. */
export async function getSessionIdentityStrict(): Promise<SessionIdentity | null> {
  const store = await cookies();
  const token = readSessionCookie(store);
  return resolveSessionIdentityStrict(token);
}
