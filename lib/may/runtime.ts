import "server-only";

import { stepCountIs, streamText } from "ai";
import { and, eq } from "drizzle-orm";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { getLanguageModel } from "@/lib/ai/providers";
import type { CanonicalTier } from "@/lib/auth/plan";
import { reserveWeeklyTokenQuota } from "@/lib/chat/auth";
import { estimateQuotaReservationTokens } from "@/lib/chat/quota-estimate";
import { recordTokenUsage } from "@/lib/db/queries/chats";
import { dbReady } from "@/lib/db/queries/connection";
import { agentRun, chat, message } from "@/lib/db/schema";
import {
  MAY_ACTIVITY_DEFAULTS,
  type MayActivityState,
  mapMayToolToActivity,
} from "@/lib/may/activity";
import type { MayComputerAttachmentOut } from "@/lib/may/computer/tools";
import type { MayFollowupsPart } from "@/lib/may/contracts";
import { inferMayInterestsFromMessage } from "@/lib/may/interests";
import { selectMayTurnModel } from "@/lib/may/model-routing";
import { checkMayQuotaAlertThreshold } from "@/lib/may/quota";
import { maybeReactWithFastModel } from "@/lib/may/reaction-model";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import {
  type MayAttachmentInput,
  persistMayIncomingUserMessage,
  prepareMayTurnContext,
} from "@/lib/may/runtime-context";
import { buildMayConnectorTools, buildMayTools } from "@/lib/may/runtime-tools";
import {
  getOrCreateMaySettings,
  serializeMaySettings,
} from "@/lib/may/settings";
import { getOrCreateMayChat, indexMayMessageForSearch } from "@/lib/may/thread";
import { generateUUID } from "@/lib/utils";

/**
 * Runtime May — profil dédié sur le runtime Agent existant, 100 % cloud.
 *
 * Orchestre le tour conversationnel en streaming SSE ; la lecture web, les
 * outils métier et la préparation du contexte vivent dans `runtime-*.ts`.
 */

export type { MayAttachmentInput } from "@/lib/may/runtime-context";

/**
 * Exécute un tour conversationnel May en streaming SSE :
 * - Crée ou met à jour le message utilisateur (sauf en régénération)
 * - Assemble contexte complet (identité, mémoire, intérêts, compaction, réactions)
 * - Stream la réponse texte tout en exécutant les outils cloud May
 * - Comptabilise les jetons et déclenche la déduction silencieuse d'intérêts
 */
