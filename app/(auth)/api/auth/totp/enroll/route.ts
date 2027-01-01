import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import {
  requireSensitiveUser,
  unauthorizedResponse,
} from "@/lib/auth/require-user";
import { verifyUserPasswordById } from "@/lib/auth/server-auth";
import {
  enrollUserTotp,
  getUserTotpStatus,
  isTotpVaultConfigured,
  verifyUserTotpOrBackupCode,
} from "@/lib/auth/totp";
import { totpEnrollSchema } from "@/lib/auth/totp/validation";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * Initialise un enrôlement TOTP pour le compte connecté (session stricte
 * exigée).
 *
 * Sécurité : si une 2FA est DÉJÀ vérifiée sur le compte, le remplacement exige
 * une preuve fraîche (mot de passe actuel ou code TOTP/récupération valide)
 * afin qu'une session seule ne puisse pas écraser ni désactiver la 2FA.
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
    action: "totp_manage",
    request,
    userId: session.userId,
  });
  if (limited) {
    return limited;
  }

  if (!isTotpVaultConfigured()) {
    return errorResponse("service_unavailable", {
      message: "La double authentification est momentanément indisponible.",
      status: 503,
    });
  }

  const currentStatus = await getUserTotpStatus(session.userId);
  if (currentStatus.verified) {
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

    let parsedJson: unknown = {};
    if (bodyResult.text.trim()) {
      try {
        parsedJson = JSON.parse(bodyResult.text);
      } catch {
        return errorResponse("invalid_request", {
          message: "Corps JSON invalide.",
        });
      }
    }

    const parsed = totpEnrollSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    if (!parsed.data.code && !parsed.data.password) {
      return errorResponse("access_denied", {
        message:
          "Un code TOTP valide ou votre mot de passe actuel est requis pour remplacer la 2FA.",
        status: 403,
      });
    }

    let authorized = false;
    if (parsed.data.code) {
      const check = await verifyUserTotpOrBackupCode({
        code: parsed.data.code,
        requireVerified: true,
        userId: session.userId,
      });
      authorized = check.valid;
    }
    if (!authorized && parsed.data.password) {
      authorized = await verifyUserPasswordById(
        session.userId,
        parsed.data.password
      );
    }

    if (!authorized) {
      return errorResponse("access_denied", {
        message:
          "Vérification refusée : code 2FA ou mot de passe actuel invalide.",
        status: 403,
      });
    }
  }

  const accountLabel =
    session.user.email || session.user.username || session.userId;
  const enrollment = await enrollUserTotp({
    accountLabel,
    issuer: "mAI",
    userId: session.userId,
  });

  // Noir sur blanc explicite + zone de silence conforme pour garantir le scan
  // sur Microsoft Authenticator, Google Authenticator, Mots de passe d'Apple, etc.
  const qrDataUrl = await QRCode.toDataURL(enrollment.otpauthUrl, {
    color: { dark: "#000000", light: "#FFFFFF" },
    errorCorrectionLevel: "M",
    margin: 4,
    width: 256,
  });

  return NextResponse.json(
    {
      backupCodes: enrollment.backupCodes,
      otpauthUrl: enrollment.otpauthUrl,
      qrDataUrl,
      secret: enrollment.secret,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
