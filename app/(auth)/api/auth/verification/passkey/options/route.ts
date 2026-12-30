import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { createPasskeyChallenge } from "@/lib/auth/passkey/challenge-store";
import { resolveWebAuthnRp } from "@/lib/auth/passkey/rp";
import { getActiveUserPasskeyCredentials } from "@/lib/auth/passkey/store";
import { resolveActiveVerificationChallenge } from "@/lib/auth/verification-challenge";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * POST /api/auth/verification/passkey/options
 * Émet les options WebAuthn (`PublicKeyCredentialRequestOptions`) pour vérifier
 * la connexion en étape 2 via une clé d'accès enregistrée sur le compte.
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const challenge = await resolveActiveVerificationChallenge();
  if (!challenge) {
    return errorResponse("invalid_credentials", {
      message:
        "Session de vérification expirée. Veuillez recommencer la connexion.",
      status: 401,
    });
  }

  const ip = getClientIp(request.headers);
  const rateCheck = await checkAuthRateLimit({
    action: "passkey_verify",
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

  try {
    const active = await getActiveUserPasskeyCredentials(challenge.userId);
    if (!active.enabled || active.credentials.length === 0) {
      return errorResponse("invalid_request", {
        message: "Aucune clé d'accès active n'est configurée sur ce compte.",
      });
    }

    const rp = resolveWebAuthnRp(request);
    const created = await createPasskeyChallenge({
      flow: "authenticate",
      origin: rp.origin,
      rpId: rp.rpId,
      userId: challenge.userId,
    });
    if (!created) {
      return errorResponse("service_unavailable", {
        message:
          "Impossible d'initialiser la vérification par clé d'accès pour le moment.",
      });
    }

    return NextResponse.json(
      {
        challengeId: created.challengeId,
        options: {
          allowCredentials: active.credentials.map((cred) => ({
            id: cred.credentialId,
            ...(Array.isArray(cred.transports) && cred.transports.length > 0
              ? { transports: cred.transports }
              : {}),
            type: "public-key",
          })),
          challenge: created.challenge,
          rpId: rp.rpId,
          timeout: 60_000,
          userVerification: "required",
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/auth/verification/passkey/options", error);
    return errorResponse("service_unavailable", {
      message:
        "Impossible de démarrer la vérification par clé d'accès pour le moment.",
    });
  }
}