export async function streamMayTurn(params: {
  abortSignal?: AbortSignal;
  attachments?: MayAttachmentInput[];
  email?: string;
  regenerateMessageId?: string | null;
  regenerateVariant?: "default" | "shorter" | "longer";
  replyTo?: { messageId: string } | null;
  sessionToken?: string | null;
  text?: string;
  tier: CanonicalTier;
  userId: string;
  voiceMode?: boolean;
}): Promise<Response> {
  // BUG-03 : réservation atomique fail-closed avant tout tour May.
  const quotaReservation = await reserveWeeklyTokenQuota({
    message:
      "Votre quota hebdomadaire est épuisé. May reprendra automatiquement au renouvellement.",
    reserveTokens: estimateQuotaReservationTokens({
      modelMaxOutput: 8192,
      prompt: params.text ?? null,
    }),
    tier: params.tier,
    userId: params.userId,
  });
  if (quotaReservation.response) {
    if (quotaReservation.response.status === 429) {
      await checkMayQuotaAlertThreshold({
        tier: params.tier,
        userId: params.userId,
      });
    }
    return quotaReservation.response;
  }

  let quotaHandedOffToStream = false;
  try {
    const db = await dbReady();
    const [chatRow, settingsRow] = await Promise.all([
      getOrCreateMayChat(params.userId),
      getOrCreateMaySettings(params.userId),
    ]);
    const settings = serializeMaySettings(settingsRow);

    let initialUserMessageId = "";
    const initialUserText = (params.text ?? "").trim();
    const attachments = Array.isArray(params.attachments)
      ? params.attachments
      : [];

    if (!params.regenerateMessageId) {
      if (!initialUserText && attachments.length === 0) {
        return Response.json(
          { message: "Écrivez un message ou joignez un fichier." },
          { status: 400 }
        );
      }

      initialUserMessageId = await persistMayIncomingUserMessage({
        attachments,
        chatId: chatRow.id,
        db,
        replyTo: params.replyTo,
        userId: params.userId,
        userText: initialUserText,
      });
    }

    const [mayMainModelId, mayFastModelId] = await Promise.all([
      getInternalModelId("may_main"),
      getInternalModelId("may_fast"),
    ]);
    const turnModelSelection = selectMayTurnModel({
      attachmentCount: params.attachments?.length ?? 0,
      text: initialUserText,
    });
    const resolveConfiguredTurnModel = (isSmall: boolean) =>
      isSmall ? mayFastModelId : mayMainModelId;
    const initialTurnModelId = resolveConfiguredTurnModel(
      turnModelSelection.isSmallMessage
    );

    // Crée le run Agent tracé avec originChannel = "may"
    const [runRow] = await db
      .insert(agentRun)
      .values({
        autonomy: "standard",
        budget: {
          maxDurationMs: 120_000,
          maxRetries: 1,
          maxSteps: 10,
          maxToolCalls: 16,
        },
        chatId: chatRow.id,
        mayTaskKind: "conversation",
        mayTaskLabel: "Conversation May",
        model: initialTurnModelId,
        originChannel: "may",
        startedAt: new Date(),
        status: "running",
        userId: params.userId,
      })
      .returning({ id: agentRun.id });

    const {
      coreMessages,
      recentUserReactions,
      systemPrompt,
      userMessageId,
      userText,
    } = await prepareMayTurnContext({
      chatId: chatRow.id,
      db,
      initialUserMessageId,
      initialUserText,
      regenerateMessageId: params.regenerateMessageId,
      regenerateVariant: params.regenerateVariant,
      sessionToken: params.sessionToken,
      settings,
      userId: params.userId,
      voiceMode: params.voiceMode,
    });

    const sentComputerAttachments: MayComputerAttachmentOut[] = [];
    let suggestedFollowups: MayFollowupsPart | null = null;
    let sseController: ReadableStreamDefaultController<Uint8Array> | null =
      null;
    const encoder = new TextEncoder();
    const baseTools = buildMayTools({
      abortSignal: params.abortSignal,
      chatId: chatRow.id,
      email: params.email ?? "",
      onComputerAttachmentSent: (att) => {
        sentComputerAttachments.push(att);
      },
      onFollowupsSuggested: (part) => {
        suggestedFollowups = part;
        try {
          sseController?.enqueue(
            encoder.encode(`data: ${JSON.stringify({ followups: part })}\n\n`)
          );
        } catch {
          // Le flux peut déjà être fermé.
        }
      },
      runId: runRow.id,
      sessionToken: params.sessionToken,
      settings,
      tier: params.tier,
      userId: params.userId,
      userMessageId,
    });
    const connectorTools = await buildMayConnectorTools({
      chatId: chatRow.id,
      runId: runRow.id,
      settings,
      userId: params.userId,
    }).catch(() => ({}));
    const tools = { ...baseTools, ...connectorTools };

    const assistantMessageId = params.regenerateMessageId || generateUUID();

    const effectiveTurnSelection = params.regenerateMessageId
      ? selectMayTurnModel({
          attachmentCount: params.attachments?.length ?? 0,
          text: userText,
        })
      : turnModelSelection;

    const reactionPromise =
      !params.regenerateMessageId &&
      userMessageId &&
      userText.trim().length > 0 &&
      settings.mayReactionsMode !== "off"
        ? maybeReactWithFastModel({
            chatId: chatRow.id,
            messageId: userMessageId,
            reactionsMode: settings.mayReactionsMode,
            recentEmojis: recentUserReactions.map((r) => r.emoji),
            runId: runRow.id,
            sessionToken: params.sessionToken,
            userId: params.userId,
            userText,
          }).catch(() => ({ reacted: false }))
        : Promise.resolve({ reacted: false });

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        sseController = controller;
        let accumulated = "";
        let interrupted = false;
        let activeModelId = resolveConfiguredTurnModel(
          effectiveTurnSelection.isSmallMessage
        );

        const streamWithModel = async (modelId: string) => {
          const result = streamText({
            abortSignal: params.abortSignal,
            messages:
              coreMessages.length > 0
                ? coreMessages
                : [{ content: userText || "Bonjour May", role: "user" }],
            model: getLanguageModel(modelId, {
              sessionToken: params.sessionToken,
              userId: params.userId,
            }),
            stopWhen: stepCountIs(10),
            system: systemPrompt,
            tools,
          });

          let lastActivityKey = "";
          const emitActivity = (activity: MayActivityState) => {
            const key = `${activity.kind}:${activity.label}`;
            if (key === lastActivityKey) {
              return;
            }
            lastActivityKey = key;
            try {
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ activity })}\n\n`)
              );
            } catch {
              // Le flux peut déjà être fermé.
            }
          };

          emitActivity(MAY_ACTIVITY_DEFAULTS.thinking);

          for await (const part of result.fullStream) {
            if (params.abortSignal?.aborted) {
              interrupted = true;
              break;
            }
            if (part.type === "reasoning-delta") {
              if (!accumulated) {
                emitActivity(MAY_ACTIVITY_DEFAULTS.thinking);
              }
              continue;
            }
            if (part.type === "tool-call") {
              emitActivity(mapMayToolToActivity(part.toolName));
              continue;
            }
            if (part.type === "tool-result") {
              emitActivity(MAY_ACTIVITY_DEFAULTS.analyzing);
              continue;
            }
            if (part.type === "text-delta") {
              if (!part.text) {
                continue;
              }
              emitActivity(MAY_ACTIVITY_DEFAULTS.writing);
              accumulated += part.text;
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({ delta: part.text })}\n\n`
                )
              );
            }
          }

          const usage = await Promise.resolve(result.usage).catch(() => null);
          const totalTokens = usage?.totalTokens ?? 0;
          if (
            totalTokens > 0 ||
            (usage?.inputTokens ?? 0) > 0 ||
            (usage?.outputTokens ?? 0) > 0
          ) {
            const debit = await recordTokenUsage({
              chatId: chatRow.id,
              chatMode: "may",
              inputTokens: usage?.inputTokens ?? 0,
              model: modelId,
              outputTokens: usage?.outputTokens ?? 0,
              reservedTokens: quotaReservation.reservedTokens,
              totalTokens,
              userId: params.userId,
              weekStart: quotaReservation.weekStart,
            });
            if (debit && debit.ok === false) {
              quotaReservation.markUnreconciled?.();
            } else {
              quotaReservation.markCommitted();
            }
          }
        };

        try {
          try {
            await streamWithModel(activeModelId);
          } catch (err) {
            if (
              !params.abortSignal?.aborted &&
              accumulated === "" &&
              activeModelId !== mayMainModelId
            ) {
              activeModelId = mayMainModelId;
              await streamWithModel(activeModelId);
            } else {
              throw err;
            }
          }
        } catch (err) {
          if (params.abortSignal?.aborted) {
            interrupted = true;
          } else {
            const hasExistingText = accumulated.length > 0;
            const fallbackText =
              "Je rencontre un souci passager pour répondre. Vous pouvez réessayer dans un instant.";
            if (!hasExistingText) {
              accumulated = fallbackText;
            }
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  delta: hasExistingText ? "" : fallbackText,
                  error: err instanceof Error ? "generation_error" : "unknown",
                })}\n\n`
              )
            );
          }
        }

        await reactionPromise;

        const finalText = accumulated.trim();
        if (
          finalText ||
          sentComputerAttachments.length > 0 ||
          suggestedFollowups
        ) {
          const parts: unknown[] = [
            ...(finalText
              ? [
                  {
                    ...(interrupted ? { interrupted: true } : {}),
                    text: finalText,
                    type: "text",
                  },
                ]
              : []),
            ...sentComputerAttachments.map((att) => ({
              filename: att.name,
              mediaType: att.mediaType,
              type: "file",
              url: att.url,
            })),
            ...(suggestedFollowups ? [suggestedFollowups] : []),
          ];
          const now = new Date();
          if (params.regenerateMessageId) {
            await db
              .update(message)
              .set({
                ...(sentComputerAttachments.length > 0
                  ? { attachments: sentComputerAttachments }
                  : {}),
                parts,
              })
              .where(
                and(
                  eq(message.id, params.regenerateMessageId),
                  eq(message.chatId, chatRow.id)
                )
              );
          } else {
            await db.insert(message).values({
              attachments: sentComputerAttachments,
              chatId: chatRow.id,
              createdAt: now,
              id: assistantMessageId,
              parts,
              role: "assistant",
            });
            await db
              .update(chat)
              .set({ lastMessageAt: now })
              .where(eq(chat.id, chatRow.id));
          }

          await indexMayMessageForSearch({
            chatId: chatRow.id,
            createdAt: now,
            messageId: assistantMessageId,
            parts,
            userId: params.userId,
          });

          await publishMayRealtimeEvent(params.userId, {
            payload: { messageId: assistantMessageId },
            type: params.regenerateMessageId
              ? "message_updated"
              : "message_created",
          });
        }

        await db
          .update(agentRun)
          .set({
            completedAt: new Date(),
            goalReached: !interrupted,
            status: interrupted ? "cancelled" : "completed",
          })
          .where(eq(agentRun.id, runRow.id))
          .catch(() => {});

        await publishMayRealtimeEvent(params.userId, {
          payload: {
            status: interrupted ? "cancelled" : "completed",
            summary: null,
          },
          type: "computer_step",
        }).catch(() => {});

        // Déduction silencieuse d'intérêts non sensibles & contrôle de seuil quota
        if (!params.regenerateMessageId && userMessageId && userText) {
          void inferMayInterestsFromMessage({
            chatId: chatRow.id,
            messageId: userMessageId,
            sessionToken: params.sessionToken,
            text: userText,
            tier: params.tier,
            userId: params.userId,
          });
        }
        void checkMayQuotaAlertThreshold({
          tier: params.tier,
          userId: params.userId,
        }).catch(() => {});

        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              done: true,
              interrupted,
              messageId: assistantMessageId,
            })}\n\n`
          )
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        await quotaReservation.release().catch((err) => {
          console.error("[may/runtime] Libération quota impossible:", err);
        });
        controller.close();
      },
    });

    quotaHandedOffToStream = true;
    return new Response(stream, {
      headers: {
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "Content-Type": "text/event-stream; charset=utf-8",
        "X-Accel-Buffering": "no",
      },
    });
  } finally {
    if (!quotaHandedOffToStream) {
      await quotaReservation.release().catch((err) => {
        console.error("[may/runtime] Libération quota impossible:", err);
      });
    }
  }
}
