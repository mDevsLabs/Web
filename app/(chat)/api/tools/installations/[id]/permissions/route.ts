import { z } from "zod";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { updateInstallationPermissions } from "@/lib/tools-platform/audit";
import { APP_PERMISSIONS } from "@/lib/tools-platform/permissions";

const patchSchema = z.object({
  isEnabled: z.boolean().optional(),
  revokedPermissions: z.array(z.enum(APP_PERMISSIONS)).optional(),
  toolPolicies: z
    .record(z.string(), z.enum(["always_ask", "session_allow", "auto_read"]))
    .optional(),
});

/**
 * PATCH /api/tools/installations/[id]/permissions — Révocation granulaire
 * dynamique des permissions et réglage des politiques d'approbation par outil.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }

  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }

  const { id } = await params;

  try {
    const json = await request.json();
    const parsed = patchSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const updated = await updateInstallationPermissions({
      installationId: id,
      isEnabled: parsed.data.isEnabled,
      revokedPermissions: parsed.data.revokedPermissions,
      toolPolicies: parsed.data.toolPolicies,
      userId: session.userId,
    });

    if (!updated) {
      return errorResponse("not_found", {
        message: "Installation d'application introuvable.",
      });
    }

    return Response.json({ installation: updated });
  } catch (error) {
    logError("PATCH /api/tools/installations/[id]/permissions", error);
    return errorResponse("internal_error", {
      message: "Impossible de mettre à jour les permissions de l'application.",
    });
  }
}
