import { NextResponse } from "next/server";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { consumePasskeyChallenge } from "@/lib/auth/passkey/challenge-store";
import {
  createUserPasskey,
  MAX_PASSKEYS_PER_USER,
} from "@/lib/auth/passkey/store";
import { passkeyRegisterVerifySchema } from "@/lib/auth/passkey/validation";
import {
  verifyWebAuthnRegistration,
  WebAuthnVerificationError,
} from "@/lib/auth/passkey/webauthn";
import {
  requireSensitiveUser,
  unauthorizedResponse,
} from "@/lib/auth/require-user";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * POST /api/auth/passkeys/register/verify
 * Vérifie cryptographiquement l'attestation WebAuthn, consomme le défi à usage
 * unique et enregistre la nouvelle clé d'accès (tout en activant les passkeys).
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const session = await requireSensitiveUser();
  if (!session) {
    return unauthorizedResponse();
  }

  const limited = await enforceApiRateLimit({
    action: "passkey_manage",
    request,
    userId: session.userId,
  });
  if (limited) {
    return limited;
  }

  const bodyResult = await readBoundedBody(request, 32_768);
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

  const parsed = passkeyRegisterVerifySchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  try {
    const storedChallenge = await consumePasskeyChallenge({
      challengeId: parsed.data.challengeId,
      flow: "register",
      userId: session.userId,
    });
    if (!storedChallenge) {
      return errorResponse("invalid_credentials", {
        message: "La demande d'enregistrement a expiré. Veuillez réessayer.",
        status: 400,
      });
    }

    const verified = verifyWebAuthnRegistration({
      attestationObjectBase64Url:
        parsed.data.credential.response.attestationObject,
      clientDataJSONBase64Url: parsed.data.credential.response.clientDataJSON,
      credentialIdBase64Url: parsed.data.credential.id,
      expectedChallenge: storedChallenge.challenge,
      expectedOrigin: storedChallenge.origin,
      expectedRpId: storedChallenge.rpId,
      requireUserVerification: true,
    });

    const created = await createUserPasskey({
      aaguid: verified.aaguid,
      algorithm: verified.algorithm,
      backedUp: verified.backedUp,
      counter: verified.counter,
      credentialId: verified.credentialId,
      deviceType: verified.deviceType,
      name: storedChallenge.name?.trim() || "Clé d'accès",
      publicKey: verified.publicKeySpki,
      transports: parsed.data.credential.response.transports ?? [],
      userId: session.userId,
    });

    if (!created.ok) {
      if (created.reason === "limit_reached") {
        return errorResponse("invalid_request", {
          message: `Vous avez atteint la limite de ${MAX_PASSKEYS_PER_USER} clés d'accès sur ce compte.`,
        });
      }
      return errorResponse("conflict", {
        message: "Cette clé d'accès est déjà enregistrée.",
        status: 409,
      });
    }

    return NextResponse.json(
      { passkey: created.passkey },
      { headers: { "Cache-Control": "no-store" }, status: 201 }
    );
  } catch (error) {
    if (error instanceof WebAuthnVerificationError) {
      return errorResponse("invalid_request", {
        message: error.message,
      });
    }
    logError("POST /api/auth/passkeys/register/verify", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer cette clé d'accès.",
    });
  }
}
