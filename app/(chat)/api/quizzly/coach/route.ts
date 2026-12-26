import {
  createTextStreamResponse,
  type ModelMessage,
  streamText,
  toTextStream,
} from "ai";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { fetchUserModels } from "@/lib/ai/models.server";
import { getLanguageModel } from "@/lib/ai/providers";
import { getModelCapabilitiesFor } from "@/lib/ai/registry";
import { resolveReasoningEffort } from "@/lib/ai/registry/capabilities";
import { resolveReasoningProviderOptions } from "@/lib/ai/registry/reasoning";
import { isModelAllowedForTier } from "@/lib/ai/registry/tiers";
import { MAI_SERVER_DIFFICULTIES_MESSAGE } from "@/lib/ai/server-error-message";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import {
  enforceChatRateLimit,
  reserveWeeklyTokenQuota,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import { buildMemoryContext, joinMemoryBlocks } from "@/lib/chat/memory";
import { getHttpDb } from "@/lib/db/queries";
import { getUserPreferences } from "@/lib/db/queries/users";
import { quizzlyUserSynthese } from "@/lib/db/schema";
import { ChatbotError } from "@/lib/errors";
import {
  assemblerTentatives,
  blocsCompteCoach,
  COACH_IMAGES_NON_SUPPORTEES,
  COACH_INTENTS,
  COACH_MESSAGE_MAX,
  coachAttachmentsSchema,
  messagesPourModele,
  messageVisibleCoach,
  preparerEchangeCoach,
  promptCoachAvecCompte,
  resoudreModeleCoach,
  texteSuivi,
  vuesErreurs,
} from "@/lib/quizzly/coach";
import { ENTETE_CONVERSATION_COACH } from "@/lib/quizzly/coach-paths";
import {
  enregistrerReponseCoach,
  messageEchecFil,
  ouvrirConversationCoach,
  poursuivreConversationCoach,
  rafraichirPiecesJointesCoach,
} from "@/lib/quizzly/coach-store";
import { origineConfiance } from "@/lib/quizzly/http";
import { libelleLigue } from "@/lib/quizzly/leagues";
import { obtenirIndex } from "@/lib/quizzly/load";
import { libelleAnnee, PROGRAM } from "@/lib/quizzly/program";
import { chargerCoach } from "@/lib/quizzly/queries";
import { FICHES_SYNTHESE } from "@/lib/quizzly/synthese-data";
import { enregistrerUsageCoach } from "@/lib/quizzly/usage";
import { generateUUID } from "@/lib/utils";

export const maxDuration = 60;

const corpsSchema = z
  .object({
    attachments: coachAttachmentsSchema.optional(),
    conversationId: z.string().uuid().optional(),
    intent: z.enum(COACH_INTENTS).optional(),
    questionId: z.string().max(8).optional(),
    quizId: z.string().max(160).optional(),
    sheetId: z.string().max(160).optional(),
    sheetTitle: z.string().max(160).optional(),
    text: z.string().max(COACH_MESSAGE_MAX).optional(),
  })
  .strict();

async function chargerContexteFiche(
  userId: string,
  sheetInfo?: { sheetId?: string; sheetTitle?: string }
) {
  if (!sheetInfo?.sheetId && !sheetInfo?.sheetTitle) {
    return;
  }
  const ficheProgramme = FICHES_SYNTHESE.find(
    (f) =>
      (sheetInfo.sheetId && f.id === sheetInfo.sheetId) ||
      (sheetInfo.sheetTitle && f.title === sheetInfo.sheetTitle)
  );
  if (ficheProgramme) {
    return {
      commonMistakes: ficheProgramme.commonMistakes,
      formulaOrRule: ficheProgramme.formulaOrRule,
      id: ficheProgramme.id,
      keyPoints: ficheProgramme.keyPoints,
      mnemonic: ficheProgramme.mnemonic,
      subjectLabel: ficheProgramme.subjectLabel,
      summary: ficheProgramme.summary,
      title: ficheProgramme.title,
    };
  }
  if (sheetInfo.sheetId) {
    const cleanId = sheetInfo.sheetId.replace(/^user-syn:/, "");
    const [synUser] = await getHttpDb()
      .select()
      .from(quizzlyUserSynthese)
      .where(
        and(
          eq(quizzlyUserSynthese.id, cleanId),
          eq(quizzlyUserSynthese.userId, userId)
        )
      )
      .limit(1)
      .catch(() => []);
    if (synUser) {
      return {
        commonMistakes: synUser.commonMistakes,
        formulaOrRule: synUser.formulaOrRule ?? undefined,
        id: synUser.id,
        keyPoints: synUser.keyPoints,
        mnemonic: synUser.mnemonic ?? undefined,
        subjectLabel: "Cours personnel",
        summary: synUser.summary,
        title: synUser.title,
      };
    }
  }
  return sheetInfo.sheetTitle
    ? { id: sheetInfo.sheetId ?? "", title: sheetInfo.sheetTitle }
    : undefined;
}

async function contexteDuCompte(
  userId: string,
  sheetInfo?: { sheetId?: string; sheetTitle?: string }
) {
  const [charge, index, sheetContext] = await Promise.all([
    chargerCoach(userId),
    obtenirIndex(),
    chargerContexteFiche(userId, sheetInfo),
  ]);
  const tentatives = assemblerTentatives(charge.tentatives, (quizId) => {
    const quiz = index.quizzes.get(quizId);
    if (!quiz) {
      return null;
    }
    return {
      chapterTitle: quiz.chapterTitle,
      quizTitle: quiz.title,
      subjectLabel: quiz.subjectLabel,
    };
  });
  const matieresLabels =
    PROGRAM[charge.schoolYear]
      ?.filter(
        (m) => charge.subjects.length === 0 || charge.subjects.includes(m.id)
      )
      ?.map((m) => m.label) ?? [];

  return {
    charge,
    contexte: {
      coachTone: charge.coachTone,
      dailyTarget: charge.dailyTarget,
      leagueLabel: libelleLigue(charge.league),
      niveau: charge.niveau,
      passedCount: charge.passedCount,
      sheetContext,
      streakCount: charge.streakCount,
      subjectsLabels: matieresLabels,
      tentatives,
      weeklyXp: charge.weeklyXp,
      xp: charge.xp,
      yearLabel: libelleAnnee(charge.schoolYear),
    },
  };
}

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  try {
    const tierResult = await resolveEffectiveUserTier(session.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    const [{ charge, contexte }, catalogue, prefs] = await Promise.all([
      contexteDuCompte(session.userId),
      fetchUserModels().catch(() => []),
      getUserPreferences(session.userId).catch(() => null),
    ]);
    const effectiveModelId = resoudreModeleCoach({
      autorise: (id) => isModelAllowedForTier(id, tierResult.tier),
      catalogueIds: catalogue.map((modele) => modele.id),
      fallback: DEFAULT_CHAT_MODEL,
      preferred: prefs?.defaultChatModel,
      stored: charge.modelId,
    });
    return Response.json(
      {
        effectiveModelId,
        misses: vuesErreurs(contexte.tentatives),
        modelId: charge.modelId,
        passedCount: contexte.passedCount,
        streakCount: contexte.streakCount,
        xp: contexte.xp,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("GET /api/quizzly/coach", error);
    return errorResponse("database_error");
  }
}

export async function POST(request: Request) {
  if (!origineConfiance(request)) {
    return errorResponse("access_denied", {
      message: "Origine de la requête non autorisée.",
    });
  }
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const tierResult = await resolveEffectiveUserTier(session.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }
  const quotaReservation = await reserveWeeklyTokenQuota({
    reserveTokens: 1024,
    resetAt: session.user.resetAt,
    tier: tierResult.tier,
    tokensUsedHint: session.user.tokensUsed,
    userId: session.userId,
  });
  if (quotaReservation.response) {
    return quotaReservation.response;
  }
  let quotaHandedOff = false;
  try {
    await enforceChatRateLimit(request, session.userId);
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
    const body = bodyResult.data;
    const parsed = corpsSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const [{ charge, contexte }, catalogue, prefs, memoryContext] =
      await Promise.all([
        contexteDuCompte(session.userId, {
          sheetId: parsed.data.sheetId,
          sheetTitle: parsed.data.sheetTitle,
        }),
        fetchUserModels({ tier: tierResult.tier }).catch(() => []),
        getUserPreferences(session.userId).catch(() => null),
        buildMemoryContext({
          effectiveAgentId: null,
          effectiveProjectId: null,
          isGhostMode: false,
          tier: tierResult.tier,
          userId: session.userId,
        }).catch(() => null),
      ]);
    const modelId = resoudreModeleCoach({
      autorise: (id) => isModelAllowedForTier(id, tierResult.tier),
      catalogueIds: catalogue.map((modele) => modele.id),
      fallback: DEFAULT_CHAT_MODEL,
      preferred: prefs?.defaultChatModel,
      stored: charge.modelId,
    });
    const capabilities = getModelCapabilitiesFor(
      modelId,
      catalogue.length > 0 ? catalogue : undefined
    );
    const supportsImages = Boolean(capabilities.image || capabilities.vision);
    const attachments = parsed.data.attachments ?? [];
    if (attachments.length > 0 && !supportsImages) {
      return errorResponse("invalid_request", {
        message: COACH_IMAGES_NON_SUPPORTEES,
      });
    }
    const tour = parsed.data.conversationId
      ? await (async () => {
          const suivi = texteSuivi(parsed.data.text, attachments.length);
          if (!suivi.ok) {
            return { message: suivi.message, ok: false as const };
          }
          return poursuivreConversationCoach({
            attachments,
            id: parsed.data.conversationId as string,
            text: suivi.text,
            userId: session.userId,
          });
        })()
      : await (async () => {
          const intent = parsed.data.intent ?? "chat";
          const visible = messageVisibleCoach({
            attachments,
            contexte,
            intent,
            questionId: parsed.data.questionId,
            quizId: parsed.data.quizId,
            text: parsed.data.text,
          });
          if (!visible.ok) {
            return { message: visible.message, ok: false as const };
          }
          return ouvrirConversationCoach({
            attachments,
            intent,
            questionId:
              intent === "explain" ? (parsed.data.questionId ?? null) : null,
            quizId: intent === "explain" ? (parsed.data.quizId ?? null) : null,
            text: visible.text,
            userId: session.userId,
          });
        })();
    if (!tour.ok) {
      return errorResponse("invalid_request", {
        message:
          "message" in tour
            ? tour.message
            : messageEchecFil(tour.code, "conversation"),
      });
    }
    let pret = preparerEchangeCoach({
      contexte,
      intent: tour.conversation.intent,
      questionId: tour.conversation.questionId ?? undefined,
      quizId: tour.conversation.quizId ?? undefined,
    });
    if (!pret.ok) {
      pret = preparerEchangeCoach({ contexte, intent: "chat" });
    }
    if (!pret.ok) {
      return errorResponse("invalid_request", {
        message: "May n'a pas pu préparer cette demande.",
      });
    }
    const memoryString = memoryContext ? joinMemoryBlocks(memoryContext) : null;
    const personal = blocsCompteCoach({
      instructions: prefs?.customInstructions ?? null,
      instructionsEnabled: Boolean(prefs?.enabled),
      memory: memoryString,
    });
    const system = promptCoachAvecCompte(pret.system, personal);
    const effort = resolveReasoningEffort({
      capabilities,
      preferred: prefs?.reasoningLevel,
    });
    const providerOptions = effort.effort
      ? resolveReasoningProviderOptions(effort.effort)
      : undefined;
    const sessionToken = await getMaiSessionToken();
    const usageEventKey = generateUUID();
    const model = getLanguageModel(modelId, {
      sessionToken,
      userId: session.userId,
    });
    const conversationId = tour.conversation.id;
    const fenetre = await rafraichirPiecesJointesCoach(
      messagesPourModele(tour.messages),
      session.userId
    );
    const messagesModele: ModelMessage[] = fenetre.map((message) => {
      if (
        message.role === "user" &&
        supportsImages &&
        message.attachments.length > 0
      ) {
        return {
          content: [
            { text: message.text, type: "text" as const },
            ...message.attachments.map((piece) => ({
              data: new URL(piece.url),
              filename: piece.name,
              mediaType: piece.contentType,
              type: "file" as const,
            })),
          ],
          role: "user" as const,
        };
      }
      return {
        content: message.text,
        role: message.role,
      };
    });
    const result = streamText({
      abortSignal: request.signal,
      instructions: `${system}\n\n${pret.faits}`,
      messages: messagesModele,
      model,
      onEnd: async ({ text, totalUsage }) => {
        try {
          await enregistrerUsageCoach({
            model: modelId,
            onReleaseReservation: quotaReservation.release,
            onReservationSettled: quotaReservation.markCommitted,
            reservedTokens: quotaReservation.reservedTokens,
            sessionToken,
            usage: totalUsage,
            usageEventKey,
            userEmail: session.user.email,
            userId: session.userId,
          });
        } catch (error) {
          console.error("[quizzly][coach] décompte", error);
        }
        try {
          await enregistrerReponseCoach({
            conversationId,
            text,
            userId: session.userId,
          });
        } catch (error) {
          console.error("[quizzly][coach] enregistrement", error);
        }
      },
      onError: ({ error }) => {
        void quotaReservation.release();
        console.error("[quizzly][coach] erreur streamText", error);
      },
      ...(providerOptions ? { providerOptions } : {}),
    });
    quotaHandedOff = true;
    return createTextStreamResponse({
      headers: {
        "Cache-Control": "private, no-store",
        [ENTETE_CONVERSATION_COACH]: conversationId,
      },
      stream: toTextStream({ stream: result.stream }),
    });
  } catch (error) {
    if (!quotaHandedOff) {
      await quotaReservation.release();
    }
    if (
      error instanceof ChatbotError &&
      error.surface !== "database" &&
      error.type !== "offline"
    ) {
      return error.toResponse();
    }
    console.error("POST /api/quizzly/coach", error);
    return errorResponse("upstream_error", {
      message: MAI_SERVER_DIFFICULTIES_MESSAGE,
    });
  } finally {
    if (!quotaHandedOff) {
      await quotaReservation.release();
    }
  }
}
