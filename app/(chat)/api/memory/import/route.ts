import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { memoryLimitForTier } from "@/lib/auth/plan";
import { getMaiUser } from "@/lib/auth/session";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { MEMORY_CONTENT_MAX_LENGTH } from "@/lib/constants";
import { getAgentById, importMemoriesWithinLimit } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { getProjectAccess } from "@/lib/projects/access";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const memoryImportItemSchema = z.object({
  agentId: z.string().uuid().nullable().optional(),
  content: z.string().min(1).max(MEMORY_CONTENT_MAX_LENGTH),
  isEnabled: z.boolean().optional().default(true),
  isImportant: z.boolean().optional().default(false),
  projectId: z.string().uuid().nullable().optional(),
  tags: z.array(z.string().max(30)).optional().default([]),
});

// Le quota de forfait borne le nombre d'écritures, mais il ne borne pas la
// TAILLE de la requête : le tableau n'avait pas de plafond, et chacun de ses
// éléments déclenche un INSERT. On aligne la borne sur le plus grand quota de
// forfait (Max, 150 entrées) : au-delà, l'appel est de toute façon refusé
// plus bas par le quota, et le client reçoit un message de forfait explicite
// plutôt qu'une erreur de validation.
const MEMORY_IMPORT_MAX_ENTRIES = 150;

const importSchema = z.object({
  memories: z
    .array(memoryImportItemSchema)
    .min(1)
    .max(MEMORY_IMPORT_MAX_ENTRIES),
  scope: z
    .enum(["all", "global", "agent", "project"])
    .optional()
    .default("all"),
});

export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const user = await getMaiUser();
  if (!user) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const userId = user.id || user.email;

  const limited = await enforceApiRateLimit({
    action: "memory_import",
    request,
    userId,
  });
  if (limited) {
    return limited;
  }

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.IMPORT_OR_WEBHOOK
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;
    const parsed = importSchema.parse(body);
    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    const effectiveTier = tierResult.tier;
    const limit = memoryLimitForTier(effectiveTier);

    // Une mémoire ne peut être rattachée qu'à UN scope, et ce scope doit être
    // réellement accessible : un UUID privé d'un autre compte est refusé avant
    // toute écriture. Les contrôles sont faits une fois par identifiant.
    for (const item of parsed.memories) {
      if (item.agentId && item.projectId) {
        return errorResponse("invalid_request", {
          message:
            "Une mémoire ne peut pas être rattachée simultanément à un agent et à un projet.",
          status: 400,
        });
      }
    }
    const agentIds = Array.from(
      new Set(
        parsed.memories
          .map((item) => item.agentId)
          .filter((id): id is string => Boolean(id))
      )
    );
    const projectIds = Array.from(
      new Set(
        parsed.memories
          .map((item) => item.projectId)
          .filter((id): id is string => Boolean(id))
      )
    );
    for (const agentId of agentIds) {
      const owned = await getAgentById({ id: agentId, userId });
      if (!owned) {
        return errorResponse("not_found", {
          message: "Agent introuvable ou non autorisé.",
        });
      }
    }
    for (const projectId of projectIds) {
      const access = await getProjectAccess({
        projectId,
        userEmail: user.email,
        userId,
      });
      if (!access) {
        return errorResponse("not_found", {
          message: "Projet introuvable ou non autorisé.",
        });
      }
    }

    // Import atomique sous verrou consultatif par utilisateur : empêche tout
    // dépassement de quota par concurrence entre requêtes simultanées.
    const outcome = await importMemoriesWithinLimit({
      items: parsed.memories,
      limit,
      userId,
    });

    if (outcome.status === "limit_reached") {
      if (outcome.remainingSlots === 0) {
        return errorResponse("quota_exceeded", {
          details: { limit, remaining: 0 },
          message: `Limite de forfait atteinte (${limit} mémoires max pour le forfait ${effectiveTier}). Passez à un forfait supérieur pour en ajouter davantage.`,
          status: 400,
        });
      }
      return errorResponse("quota_exceeded", {
        details: { limit, remaining: outcome.remainingSlots },
        message: `Impossible d'importer ${outcome.requestedCount} mémoires : votre forfait (${effectiveTier}) n'a que ${outcome.remainingSlots} place(s) disponible(s) (limite : ${limit}).`,
        status: 400,
      });
    }

    return Response.json({
      count: outcome.inserted.length,
      limit,
      skipped: outcome.skippedCount,
      success: true,
      totalRemaining: outcome.totalRemaining,
    });
  } catch (e) {
    console.error("Erreur POST /api/memory/import", e);
    if (e instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: "Format JSON invalide pour l'import de mémoire.",
      });
    }
    return new ChatbotError("bad_request:database").toResponse();
  }
}
