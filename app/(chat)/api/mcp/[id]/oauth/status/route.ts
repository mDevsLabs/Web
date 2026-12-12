import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getMcpServerById } from "@/lib/db/queries";
import { getMcpOAuthStatus } from "@/lib/mcp/oauth";

/**
 * Expose l'état réel de la connexion OAuth d'un serveur MCP (statut, expiration,
 * scopes autorisés), sans jamais révéler les valeurs chiffrées du coffre.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required");
  }
  const canonicalUserId = auth.user.id?.trim();
  if (!canonicalUserId) {
    return errorResponse("auth_required");
  }

  const { id } = await params;
  const server = await getMcpServerById({ id, userId: canonicalUserId });
  if (!server) {
    return errorResponse("not_found", {
      message: "Serveur MCP introuvable.",
    });
  }
  if (server.authType !== "oauth2") {
    return errorResponse("invalid_request", {
      message: "Ce serveur MCP n'utilise pas OAuth 2.0.",
    });
  }

  const oauthStatus = await getMcpOAuthStatus({
    serverId: server.id,
    userId: canonicalUserId,
  });

  return Response.json({
    enabled: server.isEnabled,
    oauthStatus,
    serverId: server.id,
    templateId: server.templateId,
  });
}
