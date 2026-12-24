import { generateText } from "ai";
import { z } from "zod";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { fetchUserModels } from "@/lib/ai/models.server";
import {
  getLanguageModel,
  resolveTierCompatibleModelId,
} from "@/lib/ai/providers";
import { isModelAllowedForTier } from "@/lib/ai/registry/tiers";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import {
  reserveWeeklyTokenQuota,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import {
  getAgentMemories,
  getGlobalMemories,
  getProjectMemories,
  getUserMemoriesWithScope,
  recordTokenUsage,
} from "@/lib/db/queries";

export const maxDuration = 60;

export async function POST(request: Request) {
  const [sessionToken, session] = await Promise.all([
    getMaiSessionToken(),
    requireUser(),
  ]);

  if (!sessionToken || !session) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }

  const userId = session.userId;

  // Résumé généré sur l'ensemble des mémoires: un appel modèle complet.
  const limited = await enforceApiRateLimit({
    action: "memory_summary",
    request,
    userId,
  });
  if (limited) {
    return limited;
  }

  const tierResult = await resolveEffectiveUserTier(session.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }
  const effectiveTier = tierResult.tier;

  // C-19 : réservation atomique du quota hebdomadaire sur weekly_usage.
  const quotaReservation = await reserveWeeklyTokenQuota({
    reserveTokens: 1024,
    resetAt: session.user.resetAt,
    tier: effectiveTier,
    tokensUsedHint: session.user.tokensUsed,
    userId,
  });
  if (quotaReservation.response) {
    return quotaReservation.response;
  }

  let quotaSettled = false;
  try {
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
    const schema = z.object({
      agentId: z.string().uuid().nullish(),
      modelId: z
        .string()
        .max(100)
        .regex(/^[A-Za-z0-9/._:-]+$/)
        .nullish(),
      projectId: z.string().uuid().nullish(),
      scope: z.enum(["all", "global"]).nullish(),
    });
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", { message: "Payload invalide." });
    }
    const { agentId, projectId, scope, modelId } = parsed.data;

    // S-02 : validation du modèle contre le catalogue du forfait AVANT tout
    // appel fournisseur (jamais d'exécution d'un modelId arbitraire ou payant).
    const catalogue = await fetchUserModels({ tier: effectiveTier });
    const requestedModel = modelId?.trim();
    const matchedCatalogModel = requestedModel
      ? catalogue.find(
          (candidate) =>
            candidate.id === requestedModel ||
            candidate.id.toLowerCase() === requestedModel.toLowerCase()
        )
      : undefined;

    if (requestedModel && !matchedCatalogModel) {
      return errorResponse("model_access_denied", {
        details: { modelId: requestedModel, tier: effectiveTier },
        message:
          "Ce modèle est indisponible dans votre catalogue ou n'est pas autorisé par votre forfait.",
      });
    }

    const effectiveModel =
      matchedCatalogModel?.id ??
      resolveTierCompatibleModelId(DEFAULT_CHAT_MODEL, effectiveTier);
    const effectiveCatalogEntry =
      matchedCatalogModel ??
      catalogue.find(
        (candidate) =>
          candidate.id === effectiveModel ||
          candidate.id.toLowerCase() === effectiveModel.toLowerCase()
      );

    if (
      !isModelAllowedForTier(effectiveModel, effectiveTier, {
        fournisseur: effectiveCatalogEntry?.fournisseur,
        isFree: effectiveCatalogEntry?.isFree,
      })
    ) {
      return errorResponse("model_access_denied", {
        details: { modelId: effectiveModel, tier: effectiveTier },
        message:
          "Ce modèle est réservé aux forfaits mAI Plus, Pro et Max. Choisissez un modèle accessible à votre forfait.",
      });
    }

    // Récupérer les mémoires selon le scope demandé
    let memories: Array<{ content: string; createdAt: Date | string }> = [];

    if (agentId) {
      memories = await getAgentMemories({ agentId, userId });
    } else if (projectId) {
      memories = await getProjectMemories({ projectId, userId });
    } else if (scope === "all") {
      memories = await getUserMemoriesWithScope({ userId });
    } else {
      memories = await getGlobalMemories({ userId });
    }

    if (!memories || memories.length === 0) {
      return Response.json({
        count: 0,
        summary: "Aucune information mémorisée pour le moment.",
      });
    }

    const memoryListText = memories
      .map((m, idx) => `${idx + 1}. ${m.content}`)
      .join("\n");

    const model = getLanguageModel(effectiveModel, {
      fournisseur: effectiveCatalogEntry?.fournisseur,
      sessionToken,
      userId,
    });

    const prompt = `Voici l'ensemble des informations enregistrées dans la mémoire de l'utilisateur (${memories.length} entrées):

${memoryListText}

Ta tâche est de produire une synthèse claire, structurée et élégante de la mémoire de cet utilisateur, organisée obligatoirement selon les 4 sections suivantes au format Markdown:

### 1. Profil & Identité
(Nom, profession, contexte général, langue préférée, etc.)

### 2. Préférences Techniques & Outils
(Langages favoris, frameworks, conventions de code, outils et styles d'architecture)

### 3. Projets, Objectifs & Intérêts
(Projets en cours, thématiques récurrentes, buts à court et moyen terme)

### 4. Directives, Contraintes & Habitudes
(Format de réponse souhaité, consignes strictes, habitudes de communication)

Rédige une synthèse fluide, concise et valorisante sans inventer d'information qui ne figure pas dans les données fournies.`;

    const result = await generateText({
      model,
      prompt,
      temperature: 0.3,
    });

    // S-02 : comptabilisation des tokens consommés dans le quota hebdomadaire.
    const inputTokens = result.usage?.inputTokens ?? 0;
    const outputTokens = result.usage?.outputTokens ?? 0;
    const totalTokens = result.usage?.totalTokens ?? inputTokens + outputTokens;
    if (totalTokens > 0) {
      await recordTokenUsage({
        chatMode: "chat",
        inputTokens,
        model: effectiveModel,
        outputTokens,
        reservedTokens: quotaReservation.reservedTokens,
        totalTokens,
        userEmail: session.user.email,
        userId,
      })
        .then(() => {
          quotaSettled = true;
          quotaReservation.markCommitted();
        })
        .catch((usageErr) => {
          logError("Erreur enregistrement usage résumé mémoire", usageErr);
        });
    }

    return Response.json({
      count: memories.length,
      model: effectiveModel,
      summary: result.text,
    });
  } catch (error: unknown) {
    logError("Erreur génération résumé de mémoire", error);
    return errorResponse("internal_error", {
      message: "Erreur lors de la génération du résumé de la mémoire.",
    });
  } finally {
    if (!quotaSettled) {
      await quotaReservation.release();
    }
  }
}
