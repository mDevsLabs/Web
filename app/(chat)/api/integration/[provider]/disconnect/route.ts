import { type NextRequest, NextResponse } from "next/server";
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
  const body = (await request.json().catch(() => null)) as {
    connectionId?: unknown;
  } | null;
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
