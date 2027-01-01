import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { setLastLoginMethodCookie } from "@/lib/auth/oauth/last-method.server";
import { linkOAuthAccount } from "@/lib/auth/oauth/repository";
import {
  consumePendingOAuthTotpLink,
  LOGIN_VERIFY_COOKIE,
  OTP_CHALLENGE_COOKIE,
  TOTP_CHALLENGE_COOKIE,
  TOTP_OAUTH_LINK_COOKIE,
  verifyLoginVerifyChallengeToken,
  verifyTotpChallengeToken,
} from "@/lib/auth/otp-challenge";
import { completeTotpLoginSession } from "@/lib/auth/server-auth";
import { setMaiSessionToken } from "@/lib/auth/session";
import { verifyUserTotpOrBackupCode } from "@/lib/auth/totp";
import { totpChallengeCodeSchema } from "@/lib/auth/totp/validation";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const GENERIC_CHALLENGE_ERROR = "Code de vérification invalide ou expiré.";

/**
 * Valide le challenge TOTP (code 6 chiffres ou code de secours à usage unique)
 * entre l'authentification initiale et l'émission du cookie de session final.
 * Ne journalise jamais le code soumis et répond de manière uniforme pour éviter
 * tout oracle sur l'état du compte.
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const cookieStore = await cookies();
  const rawTotpChallenge = cookieStore.get(TOTP_CHALLENGE_COOKIE)?.value;
  const rawLoginVerifyChallenge = cookieStore.get(LOGIN_VERIFY_COOKIE)?.value;
  const challenge =
    (await verifyTotpChallengeToken(rawTotpChallenge)) ??
    (await verifyLoginVerifyChallengeToken(rawLoginVerifyChallenge));
  if (!challenge) {
    return errorResponse("invalid_credentials", {
      message: GENERIC_CHALLENGE_ERROR,
      status: 401,
    });
  }

  const ip = getClientIp(request.headers);
  const rateCheck = await checkAuthRateLimit({
    action: "verify_totp",
    identifier: challenge.userId,
    ip,
  });
  if (!rateCheck.allowed) {
    return errorResponse("rate_limited", {
      details: { retryAfterSeconds: rateCheck.retryAfterSeconds },
      headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      message:
        "Trop de tentatives de vérification. Veuillez réessayer dans quelques minutes.",
    });
  }

  const bodyResult = await readBoundedBody(request, 2048);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message:
        bodyResult.reason === "too_large"
          ? "Requête trop volumineuse."
          : "Impossible de lire la requête.",
      status: bodyResult.reason === "too_large" ? 413 : 400,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", {
      message: "Corps JSON invalide.",
    });
  }

  const parsed = totpChallengeCodeSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const verification = await verifyUserTotpOrBackupCode({
    code: parsed.data.code,
    requireVerified: true,
    userId: challenge.userId,
  });

  if (!verification.valid) {
    console.info("[totp] Échec de vérification du challenge de connexion", {
      reason: verification.reason ?? "unknown",
      userId: challenge.userId,
    });
    if (
      verification.reason === "decrypt_failed" ||
      verification.reason === "vault_unconfigured"
    ) {
      return errorResponse("service_unavailable", {
        message:
          "Votre clé TOTP ne peut pas être vérifiée sur cette instance. Utilisez « Autres méthodes de connexion » (code par e-mail ou code de récupération) puis ré-activez la 2FA dans vos paramètres.",
        status: 503,
      });
    }
    return errorResponse("invalid_credentials", {
      message: GENERIC_CHALLENGE_ERROR,
      status: 401,
    });
  }

  // R-02b : si le challenge porte une liaison OAuth différée par e-mail vérifié,
  // consommer et lier UNIQUEMENT après validation réussie du code TOTP.
  if ("hasPendingOAuthLink" in challenge && challenge.hasPendingOAuthLink) {
    const pendingLink = challenge.jti
      ? await consumePendingOAuthTotpLink({
          jti: challenge.jti,
          userId: challenge.userId,
        })
      : null;
    if (!pendingLink) {
      try {
        cookieStore.delete(TOTP_CHALLENGE_COOKIE);
        cookieStore.delete(TOTP_OAUTH_LINK_COOKIE);
        cookieStore.delete(LOGIN_VERIFY_COOKIE);
        cookieStore.delete(OTP_CHALLENGE_COOKIE);
      } catch {
        // Contexte de test sans écriture cookies.
      }
      return errorResponse("invalid_credentials", {
        message: GENERIC_CHALLENGE_ERROR,
        status: 401,
      });
    }
    const linked = await linkOAuthAccount({
      emailVerified: pendingLink.emailVerified,
      provider: pendingLink.provider,
      providerAccountId: pendingLink.providerAccountId,
      providerEmail: pendingLink.providerEmail,
      providerLabel: pendingLink.providerLabel,
      userId: challenge.userId,
    });
    if (!linked.ok) {
      try {
        cookieStore.delete(TOTP_CHALLENGE_COOKIE);
        cookieStore.delete(TOTP_OAUTH_LINK_COOKIE);
        cookieStore.delete(LOGIN_VERIFY_COOKIE);
        cookieStore.delete(OTP_CHALLENGE_COOKIE);
      } catch {
        // Contexte de test sans écriture cookies.
      }
      return errorResponse("conflict", {
        message: "Impossible de lier ce fournisseur OAuth à votre compte.",
        status: 409,
      });
    }
  }

  const sessionResult = await completeTotpLoginSession({
    ip,
    userAgent: request.headers.get("user-agent") || "",
    userId: challenge.userId,
  });

  if (!sessionResult.success || !sessionResult.token) {
    return errorResponse("invalid_credentials", {
      message: GENERIC_CHALLENGE_ERROR,
      status: 401,
    });
  }

  await setMaiSessionToken(sessionResult.token);
  await setLastLoginMethodCookie(challenge.loginMethod ?? "email");
  try {
    cookieStore.delete(TOTP_CHALLENGE_COOKIE);
    cookieStore.delete(TOTP_OAUTH_LINK_COOKIE);
    cookieStore.delete(LOGIN_VERIFY_COOKIE);
    cookieStore.delete(OTP_CHALLENGE_COOKIE);
  } catch {
    // Contexte de test sans écriture cookies.
  }

  console.info("[totp] Challenge de connexion validé", {
    method: verification.method,
    userId: challenge.userId,
  });

  return NextResponse.json(
    {
      ...(challenge.returnTo ? { returnTo: challenge.returnTo } : {}),
      status: "authenticated",
      success: true,
      tier: sessionResult.tier,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
