import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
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
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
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
