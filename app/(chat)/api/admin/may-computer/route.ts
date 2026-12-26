import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { isResolvedAdminUser } from "@/lib/auth/admin-policy.server";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { dbReady } from "@/lib/db/queries/connection";
import {
  mayComputerIncident,
  mayComputerQueueEntry,
  mayComputerSession,
  mayComputerWorkspace,
} from "@/lib/db/schema";
import {
  checkComputerVmHealth,
  resolveComputerIncident,
} from "@/lib/may/computer/health";
import { runAggressiveCacheCleanup } from "@/lib/may/computer/storage";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * Administration de l'ordinateur cloud de May (CLI + API).
 *
 * Confidentialité stricte :
 * - Expose uniquement l'état VM, l'occupation disque 20 Go, la file d'attente,
 *   les incidents et les compteurs d'abus.
 * - Aucun contenu d'espace utilisateur, aucun fichier, aucune commande brute.
 */

const adminActionSchema = z.object({
  action: z.enum(["resolve_incident", "cleanup_caches"]),
  incidentId: z.string().uuid().optional(),
});

async function requireAdminSession() {
  const session = await requireUser();
  if (!session) {
    return { response: unauthorizedResponse(), session: null };
  }
  if (
    !(await isResolvedAdminUser({
      email: session.user.email,
      userId: session.userId,
    }))
  ) {
    return {
      response: errorResponse("access_denied", {
        message: "Droits administrateur requis.",
        status: 403,
      }),
      session: null,
    };
  }
  return { response: null, session };
}

export async function GET() {
  const { response } = await requireAdminSession();
  if (response) {
    return response;
  }

  try {
    const db = await dbReady();
    const [health, activeSessions, waitingQueue, incidents, workspaces] =
      await Promise.all([
        checkComputerVmHealth({ probeTelemetry: true }),
        db
          .select({
            id: mayComputerSession.id,
            status: mayComputerSession.status,
          })
          .from(mayComputerSession)
          .where(
            inArray(mayComputerSession.status, ["queued", "starting", "active"])
          ),
        db
          .select({
            computedPosition: mayComputerQueueEntry.computedPosition,
            estimatedWaitSeconds: mayComputerQueueEntry.estimatedWaitSeconds,
          })
          .from(mayComputerQueueEntry)
          .where(eq(mayComputerQueueEntry.status, "waiting")),
        db
          .select()
          .from(mayComputerIncident)
          .orderBy(desc(mayComputerIncident.detectedAt))
          .limit(30),
        db
          .select({
            abusePenaltyLevel: mayComputerWorkspace.abusePenaltyLevel,
            status: mayComputerWorkspace.status,
            usedBytes: mayComputerWorkspace.usedBytes,
          })
          .from(mayComputerWorkspace),
      ]);

    const totalWorkspaceBytes = workspaces.reduce(
      (sum, w) => sum + (w.status === "active" ? w.usedBytes : 0),
      0
    );
    const throttledAccounts = workspaces.filter(
      (w) => w.abusePenaltyLevel > 0
    ).length;

    return Response.json(
      {
        activeSessionsCount: activeSessions.length,
        health: {
          available: health.available,
          configured: health.configured,
          machineStatus: health.machineStatus,
          telemetry: health.telemetry,
        },
        incidents: incidents.map((inc) => ({
          detectedAt: inc.detectedAt.toISOString(),
          id: inc.id,
          kind: inc.kind,
          publicMessage: inc.publicMessage,
          resolvedAt: inc.resolvedAt?.toISOString() ?? null,
          resolvedBy: inc.resolvedBy,
          severity: inc.severity,
          status: inc.status,
        })),
        queueLength: waitingQueue.length,
        throttledAccounts,
        totalWorkspaceBytes,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/admin/may-computer", error);
    return errorResponse("internal_error", {
      message: "Impossible de lire l'état d'administration ordinateur May.",
    });
  }
}

export async function POST(request: Request) {
  const csrf = refuserMutationCrossOrigin(request);
  if (csrf) return csrf;

  const { response, session } = await requireAdminSession();
  if (response || !session) {
    return response;
  }

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = adminActionSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Action d'administration invalide.",
      });
    }

    if (parsed.data.action === "resolve_incident") {
      const resolvedCount = await resolveComputerIncident({
        incidentId: parsed.data.incidentId,
        resolvedBy: session.user.email,
      });
      return Response.json({ ok: true, resolvedCount });
    }

    await runAggressiveCacheCleanup();
    return Response.json({ ok: true });
  } catch (error) {
    logError("POST /api/admin/may-computer", error);
    return errorResponse("internal_error", {
      message: "L'action d'administration a échoué.",
    });
  }
}
