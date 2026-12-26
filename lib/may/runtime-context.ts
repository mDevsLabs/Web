import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { getRegenerateVariantInstruction } from "@/lib/ai/regenerate-variant";
import type { dbReady } from "@/lib/db/queries/connection";
import { getUserPreferences } from "@/lib/db/queries/users";
import {
  chat,
  mayMessageFeedback,
  mayMessageReaction,
  message,
} from "@/lib/db/schema";
import { ensureMayCompactionUpToDate } from "@/lib/may/compaction";
import { checkComputerVmHealth } from "@/lib/may/computer/health";
import {
  extractSearchTextFromParts,
  MAY_COMPACTION_KEEP_RECENT,
  type MayFeedbackRating,
  type MayReplyPart,
  type MaySettingsDTO,
} from "@/lib/may/contracts";
import { buildMaySystemPrompt } from "@/lib/may/identity";
import { listMayInterests } from "@/lib/may/interests";
import { getSharedMemoryContextLines } from "@/lib/may/memory";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import { indexMayMessageForSearch } from "@/lib/may/thread";
import { generateUUID } from "@/lib/utils";
import { VOICE_MODE_SYSTEM_INSTRUCTION } from "@/lib/voice/text-chunker";

/**
 * Persistance du message utilisateur entrant et assemblage du contexte
 * conversationnel complet avant le streaming d'un tour May.
 */

export type MayAttachmentInput = {
  contentType?: string;
  name?: string;
  url: string;
};

type DbInstance = Awaited<ReturnType<typeof dbReady>>;

export async function persistMayIncomingUserMessage(params: {
  attachments: MayAttachmentInput[];
  chatId: string;
  db: DbInstance;
  replyTo?: { messageId: string } | null;
  userId: string;
  userText: string;
}): Promise<string> {
  const { attachments, chatId, db, replyTo, userId, userText } = params;
  const userMessageId = generateUUID();
  const userParts: unknown[] = [];

  if (replyTo?.messageId) {
    const [quotedRow] = await db
      .select({
        id: message.id,
        parts: message.parts,
        role: message.role,
      })
      .from(message)
      .where(and(eq(message.id, replyTo.messageId), eq(message.chatId, chatId)))
      .limit(1);
    if (quotedRow) {
      const quotedRaw = extractSearchTextFromParts(quotedRow.parts);
      const quotedExcerpt =
        quotedRaw.length > 220
          ? `${quotedRaw.slice(0, 219).trim()}…`
          : quotedRaw || "Message";
      const replyPart: MayReplyPart = {
        replyToExcerpt: quotedExcerpt,
        replyToMessageId: quotedRow.id,
        replyToRole:
          quotedRow.role === "user" || quotedRow.role === "system"
            ? quotedRow.role
            : "assistant",
        type: "data-may-reply",
      };
      userParts.push(replyPart);
    }
  }
  if (userText) {
    userParts.push({ text: userText, type: "text" });
  }
  for (const att of attachments) {
    userParts.push({
      mediaType: att.contentType ?? "application/octet-stream",
      name: att.name ?? "fichier",
      type: "file",
      url: att.url,
    });
  }

  const now = new Date();
  await db.insert(message).values({
    attachments,
    chatId,
    createdAt: now,
    id: userMessageId,
    parts: userParts,
    role: "user",
  });
  await db.update(chat).set({ lastMessageAt: now }).where(eq(chat.id, chatId));

  await indexMayMessageForSearch({
    chatId,
    createdAt: now,
    messageId: userMessageId,
    parts: userParts,
    userId,
  });

  await publishMayRealtimeEvent(userId, {
    payload: { messageId: userMessageId },
    type: "message_created",
  });

  return userMessageId;
}

