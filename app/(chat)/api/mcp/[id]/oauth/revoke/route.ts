import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getMcpServerById, getMcpServerSecrets } from "@/lib/db/queries";
import { extractMcpSecretKeys, toMcpServerDto } from "@/lib/mcp/dto";
import { revokeMcpOAuthConnection } from "@/lib/mcp/oauth";
import { redactMcpError } from "@/lib/mcp/redaction";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

async function handleRevoke(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }

  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required");
  }
  const canonicalUserId = auth.user.id?.trim();
  if (!canonicalUserId) {
    return errorResponse("auth_required", {
      message: "Identifiant utilisateur canonique introuvable.",
    });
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

  try {
    const revoked = await revokeMcpOAuthConnection({
      disableServer: true,
      serverId: id,
      userId: canonicalUserId,
    });
    const [updatedServer, secretRows] = await Promise.all([
      getMcpServerById({ id, userId: canonicalUserId }),
      getMcpServerSecrets({ serverId: id, userId: canonicalUserId }).catch(
        () => []
      ),
    ]);
    return Response.json({
      oauthStatus: revoked.status,
      revokedUpstream: revoked.revokedUpstream,
      server: updatedServer
        ? {
            ...toMcpServerDto(updatedServer, extractMcpSecretKeys(secretRows)),
            oauthStatus: revoked.status,
          }
        : null,
      success: true,
    });
  } catch (error) {
    logError("POST /api/mcp/[id]/oauth/revoke", {
      reason: redactMcpError(error),
      serverId: id,
    });
    return errorResponse("internal_error", {
      message: "Impossible de révoquer la connexion OAuth.",
    });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleRevoke(request, context);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleRevoke(request, context);
}
