import { type NextRequest, NextResponse } from "next/server";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { disconnectIntegrationProvider } from "@/lib/integrations/token-connection";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * Déconnexion : la ligne survit, marquée `revokedAt`, sans jeton exploitable.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour rompre une liaison externe.",
    });
  }

  const { provider } = await params;
  const bodyResult = await readBoundedJsonBody<{
    connectionId?: unknown;
  } | null>(request, BODY_LIMITS.SIMPLE_ACTION, {
    fallbackOnInvalidJson: null,
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.data;
  const connectionId =
    typeof body?.connectionId === "string" && body.connectionId.trim()
      ? body.connectionId.trim()
      : null;

  try {
    const result = await disconnectIntegrationProvider({
      connectionId,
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
      revokedAtProvider: result.revokedAtProvider ?? false,
      success: true,
    });
  } catch (error) {
    logError(`POST /api/integration/${provider}/disconnect`, error);
    return errorResponse("database_error");
  }
}
