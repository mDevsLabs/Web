// Installation d'un modèle MCP du catalogue statique (lib/mcp-templates).
// La logique vit dans `lib/mcp-templates/install.ts`, partagée avec
// `/api/mcp/templates` : aucun secret n'est accepté ni créé ici, les tokens
// sont saisis ensuite dans la fiche du serveur (stockage chiffré).

import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { toMcpServerDto } from "@/lib/mcp/dto";
import { installMcpTemplate } from "@/lib/mcp-templates/install";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

export async function POST(request: Request) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const userId = user.id || user.email;

  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.STANDARD_CRUD,
    {
      fallbackOnInvalidJson: {},
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const json = bodyResult.data;
  const parsed = z.object({ templateId: z.string().min(1) }).safeParse(json);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: "Identifiant de modèle invalide.",
    });
  }

  const tierResult = await resolveEffectiveUserTier(user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  const result = await installMcpTemplate({
    templateId: parsed.data.templateId,
    tier: tierResult.tier,
    userId,
  });

  if (!result.ok) {
    return errorResponse(result.code, { message: result.message });
  }

  return Response.json(
    {
      alreadyInstalled: result.alreadyInstalled,
      message: result.message,
      requiresConfiguration: result.requiresConfiguration,
      server: toMcpServerDto(result.server),
      template: result.template.name,
    },
    { status: result.alreadyInstalled ? 200 : 201 }
  );
}
