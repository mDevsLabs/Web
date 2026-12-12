"use server";

import type { UIMessage } from "ai";
import { cookies } from "next/headers";
import { auth } from "@/app/(auth)/auth";
import type { VisibilityType } from "@/components/chat/visibility-selector";
import { chatOwnerMatches } from "@/lib/agent/channel";
import { readReasoningTokens, resolveBillableTotal } from "@/lib/agent/usage";
import { titleModel } from "@/lib/ai/models";
import { titlePrompt } from "@/lib/ai/prompts";
import {
  getLanguageModel,
  getTitleModel,
  resolveTierCompatibleModelId,
} from "@/lib/ai/providers";
import {
  buildFallbackTitleFromUserText,
  generateConversationTitleWithModel,
} from "@/lib/ai/title-generator";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { assertChatUnlocked, isChatUnlockedForUser } from "@/lib/chat/security";
import { getUserApiKey } from "@/lib/db/api-keys";
import {
  deleteMessagesByChatIdAfterTimestamp,
  getChatById,
  getMessageById,
  getWeeklyAiTokenUsage,
  recordTokenUsage,
  updateChatVisibilityById,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";
import { getTextFromMessage } from "@/lib/utils";

export async function saveChatModelAsCookie(model: string) {
  const cookieStore = await cookies();
  cookieStore.set("chat-model", model);
}

export async function generateTitleFromUserMessage({
  message,
  modelId,
}: {
  message: UIMessage;
  modelId?: string;
}) {
  const text = getTextFromMessage(message);
  return generateTitleFromConversation({
    assistantText: "",
    modelId,
    userText: text,
  });
}

export async function generateTitleFromConversation({
  assistantText,
  modelId: _modelId,
  sessionToken,
  userId,
  userText,
}: {
  assistantText: string;
  modelId?: string;
  sessionToken?: string | null;
  userId?: string | null;
  userText: string;
}) {
  try {
    const { getMaiSessionToken, getMaiUser } = await import(
      "@/lib/auth/session"
    );
    const resolvedToken = sessionToken ?? (await getMaiSessionToken());
    const user = await getMaiUser(resolvedToken ?? undefined);

    const fallbackTitle = buildFallbackTitleFromUserText(userText);

    // Si pas de session valide ou si le quota est atteint (hint ou DB), repli immédiat sans requête IA.
    if (
      !resolvedToken ||
      !user ||
      (user.limit > 0 && user.tokensUsed >= user.limit)
    ) {
      return fallbackTitle;
    }

    const resolvedUserId = userId ?? (user.id || user.email);
    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return fallbackTitle;
    }

    const dbWeeklyUsage = await getWeeklyAiTokenUsage({
      userId: resolvedUserId,
    }).catch(() => null);
    if (dbWeeklyUsage === null) {
      return fallbackTitle;
    }
    const effectiveLimit = getTierChatWeeklyLimit(tierResult.tier);
    if (effectiveLimit > 0 && dbWeeklyUsage >= effectiveLimit) {
      return fallbackTitle;
    }

    const userApiKey = await getUserApiKey(resolvedUserId).catch(() => null);
    const primaryTitleModelId = resolveTierCompatibleModelId(
      titleModel.id,
      tierResult.tier
    );

    return await generateConversationTitleWithModel({
      assistantText,
      instructions: titlePrompt,
      modelId: primaryTitleModelId,
      onUsage: async ({ modelId: usedModelId, usage }) => {
        const inputTokens =
          typeof usage.inputTokens === "number"
            ? usage.inputTokens
            : typeof usage.promptTokens === "number"
              ? usage.promptTokens
              : 0;
        const outputTokens =
          typeof usage.outputTokens === "number"
            ? usage.outputTokens
            : typeof usage.completionTokens === "number"
              ? usage.completionTokens
              : 0;
        const reasoningTokens = readReasoningTokens(usage);
        const totalTokens = resolveBillableTotal({
          inputTokens,
          outputTokens,
          reasoningTokens,
          totalTokens:
            typeof usage.totalTokens === "number" ? usage.totalTokens : 0,
        });
        if (totalTokens <= 0) {
          return;
        }
        await recordTokenUsage({
          inputTokens,
          model: resolveTierCompatibleModelId(usedModelId, tierResult.tier),
          outputTokens,
          reasoningTokens,
          totalTokens,
          userEmail: user.email,
          userId: resolvedUserId,
        }).catch((error: unknown) => {
          console.warn(
            "Échec d'enregistrement de l'usage (titre) :",
            error instanceof Error ? error.message : error
          );
        });
      },
      resolveModel: (targetModelId) => {
        if (targetModelId === primaryTitleModelId) {
          return getTitleModel({
            apiKey: userApiKey,
            sessionToken: resolvedToken,
            tier: tierResult.tier,
            userId: resolvedUserId,
          });
        }
        const safeModelId = resolveTierCompatibleModelId(
          targetModelId,
          tierResult.tier
        );
        return getLanguageModel(safeModelId, {
          apiKey: userApiKey,
          sessionToken: resolvedToken,
          userId: resolvedUserId,
        });
      },
      userText,
    });
  } catch (err) {
    console.error("Erreur génération titre:", err);
    return buildFallbackTitleFromUserText(userText);
  }
}

export async function deleteTrailingMessages({ id }: { id: string }) {
  const session = await auth();
  if (!session?.user?.id) {
    throw new ChatbotError("unauthorized:chat");
  }

  const [message] = await getMessageById({ id });
  if (!message) {
    throw new ChatbotError("not_found:chat", undefined, {
      messageOverride: "Le message demandé est introuvable.",
    });
  }

  const chat = await getChatById({ id: message.chatId });
  if (
    !chat ||
    !chatOwnerMatches({
      chatUserId: chat.userId,
      email: session.user.email,
      userId: session.user.id,
    })
  ) {
    throw new ChatbotError("unauthorized:chat");
  }

  // Supprimer les messages d'une conversation verrouillée est une mutation de
  // son contenu : elle exige le déverrouillage PIN, comme le changement de
  // visibilité. Sans cela, un navigateur laissé ouvert vidait l'historique
  // protégé sans connaître le code.
  await assertChatUnlocked({ chatId: message.chatId, userId: session.user.id });

  await deleteMessagesByChatIdAfterTimestamp({
    chatId: message.chatId,
    timestamp: message.createdAt,
  });
}

export async function updateChatVisibility({
  chatId,
  visibility,
}: {
  chatId: string;
  visibility: VisibilityType;
}) {
  const session = await auth();
  if (!session?.user?.id) {
    throw new ChatbotError("unauthorized:chat");
  }

  const chat = await getChatById({ id: chatId });
  if (
    !chat ||
    !chatOwnerMatches({
      chatUserId: chat.userId,
      email: session.user.email,
      userId: session.user.id,
    })
  ) {
    throw new ChatbotError("unauthorized:chat");
  }

  // Le passage en privé supprime le PIN (invariant ChatSecurity). Il exige
  // donc un déverrouillage préalable : sans cela, un navigateur laissé ouvert
  // retirerait la protection sans connaître le code.
  if (visibility === "private") {
    const unlocked = await isChatUnlockedForUser({
      chatId,
      userId: session.user.id,
    });
    if (!unlocked) {
      throw new ChatbotError("forbidden:chat", undefined, {
        messageOverride:
          "Déverrouillez la conversation avec son code PIN pour changer sa visibilité.",
      });
    }
  }

  await updateChatVisibilityById({ chatId, visibility });
}
