import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getConnectorDefinition } from "@/lib/connectors/registry";
import { dbReady } from "@/lib/db/queries/connection";
import { connectorIndexItem, integrationConnection } from "@/lib/db/schema";
import { getConnectionById } from "@/lib/integrations/accounts";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import { getPrimaryConnection } from "@/lib/integrations/repository";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const patchSchema = z
  .object({
    connectionId: z.string().uuid().optional(),
    enabledServices: z.array(z.string().min(1).max(32)).max(10).optional(),
    services: z.array(z.string().min(1).max(32)).max(10).optional(),
  })
  .refine(
    (v) => Array.isArray(v.enabledServices) || Array.isArray(v.services),
    {
      message: "Liste des services manquante.",
    }
  );

/**
 * PATCH /api/integration/[provider]/services
 * Active ou désactive individuellement les sous-services d'un connecteur
 * (ex. Gmail, Agenda, Drive sous une seule connexion Google).
 * Désactiver un service purge immédiatement ses entrées d'index associées.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  const auth = await requireUser();
  if (!auth) return unauthorizedResponse();

  const { provider } = await params;
  const def = getConnectorDefinition(provider);
  const descriptor = getIntegrationProvider(provider);
  if (!(def && descriptor)) {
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
  const parsed = patchSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const rawServices = parsed.data.enabledServices ?? parsed.data.services ?? [];
  const allowedServiceIds = new Set(def.services.map((s) => s.id));
  const nextServices = [
    ...new Set(rawServices.filter((s) => allowedServiceIds.has(s))),
  ];

  const row = parsed.data.connectionId
    ? await getConnectionById({
        connectionId: parsed.data.connectionId,
        provider: descriptor.id,
        userId: auth.userId,
      })
    : await getPrimaryConnection({
        provider: descriptor.id,
        userId: auth.userId,
      });
  if (!row) {
    return errorResponse("not_found", {
      message: `${def.label} n'est pas connecté.`,
    });
  }

  const db = await dbReady();
  const prevServices = Array.isArray(row.enabledServices)
    ? row.enabledServices
    : [];
  const disabledServices = prevServices.filter(
    (s) => !nextServices.includes(s)
  );

  await db
    .update(integrationConnection)
    .set({ enabledServices: nextServices, updatedAt: new Date() })
    .where(
      and(
        eq(integrationConnection.id, row.id),
        eq(integrationConnection.userId, auth.userId)
      )
    );

  // Purge immédiate de l'index pour tout service désactivé.
  for (const service of disabledServices) {
    await db
      .delete(connectorIndexItem)
      .where(
        and(
          eq(connectorIndexItem.userId, auth.userId),
          eq(connectorIndexItem.provider, provider),
          eq(connectorIndexItem.service, service)
        )
      )
      .catch(() => {});
  }

  return Response.json({ enabledServices: nextServices, ok: true });
}
