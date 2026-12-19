import "server-only";

import { generateText } from "ai";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { getLanguageModel } from "@/lib/ai/providers";
import { recordTokenUsage } from "@/lib/db/queries/chats";
import type { MayReactionsMode } from "@/lib/may/contracts";
import { parseMayReactionModelOutput } from "@/lib/may/model-routing";
import { addMayAiReaction } from "@/lib/may/reactions";

/**
 * Modèle dédié aux réactions par emojis de May aux messages de l'utilisateur
 * (`MAY_FAST_MODEL_ID` -> `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`).
 *
 * Exécuté en parallèle du flux de réponse principal : un échec ou un délai
 * dépassé n'interrompt jamais la conversation et laisse simplement le fil sans
 * réaction ajoutée.
 */
export async function maybeReactWithFastModel(params: {
  chatId: string;
  messageId: string;
  reactionsMode: MayReactionsMode;
  recentEmojis?: string[];
  runId?: string | null;
  sessionToken?: string | null;
  userId: string;
  userText: string;
}): Promise<{ reacted: boolean; emoji?: string }> {
  const cleanText = params.userText.trim();
  if (
    params.reactionsMode === "off" ||
    !params.messageId ||
    cleanText.length === 0
  ) {
    return { reacted: false };
  }

  const modeGuidance =
    params.reactionsMode === "expressive"
      ? "Mode expressif : tu réagis volontiers dès qu'un message exprime une émotion, de l'humour, une bonne nouvelle, un remerciement, une idée ou du lien."
      : "Mode équilibré : tu réagis avec parcimonie uniquement aux moments marquants (joie, humour, gratitude, réussite, surprise, soutien sobre), jamais à un message purement neutre ou utilitaire.";

  const recentNote =
    params.recentEmojis && params.recentEmojis.length > 0
      ? `Évite de répéter immédiatement ces emojis récents : ${params.recentEmojis.slice(0, 4).join(" ")}.`
      : "";

  try {
    const fastModelId = await getInternalModelId("may_fast");
    const result = await generateText({
      abortSignal: AbortSignal.timeout(8000),
      model: getLanguageModel(fastModelId, {
        sessionToken: params.sessionToken,
        userId: params.userId,
      }),
      prompt: `Message de l'utilisateur :\n"""${cleanText.slice(0, 600)}"""`,
      system: `Tu choisis si May pose une réaction emoji sur un message utilisateur.
${modeGuidance}
${recentNote}
RÈGLES STRICTES :
- Réponds UNIQUEMENT avec un objet JSON valide sur une ligne : {"emoji":"🎉"} ou {"emoji":null}.
- L'emoji doit être un SEUL emoji Unicode naturel (aucun texte, aucun multiple).
- Ne pose jamais de réaction inappropriée sur un sujet grave, triste ou sensible (renvoie {"emoji":null} ou un soutien sobre si adapté).`,
    });

    await recordTokenUsage({
      chatId: params.chatId,
      chatMode: "may",
      inputTokens: result.usage?.inputTokens ?? 0,
      model: fastModelId,
      outputTokens: result.usage?.outputTokens ?? 0,
      totalTokens: result.usage?.totalTokens ?? 0,
      userId: params.userId,
    }).catch(() => {});

    const emoji = parseMayReactionModelOutput(result.text);
    if (!emoji) {
      return { reacted: false };
    }

    const res = await addMayAiReaction({
      chatId: params.chatId,
      emoji,
      messageId: params.messageId,
      reason: "fast_emoji_reaction",
      runId: params.runId,
      userId: params.userId,
    });

    return res.ok ? { emoji, reacted: true } : { reacted: false };
  } catch {
    return { reacted: false };
  }
}
