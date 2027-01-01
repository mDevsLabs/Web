import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { isAuthOAuthProviderId } from "@/lib/auth/oauth/providers";
import {
  hasLocalPassword,
  unlinkOAuthAccount,
} from "@/lib/auth/oauth/repository";
import { requireSensitiveUser } from "@/lib/auth/require-user";
import { verifyUserPasswordById } from "@/lib/auth/server-auth";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const unlinkSchema = z
  .object({
    currentPassword: z.string().min(1).max(200).optional(),
  })
  .strict();

/**
 * DELETE /api/auth/oauth/[provider]
 * Délie un fournisseur OAuth du compte mAI courant.
 * Exige le mot de passe actuel si le compte en possède un, et interdit de
 * retirer le dernier moyen de connexion d'un compte sans mot de passe.
 */
export async function DELETE(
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
      message: "Connectez-vous pour gérer vos comptes liés.",
    });
  }

  const { provider } = await params;
  if (!isAuthOAuthProviderId(provider)) {
    return errorResponse("not_found", {
      message: "Fournisseur OAuth inconnu.",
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
    if (passwordRequired) {
      const bodyResult = await readBoundedBody(request, 2048);
      if (!bodyResult.ok) {
        return errorResponse("invalid_request", {
          message: "Requête invalide.",
        });
      }
      let json: unknown;
      try {
        json = JSON.parse(bodyResult.text);
      } catch {
        return errorResponse("invalid_request", {
          message: "Corps JSON invalide.",
        });
      }
      const parsed = unlinkSchema.safeParse(json);
      if (!(parsed.success && parsed.data.currentPassword)) {
        return errorResponse("invalid_request", {
          message:
            "Votre mot de passe actuel est requis pour délier ce compte.",
        });
      }
      const matched = await verifyUserPasswordById(
        session.userId,
        parsed.data.currentPassword
      );
      if (!matched) {
        return errorResponse("invalid_credentials", {
          message: "Le mot de passe actuel est incorrect.",
          status: 401,
        });
      }
    }

    const result = await unlinkOAuthAccount({
      provider,
      userId: session.userId,
    });
    if (!result.ok) {
      if (result.reason === "last_login_method") {
        return errorResponse("conflict", {
          message:
            "Impossible de délier votre dernier moyen de connexion. Définissez d'abord un mot de passe local.",
          status: 409,
        });
      }
      return errorResponse("not_found", {
        message: "Ce fournisseur n'est pas lié à votre compte.",
      });
    }

    return NextResponse.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError(`DELETE /api/auth/oauth/${provider}`, error);
    return errorResponse("internal_error", {
      message: "Impossible de délier ce compte pour le moment.",
    });
  }
}
