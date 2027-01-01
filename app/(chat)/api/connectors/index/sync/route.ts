import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { getConnectorIndexAdapter } from "@/lib/connectors/index/adapters";
import { runConnectorSyncForUser } from "@/lib/connectors/index/sync-runner";
import { getConnectorDefinition } from "@/lib/connectors/registry";
import { isConnectorEnabled } from "@/lib/features/connector-research-flags";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const syncSchema = z.object({
  force: z.boolean().optional(),
  provider: z.string().min(1).max(32),
  service: z.string().min(1).max(32).optional(),
});

/**
 * POST /api/connectors/index/sync — Synchronisation incrémentale manuelle
 * bornée, soumise au rate-limit et aux quotas du forfait.
 */
export async function POST(request: Request) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  const session = await requireUser();
  if (!session) return unauthorizedResponse();

  const limited = await enforceApiRateLimit({
    action: "connector_sync",
    request,
    userId: session.userId,
  });
  if (limited) return limited;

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
  const parsed = syncSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }
  const def = getConnectorDefinition(parsed.data.provider);
  if (!def) {
    return errorResponse("not_found", { message: "Connecteur inconnu." });
  }
  if (!isConnectorEnabled(def.id)) {
    return errorResponse("service_unavailable", {
      message: `Le connecteur ${def.label} est désactivé.`,
    });
  }
  const adapter = await getConnectorIndexAdapter(def.id);
  if (!adapter) {
    return errorResponse("service_unavailable", {
      message: `L'indexation de ${def.label} n'est pas encore disponible.`,
    });
  }

  const tierResult = await resolveEffectiveUserTier(session.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  try {
    const services = parsed.data.service
      ? [parsed.data.service]
      : [...adapter.services];
    const results: Awaited<ReturnType<typeof runConnectorSyncForUser>>[] = [];
    for (const svc of services) {
      results.push(
        await runConnectorSyncForUser({
          adapter,
          force: parsed.data.force ?? true,
          service: svc,
          tier: tierResult.tier,
          userId: session.userId,
        })
      );
    }
    return Response.json({ results });
  } catch (error) {
    logError("POST /api/connectors/index/sync", error);
    return errorResponse("internal_error", {
      message: `Impossible de synchroniser ${def.label} pour le moment.`,
    });
  }
}
