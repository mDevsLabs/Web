import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { paramsHashOf } from "@/lib/agent/params-hash";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { dbReady } from "@/lib/db/queries/connection";
import { document } from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import {
  createSharedMemoryFromMay,
  deleteSharedMemoryForUser,
} from "@/lib/may/memory";
import { decideMayApproval } from "@/lib/may/permissions";

const decideSchema = z.object({
  decision: z.enum(["approved", "denied"]),
  denyReason: z.string().max(400).optional(),
});

/**
 * POST /api/may/approvals/:id/decide
 * Enregistre la décision explicite de l'utilisateur (`approved` ou `denied`)
 * sur une demande d'approbation May, vérifie l'empreinte des paramètres
 * (`paramsHash`) et exécute de façon sûre les actions locales approuvées.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const access = await requireMayAccess({ allowFrozenRead: false, request });
  if (!access.allowed) {
    return access.response;
  }

  const { tier, userId } = access.context;
  const { id } = await context.params;

  try {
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
    const raw = bodyResult.data;
    const parsed = decideSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Décision d'approbation invalide.",
      });
    }

    const result = await decideMayApproval({
      approvalId: id,
      decision: parsed.data.decision,
      denyReason: parsed.data.denyReason,
      userId,
    });

    if (!result.ok) {
      const status =
        result.code === "not_found"
          ? 404
          : result.code === "expired"
            ? 410
            : 409;
      return errorResponse(
        result.code === "not_found" ? "not_found" : "invalid_request",
        { message: result.message, status }
      );
    }

    // Exécution sécurisée si approuvé et que l'empreinte des paramètres correspond
    let executed = false;
    if (parsed.data.decision === "approved") {
      const req = result.request;
      const computedHash = paramsHashOf(req.params);
      if (computedHash !== req.paramsHash) {
        return errorResponse("access_denied", {
          message:
            "Les paramètres de cette action ont changé : exécution refusée par sécurité.",
          status: 409,
        });
      }

      const payload = (req.params ?? {}) as Record<string, unknown>;
      if (
        req.toolId === "may.manage_memory.delete" &&
        typeof payload.memoryId === "string"
      ) {
        await deleteSharedMemoryForUser({
          id: payload.memoryId,
          userId,
        });
        executed = true;
      } else if (
        req.toolId === "may.manage_memory.add" &&
        typeof payload.content === "string"
      ) {
        await createSharedMemoryFromMay({
          content: payload.content,
          kind:
            payload.kind === "preference" || payload.kind === "interest"
              ? payload.kind
              : "fact",
          origin: "may",
          tier,
          userId,
        });
        executed = true;
      } else if (
        req.toolId === "may.manage_documents.delete" &&
        typeof payload.documentId === "string"
      ) {
        const db = await dbReady();
        await db
          .delete(document)
          .where(
            and(
              eq(document.id, payload.documentId),
              eq(document.userId, userId)
            )
          );
        executed = true;
      }
    }

    return Response.json({
      decision: parsed.data.decision,
      executed,
      ok: true,
    });
  } catch (error) {
    logError("POST /api/may/approvals/[id]/decide", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer votre décision.",
    });
  }
}
