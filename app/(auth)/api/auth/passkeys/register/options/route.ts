import { NextResponse } from "next/server";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { hasLocalPassword } from "@/lib/auth/oauth/repository";
import { createPasskeyChallenge } from "@/lib/auth/passkey/challenge-store";
import { resolveWebAuthnRp } from "@/lib/auth/passkey/rp";
import {
  listUserPasskeyCredentialIds,
  MAX_PASSKEYS_PER_USER,
} from "@/lib/auth/passkey/store";
import { passkeyRegisterOptionsSchema } from "@/lib/auth/passkey/validation";
import { SUPPORTED_COSE_ALGORITHMS } from "@/lib/auth/passkey/webauthn";
import {
  requireSensitiveUser,
  unauthorizedResponse,
} from "@/lib/auth/require-user";
import { verifyUserPasswordById } from "@/lib/auth/server-auth";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * POST /api/auth/passkeys/register/options
 * Vérifie le mot de passe actuel et émet les options WebAuthn
 * (`PublicKeyCredentialCreationOptions`) pour enregistrer une nouvelle clé.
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

  const parsed = passkeyRegisterOptionsSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  try {
    const hasPassword = await hasLocalPassword(session.userId);
    if (!hasPassword) {
      return errorResponse("access_denied", {
        message:
          "Définissez d'abord un mot de passe local dans la section « Sécurité & Mot de passe » avant d'ajouter une clé d'accès.",
        status: 403,
      });
    }

    const validPassword = await verifyUserPasswordById(
      session.userId,
      parsed.data.password
    );
    if (!validPassword) {
      return errorResponse("access_denied", {
        message: "Mot de passe actuel incorrect.",
        status: 403,
      });
    }

    const existingCredentials = await listUserPasskeyCredentialIds(
      session.userId
    );
    if (existingCredentials.length >= MAX_PASSKEYS_PER_USER) {
      return errorResponse("invalid_request", {
        message: `Vous avez atteint la limite de ${MAX_PASSKEYS_PER_USER} clés d'accès sur ce compte.`,
      });
    }

    const rp = resolveWebAuthnRp(request);
    const createdChallenge = await createPasskeyChallenge({
      flow: "register",
      name: parsed.data.name,
      origin: rp.origin,
      rpId: rp.rpId,
      userId: session.userId,
    });
    if (!createdChallenge) {
      return errorResponse("service_unavailable", {
        message:
          "Impossible d'initialiser l'enregistrement de clé d'accès pour le moment.",
      });
    }

    const userHandle = Buffer.from(session.userId, "utf8").toString(
      "base64url"
    );
    const userName =
      session.user.email || session.user.username || session.userId;
    const displayName =
      session.user.username || session.user.email || "Utilisateur mAI";

    return NextResponse.json(
      {
        challengeId: createdChallenge.challengeId,
        options: {
          attestation: "none",
          authenticatorSelection: {
            residentKey: "preferred",
            userVerification: "required",
          },
          challenge: createdChallenge.challenge,
          excludeCredentials: existingCredentials.map((cred) => ({
            id: cred.credentialId,
            ...(cred.transports.length > 0
              ? { transports: cred.transports }
              : {}),
            type: "public-key",
          })),
          pubKeyCredParams: SUPPORTED_COSE_ALGORITHMS.map((alg) => ({
            alg,
            type: "public-key",
          })),
          rp: {
            id: rp.rpId,
            name: rp.rpName,
          },
          timeout: 60_000,
          user: {
            displayName,
            id: userHandle,
            name: userName,
          },
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/auth/passkeys/register/options", error);
    return errorResponse("internal_error", {
      message: "Impossible de préparer l'enregistrement de la clé d'accès.",
    });
  }
}
