import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  MAX_ACCOUNT_ALIAS_LENGTH,
  renameConnection,
  setPrimaryConnection,
} from "@/lib/integrations/accounts";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import { disconnectIntegrationProvider } from "@/lib/integrations/token-connection";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const patchAccountSchema = z.object({
  connectionId: z.string().uuid(),
  displayAlias: z.string().max(MAX_ACCOUNT_ALIAS_LENGTH).nullable().optional(),
  makePrimary: z.boolean().optional(),
});

const deleteAccountSchema = z.object({
  connectionId: z.string().uuid(),
});

/**
 * PATCH /api/integration/[provider]/accounts
 * Renomme un compte connecté (`displayAlias`) et/ou le définit comme compte
 * principal par défaut (`makePrimary: true`).
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour gérer vos comptes connectés.",
    });
  }

  const { provider } = await params;
  const descriptor = getIntegrationProvider(provider);
  if (!descriptor) {
    return errorResponse("not_found", { message: "Connecteur inconnu." });
  }

  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.SIMPLE_ACTION,
    {
      fallbackOnInvalidJson: null,
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const parsed = patchAccountSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  try {
    const { connectionId, displayAlias, makePrimary } = parsed.data;
    if (displayAlias !== undefined) {
      const renamed = await renameConnection({
        connectionId,
        displayAlias,
        provider: descriptor.id,
        userId: auth.userId,
      });
      if (!renamed) {
        return errorResponse("not_found", {
          message: "Compte connecté introuvable.",
        });
      }
    }
    if (makePrimary === true) {
      const updated = await setPrimaryConnection({
        connectionId,
        provider: descriptor.id,
        userId: auth.userId,
      });
      if (!updated) {
        return errorResponse("not_found", {
          message: "Compte connecté introuvable.",
        });
      }
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError(`PATCH /api/integration/${provider}/accounts`, error);
    return errorResponse("database_error");
  }
}

/**
 * DELETE /api/integration/[provider]/accounts
 * Déconnecte un compte spécifique sans retirer les autres comptes du fournisseur.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour déconnecter ce compte.",
    });
  }

  const { provider } = await params;
  const bodyResult2 = await readBoundedJsonBody(
    request,
    BODY_LIMITS.SIMPLE_ACTION,
    {
      fallbackOnInvalidJson: null,
    }
  );
  if (!bodyResult2.ok) {
    return bodyResult2.response;
  }
  const parsed = deleteAccountSchema.safeParse(bodyResult2.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  try {
    const result = await disconnectIntegrationProvider({
      connectionId: parsed.data.connectionId,
      provider,
      userId: auth.userId,
    });
    if (!result.ok) {
      return errorResponse(result.code, { message: result.message });
    }
    return NextResponse.json({
      deletedIndexItems: result.deletedIndexItems ?? 0,
      message: result.message,
      revoked: result.revoked,
      success: true,
    });
  } catch (error) {
    logError(`DELETE /api/integration/${provider}/accounts`, error);
    return errorResponse("database_error");
  }
}
