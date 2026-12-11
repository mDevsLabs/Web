import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { errorResponse } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import {
  requireSensitiveUser,
  unauthorizedResponse,
} from "@/lib/auth/require-user";
import { enrollUserTotp, isTotpVaultConfigured } from "@/lib/auth/totp";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * Initialise un enrôlement TOTP pour le compte connecté (session stricte
 * exigée). Retourne le secret, l'URI otpauth, le QR code et les codes de
 * secours une seule fois ; refuse explicitement si le coffre est absent.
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
      message: "Le coffre de secrets n'est pas configuré sur cette instance.",
      status: 503,
    });
  }

  const accountLabel =
    session.user.email || session.user.username || session.userId;
  const enrollment = await enrollUserTotp({
    accountLabel,
    issuer: "mAI",
    userId: session.userId,
  });

  const qrDataUrl = await QRCode.toDataURL(enrollment.otpauthUrl, {
    margin: 2,
    width: 240,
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