export async function prepareMayTurnContext(params: {
  chatId: string;
  db: DbInstance;
  initialUserMessageId: string;
  initialUserText: string;
  regenerateMessageId?: string | null;
  regenerateVariant?: "default" | "shorter" | "longer";
  sessionToken?: string | null;
  settings: MaySettingsDTO;
  userId: string;
  voiceMode?: boolean;
}) {
  const { chatId, db, regenerateMessageId, sessionToken, settings, userId } =
    params;

  const [
    compactionSummary,
    memoryLines,
    interests,
    recentMsgs,
    recentUserReactions,
    recentUserFeedbacks,
    userPrefs,
    computerHealth,
  ] = await Promise.all([
    ensureMayCompactionUpToDate({
      chatId,
      sessionToken,
      userId,
    }),
    getSharedMemoryContextLines(userId),
    listMayInterests({ userId }),
    db
      .select({
        createdAt: message.createdAt,
        id: message.id,
        parts: message.parts,
        role: message.role,
      })
      .from(message)
      .where(eq(message.chatId, chatId))
      .orderBy(desc(message.createdAt))
      .limit(MAY_COMPACTION_KEEP_RECENT + 2),
    db
      .select({
        emoji: mayMessageReaction.emoji,
        messageId: mayMessageReaction.messageId,
      })
      .from(mayMessageReaction)
      .where(
        and(
          eq(mayMessageReaction.chatId, chatId),
          eq(mayMessageReaction.actor, "user")
        )
      )
      .orderBy(desc(mayMessageReaction.createdAt))
      .limit(8),
    db
      .select({
        comment: mayMessageFeedback.comment,
        rating: mayMessageFeedback.rating,
        reasons: mayMessageFeedback.reasons,
      })
      .from(mayMessageFeedback)
      .where(
        and(
          eq(mayMessageFeedback.chatId, chatId),
          eq(mayMessageFeedback.userId, userId)
        )
      )
      .orderBy(desc(mayMessageFeedback.updatedAt))
      .limit(10),
    getUserPreferences(userId).catch(() => null),
    checkComputerVmHealth({ probeTelemetry: false }).catch(() => ({
      available: false,
      configured: false,
      incidentMessage: "La machine virtuelle est momentanément indisponible.",
      machineStatus: "error" as const,
      telemetry: null,
    })),
  ]);

  const chronological = [...recentMsgs]
    .reverse()
    .filter((m) => (regenerateMessageId ? m.id !== regenerateMessageId : true));

  let userMessageId = params.initialUserMessageId;
  let userText = params.initialUserText;
  if (regenerateMessageId) {
    const lastUser = [...chronological]
      .reverse()
      .find((m) => m.role === "user");
    userMessageId = lastUser?.id ?? "";
    userText = lastUser ? extractSearchTextFromParts(lastUser.parts) : "";
  }

  const coreMessages = chronological
    .map((m) => {
      const contentText = extractSearchTextFromParts(m.parts);
      const replyPart = Array.isArray(m.parts)
        ? (m.parts as Record<string, unknown>[]).find(
            (p): p is MayReplyPart =>
              Boolean(p) &&
              p.type === "data-may-reply" &&
              typeof p.replyToExcerpt === "string"
          )
        : undefined;
      const replyPrefix = replyPart
        ? `[En réponse à ${replyPart.replyToRole === "user" ? "son propre message" : "May"} : « ${replyPart.replyToExcerpt} »]\n`
        : "";
      const fullContent = `${replyPrefix}${contentText}`.trim();
      if (!fullContent) return null;
      return {
        content: fullContent,
        role: m.role === "user" ? ("user" as const) : ("assistant" as const),
      };
    })
    .filter((m): m is { content: string; role: "user" | "assistant" } =>
      Boolean(m)
    );

  const baseSystemPrompt = buildMaySystemPrompt({
    compactionSummary,
    computerAvailable: computerHealth.available,
    computerStatusNote: computerHealth.incidentMessage,
    customInstructions: userPrefs?.customInstructions ?? null,
    customInstructionsEnabled: Boolean(userPrefs?.enabled),
    interests: interests.map((i) => i.label),
    memoryLines,
    recentFeedback: recentUserReactions,
    recentRatings: recentUserFeedbacks.map((f) => ({
      comment: f.comment ?? null,
      rating: f.rating as MayFeedbackRating,
      reasons: Array.isArray(f.reasons) ? f.reasons : [],
    })),
    settings,
    timezone: settings.timezone,
  });

  const variantInstruction = getRegenerateVariantInstruction(
    params.regenerateVariant
  );
  const systemPrompt = [
    baseSystemPrompt,
    params.voiceMode ? VOICE_MODE_SYSTEM_INSTRUCTION : null,
    variantInstruction,
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    coreMessages,
    recentUserReactions,
    systemPrompt,
    userMessageId,
    userText,
  };
}
