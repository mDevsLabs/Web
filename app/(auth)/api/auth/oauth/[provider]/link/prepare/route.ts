import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { getAuthOAuthProviderSpec } from "@/lib/auth/oauth/config";
import { isAuthOAuthProviderId } from "@/lib/auth/oauth/providers";
import { hasLocalPassword } from "@/lib/auth/oauth/repository";
import {
  AUTH_OAUTH_REAUTH_TTL_S,
  authOAuthCookiePath,
  authOAuthReauthCookieName,
  issueLinkReauthCookie,
} from "@/lib/auth/oauth/state";
import { requireSensitiveUser } from "@/lib/auth/require-user";
import { verifyUserPasswordById } from "@/lib/auth/server-auth";
import { isUserTotpEnabled, verifyUserTotpOrBackupCode } from "@/lib/auth/totp";
import { isProductionEnvironment } from "@/lib/constants";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const prepareSchema = z
  .object({
    currentPassword: z.string().min(1).max(200).optional(),
    totpCode: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

/**
 * POST /api/auth/oauth/[provider]/link/prepare
 * Vérifie le mot de passe actuel (si le compte en possède un) ET le code 2FA
 * TOTP (si la 2FA est active — R-02c) avant de délivrer un cookie de
 * ré-authentification court (2 min, usage unique) consommé par
 * `GET /api/auth/oauth/[provider]/connect?mode=link`.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const session = await requireSensitiveUser();
  if (!session) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour lier un compte externe.",
    });
  }

  const { provider } = await params;
  if (!isAuthOAuthProviderId(provider)) {
    return errorResponse("not_found", {
      message: "Fournisseur OAuth inconnu.",
    });
  }
  if (!(isEncryptionConfigured() && getAuthOAuthProviderSpec(provider))) {
    return errorResponse("service_unavailable", {
      message: "Ce fournisseur OAuth n'est pas configuré sur cette instance.",
    });
  }

  const limited = await enforceApiRateLimit({
    action: "profile_credentials",
    request,
    userId: session.userId,
  });
  if (limited) {
    return limited;
  }

  try {
    const passwordRequired = await hasLocalPassword(session.userId);
    // R-02c : état TOTP lu en fail-closed (503 si illisible).
    let totpRequired = false;
    try {
      totpRequired = await isUserTotpEnabled(session.userId);
    } catch {
      return errorResponse("service_unavailable", {
        message: "Vérification 2FA indisponible. Réessayez dans un instant.",
      });
    }

    let parsedData: z.infer<typeof prepareSchema> = {};
    if (passwordRequired || totpRequired) {
      const bodyResult = await readBoundedBody(request, 2048);
      if (!bodyResult.ok) {
        return errorResponse("invalid_request", {
          message:
            bodyResult.reason === "too_large"
              ? "Requête trop volumineuse."
              : "Requête invalide.",
          status: bodyResult.reason === "too_large" ? 413 : 400,
        });
      }
      let json: unknown;
      try {
        json = JSON.parse(bodyResult.text || "{}");
      } catch {
        return errorResponse("invalid_request", {
          message: "Corps JSON invalide.",
        });
      }
      const parsed = prepareSchema.safeParse(json);
      if (!parsed.success) {
        return errorResponse("invalid_request", {
          message: "Données de confirmation invalides.",
        });
      }
      parsedData = parsed.data;
    }

    if (passwordRequired) {
      if (!parsedData.currentPassword) {
        return errorResponse("invalid_request", {
          message: "Votre mot de passe actuel est requis pour lier ce compte.",
        });
      }
      const matched = await verifyUserPasswordById(
        session.userId,
        parsedData.currentPassword
      );
      if (!matched) {
        return errorResponse("invalid_credentials", {
          message: "Le mot de passe actuel est incorrect.",
          status: 401,
        });
      }
    }

    if (totpRequired) {
      const totpRateCheck = await checkAuthRateLimit({
        action: "verify_totp",
        identifier: session.userId,
        ip: getClientIp(request.headers),
      });
      if (!totpRateCheck.allowed) {
        return errorResponse("rate_limited", {
          details: { retryAfterSeconds: totpRateCheck.retryAfterSeconds },
          headers: {
            "Retry-After": String(totpRateCheck.retryAfterSeconds),
          },
          message:
            "Trop de tentatives de vérification 2FA. Réessayez dans quelques minutes.",
        });
      }
      if (!parsedData.totpCode) {
        return errorResponse("invalid_request", {
          message:
            "Votre code de double authentification (2FA) est requis pour lier ce compte.",
        });
      }
      const verification = await verifyUserTotpOrBackupCode({
        code: parsedData.totpCode,
        requireVerified: true,
        userId: session.userId,
      });
      if (!verification.valid) {
        return errorResponse("invalid_credentials", {
          message: "Code de double authentification invalide ou expiré.",
          status: 401,
        });
      }
    }

    const base = request.nextUrl.basePath ?? "";
    const connectUrl = `${base}/api/auth/oauth/${provider}/connect?mode=link`;

    if (!(passwordRequired || totpRequired)) {
      return NextResponse.json(
        { connectUrl, ok: true },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const reauthCookie = await issueLinkReauthCookie({
      provider,
      totpVerified: totpRequired,
      userId: session.userId,
    });
    if (!reauthCookie) {
      return errorResponse("service_unavailable", {
        message: "Impossible de préparer la liaison sécurisée.",
      });
    }

    const response = NextResponse.json(
      { connectUrl, ok: true },
      { headers: { "Cache-Control": "no-store" } }
    );
    response.cookies.set({
      httpOnly: true,
      maxAge: AUTH_OAUTH_REAUTH_TTL_S,
      name: authOAuthReauthCookieName(provider),
      path: authOAuthCookiePath(base),
      sameSite: "lax",
      secure: isProductionEnvironment || request.nextUrl.protocol === "https:",
      value: reauthCookie,
    });
    return response;
  } catch (error) {
    logError(`POST /api/auth/oauth/${provider}/link/prepare`, error);
    return errorResponse("internal_error", {
      message: "Impossible de préparer la liaison de ce compte.",
    });
  }
}
