import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { getCommunityAppWithVersions } from "@/lib/tools-platform/community-store";
import { executeDeclarativeHttpAction } from "@/lib/tools-platform/http-executor";
import { appManifestSchema } from "@/lib/tools-platform/manifest";

const testRequestSchema = z.object({
  args: z.record(z.string(), z.unknown()).default({}),
  dryRun: z.boolean().default(false),
  manifestOverride: appManifestSchema.optional(),
  testToken: z.string().max(4000).optional(),
  toolId: z.string().min(1).max(80),
});

/**
 * POST /api/apps/[id]/test — Banc de test intégré avant publication (Q24).
 * Valide le manifeste, exécute l'action HTTP ciblée sous SSRF/timeouts/tailles
 * (ou en dry-run) et renvoie latence + sortie sanitisée sans jamais fuiter de secret.
 */
export async function POST(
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
  const limited = await enforceApiRateLimit({
    action: "apps_write",
    request,
    userId: session.userId,
  });
  if (limited) {
    return limited;
  }
  const { id } = await params;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = testRequestSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const found = await getCommunityAppWithVersions({
      appId: id,
      userId: session.userId,
    });
    if (!found || found.app.ownerUserId !== session.userId) {
      return errorResponse("not_found", {
        message: "Application introuvable.",
      });
    }

    const rawManifest =
      parsed.data.manifestOverride ?? found.versions[0]?.manifest;
    const validatedManifest = appManifestSchema.safeParse(rawManifest);
    if (!validatedManifest.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(validatedManifest.error),
      });
    }

    const tool = validatedManifest.data.tools.find(
      (t) => t.id === parsed.data.toolId
    );
    if (!tool) {
      return errorResponse("not_found", {
        message: `Outil "${parsed.data.toolId}" absent du manifeste.`,
      });
    }

    if (parsed.data.dryRun) {
      return Response.json({
        dryRun: true,
        manifestValid: true,
        ok: true,
        tool: {
          effects: tool.effects,
          http: tool.http ?? null,
          id: tool.id,
          requiredPermissions: tool.requiredPermissions,
        },
      });
    }

    const outcome = await executeDeclarativeHttpAction({
      appKey: `community:${found.app.id}:test`,
      args: parsed.data.args,
      manifest: validatedManifest.data,
      secretToken: parsed.data.testToken ?? null,
      tool,
      userId: session.userId,
    });

    // Aperçu borné et sanitisé (CP-2) : aucun secret ni réponse hors gabarit.
    const safePreview = outcome.ok
      ? {
          ...outcome,
          data:
            typeof outcome.data === "string"
              ? outcome.data.slice(0, 8000)
              : outcome.data,
          requestPreview: {
            host: (() => {
              try {
                return new URL(outcome.url).host;
              } catch {
                return "";
              }
            })(),
            method: tool.http?.method ?? "GET",
            pathTemplate: tool.http?.pathTemplate ?? "",
          },
        }
      : {
          ...outcome,
          error: outcome.error.slice(0, 400),
          requestPreview: {
            method: tool.http?.method ?? "GET",
            pathTemplate: tool.http?.pathTemplate ?? "",
          },
        };

    return Response.json(safePreview, { status: outcome.ok ? 200 : 422 });
  } catch (error) {
    logError("POST /api/apps/[id]/test", error);
    return errorResponse("internal_error", {
      message: "Le banc de test n'a pas pu exécuter cette action.",
    });
  }
}
