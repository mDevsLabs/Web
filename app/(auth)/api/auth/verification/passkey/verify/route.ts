import { NextResponse } from "next/server";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { consumePasskeyChallenge } from "@/lib/auth/passkey/challenge-store";
import {
  findUserPasskeyByCredentialId,
  getActiveUserPasskeyCredentials,
  recordPasskeyUsage,
} from "@/lib/auth/passkey/store";
import { passkeyAuthenticateVerifySchema } from "@/lib/auth/passkey/validation";
import {
  verifyWebAuthnAuthentication,
  WebAuthnVerificationError,
} from "@/lib/auth/passkey/webauthn";
import {
  finalizeVerificationSession,
  resolveActiveVerificationChallenge,
} from "@/lib/auth/verification-challenge";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * POST /api/auth/verification/passkey/verify
 * Vérifie l'assertion cryptographique WebAuthn, met à jour le compteur
 * anti-clonage et émet la session finale de connexion.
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

  const bodyResult = await readBoundedBody(request, 16_384);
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

  const parsed = passkeyAuthenticateVerifySchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  try {
    const storedChallenge = await consumePasskeyChallenge({
      challengeId: parsed.data.challengeId,
      flow: "authenticate",
      userId: challenge.userId,
    });
    if (!storedChallenge) {
      return errorResponse("invalid_credentials", {
        message: "Le défi de clé d'accès a expiré. Veuillez réessayer.",
        status: 401,
      });
    }

    const active = await getActiveUserPasskeyCredentials(challenge.userId);
    if (!active.enabled) {
      return errorResponse("invalid_credentials", {
        message: "Les clés d'accès ne sont pas activées sur ce compte.",
        status: 401,
      });
    }

    const passkey = await findUserPasskeyByCredentialId(
      challenge.userId,
      parsed.data.credential.id
    );
    if (!passkey) {
      return errorResponse("invalid_credentials", {
        message: "Clé d'accès non reconnue pour ce compte.",
        status: 401,
      });
    }

    const verified = verifyWebAuthnAuthentication({
      algorithm: passkey.algorithm,
      authenticatorDataBase64Url:
        parsed.data.credential.response.authenticatorData,
      clientDataJSONBase64Url: parsed.data.credential.response.clientDataJSON,
      expectedChallenge: storedChallenge.challenge,
      expectedOrigin: storedChallenge.origin,
      expectedRpId: storedChallenge.rpId,
      publicKeySpkiBase64Url: passkey.publicKey,
      requireUserVerification: true,
      signatureBase64Url: parsed.data.credential.response.signature,
      storedCounter: Number(passkey.counter || 0),
    });

    await recordPasskeyUsage({
      id: passkey.id,
      nextCounter: verified.nextCounter,
      userId: challenge.userId,
    });

    const finalized = await finalizeVerificationSession({
      challenge,
      ip,
      userAgent: request.headers.get("user-agent") || "",
    });
    if (!finalized.ok) {
      return errorResponse(finalized.code, {
        message: finalized.message,
        status: finalized.status,
      });
    }

    return NextResponse.json(
      {
        ...(finalized.returnTo ? { returnTo: finalized.returnTo } : {}),
        status: "authenticated",
        success: true,
        tier: finalized.tier,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof WebAuthnVerificationError) {
      return errorResponse("invalid_credentials", {
        message: error.message,
        status: 401,
      });
    }
    logError("POST /api/auth/verification/passkey/verify", error);
    return errorResponse("service_unavailable", {
      message: "Impossible de valider la clé d'accès pour le moment.",
    });
  }
}
