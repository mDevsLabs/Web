import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { mayMessageReaction, maySettings, message } from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  MAY_MAX_REACTIONS_PER_ACTOR_MESSAGE,
  MAY_NO_AI_REACTION_CARD_KINDS,
  type MayCardKind,
  type MayReactionsMode,
  type MayReactionView,
} from "@/lib/may/contracts";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";

/**
 * Réactions emoji obligatoires sur le fil May (utilisateur & May IA).
 *
 * Règles de validation et sécurité :
 * - Exactement un seul graphème emoji Unicode (aucun texte libre, aucune balise).
 * - Plafond de 8 emojis distincts par acteur et par message.
 * - L'utilisateur ne peut retirer que ses propres réactions, jamais celles de May.
 * - May ne réagit jamais aux cartes d'approbation, d'erreur, de quota ou de gel,
 *   ni en rafale, ni avec deux réactions identiques consécutives sur messages voisins.
 * - Aucune notification n'est jamais envoyée pour une réaction.
 */

const EMOJI_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;
const FORBIDDEN_TEXT_RE = /[a-zA-Z0-9<>:/\\{}[\]]/;

export function validateSingleUnicodeEmoji(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 24 || FORBIDDEN_TEXT_RE.test(trimmed)) {
    return null;
  }
  if (!EMOJI_PICTOGRAPHIC_RE.test(trimmed)) {
    return null;
  }
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter("fr", { granularity: "grapheme" });
    const segments = [...segmenter.segment(trimmed)];
    if (segments.length !== 1) {
      return null;
    }
  }
  return trimmed;
}

export function isForbiddenCardForAiReaction(parts: unknown): boolean {
  if (!Array.isArray(parts)) {
    return false;
  }
  for (const part of parts as Record<string, unknown>[]) {
    if (!part || typeof part !== "object") continue;
    if (part.type === "data-may-card") {
      const cardKind = String(part.cardKind ?? "") as MayCardKind;
      if (MAY_NO_AI_REACTION_CARD_KINDS.has(cardKind)) {
        return true;
      }
    }
    if (part.type === "data-may-error" || part.error === true) {
      return true;
    }
  }
  return false;
}

export async function listMessageReactions(params: {
  chatId: string;
  messageId: string;
}): Promise<MayReactionView[]> {
  const db = await dbReady();
  const rows = await db
    .select()
    .from(mayMessageReaction)
    .where(
      and(
        eq(mayMessageReaction.chatId, params.chatId),
        eq(mayMessageReaction.messageId, params.messageId)
      )
    );
  return rows.map((r) => ({
    actor: r.actor as "user" | "may",
    createdAt: r.createdAt.toISOString(),
    emoji: r.emoji,
    id: r.id,
  }));
}

export async function addUserReaction(params: {
  chatId: string;
  emoji: string;
  messageId: string;
  userId: string;
}): Promise<
  | { ok: true; reactions: MayReactionView[] }
  | {
      code: "invalid_emoji" | "not_found" | "limit_reached";
      message: string;
      ok: false;
    }
> {
  const validEmoji = validateSingleUnicodeEmoji(params.emoji);
  if (!validEmoji) {
    return {
      code: "invalid_emoji",
      message: "Seul un emoji Unicode valide est autorisé.",
      ok: false,
    };
  }

  const db = await dbReady();
  const [targetMsg] = await db
    .select({ id: message.id })
    .from(message)
    .where(
      and(eq(message.id, params.messageId), eq(message.chatId, params.chatId))
    )
    .limit(1);

  if (!targetMsg) {
    return {
      code: "not_found",
      message: "Message introuvable dans votre fil May.",
      ok: false,
    };
  }

  const existingActorReactions = await db
    .select({ emoji: mayMessageReaction.emoji })
    .from(mayMessageReaction)
    .where(
      and(
        eq(mayMessageReaction.messageId, params.messageId),
        eq(mayMessageReaction.actor, "user")
      )
    );

  const alreadyHas = existingActorReactions.some((r) => r.emoji === validEmoji);
  if (
    !alreadyHas &&
    existingActorReactions.length >= MAY_MAX_REACTIONS_PER_ACTOR_MESSAGE
  ) {
    return {
      code: "limit_reached",
      message: `Maximum ${MAY_MAX_REACTIONS_PER_ACTOR_MESSAGE} réactions par message.`,
      ok: false,
    };
  }

  if (!alreadyHas) {
    await db
      .insert(mayMessageReaction)
      .values({
        actor: "user",
        chatId: params.chatId,
        emoji: validEmoji,
        messageId: params.messageId,
        userId: params.userId,
      })
      .onConflictDoNothing();

    await recordMayAuditEvent({
      action: "user_reaction",
      detail: { emoji: validEmoji, messageId: params.messageId },
      userId: params.userId,
    });
  }

  const reactions = await listMessageReactions({
    chatId: params.chatId,
    messageId: params.messageId,
  });

  await publishMayRealtimeEvent(params.userId, {
    payload: { messageId: params.messageId, reactions },
    type: "reaction_updated",
  });

  return { ok: true, reactions };
}

export async function removeUserReaction(params: {
  chatId: string;
  emoji: string;
  messageId: string;
  userId: string;
}): Promise<
  | { ok: true; reactions: MayReactionView[] }
  | { code: "invalid_emoji" | "not_found"; message: string; ok: false }
> {
  const validEmoji = validateSingleUnicodeEmoji(params.emoji);
  if (!validEmoji) {
    return {
      code: "invalid_emoji",
      message: "Emoji invalide.",
      ok: false,
    };
  }

  const db = await dbReady();
  // L'utilisateur ne peut retirer que ses propres réactions (`actor = 'user'`),
  // jamais celle de May (`actor = 'may'`).
  await db
    .delete(mayMessageReaction)
    .where(
      and(
        eq(mayMessageReaction.chatId, params.chatId),
        eq(mayMessageReaction.messageId, params.messageId),
        eq(mayMessageReaction.userId, params.userId),
        eq(mayMessageReaction.actor, "user"),
        eq(mayMessageReaction.emoji, validEmoji)
      )
    );

  const reactions = await listMessageReactions({
    chatId: params.chatId,
    messageId: params.messageId,
  });

  await publishMayRealtimeEvent(params.userId, {
    payload: { messageId: params.messageId, reactions },
    type: "reaction_updated",
  });

  return { ok: true, reactions };
}

/**
 * Réaction posée par May elle-même (uniquement via l'outil serveur `react_to_message`).
 */
export async function addMayAiReaction(params: {
  chatId: string;
  emoji: string;
  messageId: string;
  reason?: string;
  runId?: string | null;
  userId: string;
}): Promise<
  | { ok: true; reactions: MayReactionView[] }
  | { code: string; message: string; ok: false }
> {
  const validEmoji = validateSingleUnicodeEmoji(params.emoji);
  if (!validEmoji) {
    return {
      code: "invalid_emoji",
      message: "Emoji non valide.",
      ok: false,
    };
  }

  const db = await dbReady();
  const [settingsRow] = await db
    .select({ mayReactionsMode: maySettings.mayReactionsMode })
    .from(maySettings)
    .where(eq(maySettings.userId, params.userId))
    .limit(1);

  const mode = (settingsRow?.mayReactionsMode ??
    "discreet") as MayReactionsMode;
  if (mode === "off") {
    return {
      code: "disabled",
      message: "Les réactions de May sont désactivées dans les réglages.",
      ok: false,
    };
  }

  const [targetMsg] = await db
    .select({ id: message.id, parts: message.parts, role: message.role })
    .from(message)
    .where(
      and(eq(message.id, params.messageId), eq(message.chatId, params.chatId))
    )
    .limit(1);

  if (!targetMsg) {
    return {
      code: "not_found",
      message: "Message cible introuvable ou supprimé.",
      ok: false,
    };
  }

  if (isForbiddenCardForAiReaction(targetMsg.parts)) {
    return {
      code: "forbidden_card",
      message:
        "May ne réagit pas sur les cartes d'approbation, d'erreur, de quota ou de gel.",
      ok: false,
    };
  }

  // Règle anti-rafale et anti-répétition sur messages voisins
  const recentMayReactions = await db
    .select({
      createdAt: mayMessageReaction.createdAt,
      emoji: mayMessageReaction.emoji,
      messageId: mayMessageReaction.messageId,
    })
    .from(mayMessageReaction)
    .where(
      and(
        eq(mayMessageReaction.chatId, params.chatId),
        eq(mayMessageReaction.actor, "may")
      )
    )
    .orderBy(desc(mayMessageReaction.createdAt))
    .limit(5);

  const latest = recentMayReactions[0];
  if (latest) {
    const elapsedMs = Date.now() - latest.createdAt.getTime();
    const minIntervalMs = mode === "expressive" ? 8000 : 25_000;
    if (elapsedMs < minIntervalMs && latest.messageId !== params.messageId) {
      return {
        code: "rate_limited",
        message: "Fréquence de réactions de May temporairement bornée.",
        ok: false,
      };
    }
    if (latest.emoji === validEmoji && latest.messageId !== params.messageId) {
      return {
        code: "duplicate_consecutive",
        message:
          "Évite deux réactions identiques consécutives sur messages voisins.",
        ok: false,
      };
    }
  }

  const existingOnMsg = await db
    .select({ emoji: mayMessageReaction.emoji })
    .from(mayMessageReaction)
    .where(
      and(
        eq(mayMessageReaction.messageId, params.messageId),
        eq(mayMessageReaction.actor, "may")
      )
    );

  if (existingOnMsg.length >= MAY_MAX_REACTIONS_PER_ACTOR_MESSAGE) {
    return {
      code: "limit_reached",
      message: "Plafond de réactions atteint sur ce message.",
      ok: false,
    };
  }

  await db
    .insert(mayMessageReaction)
    .values({
      actor: "may",
      chatId: params.chatId,
      createdByRunId: params.runId ?? null,
      emoji: validEmoji,
      messageId: params.messageId,
      userId: params.userId,
    })
    .onConflictDoNothing();

  await recordMayAuditEvent({
    action: "may_reaction",
    detail: {
      emoji: validEmoji,
      messageId: params.messageId,
      reason: params.reason?.slice(0, 120) ?? null,
    },
    runId: params.runId ?? null,
    userId: params.userId,
  });

  const reactions = await listMessageReactions({
    chatId: params.chatId,
    messageId: params.messageId,
  });

  await publishMayRealtimeEvent(params.userId, {
    payload: { messageId: params.messageId, reactions },
    type: "reaction_updated",
  });

  return { ok: true, reactions };
}

export async function getRecentUserReactionFeedback(params: {
  chatId: string;
  limit?: number;
}): Promise<Array<{ emoji: string; messageId: string }>> {
  const db = await dbReady();
  const rows = await db
    .select({
      emoji: mayMessageReaction.emoji,
      messageId: mayMessageReaction.messageId,
    })
    .from(mayMessageReaction)
    .where(
      and(
        eq(mayMessageReaction.chatId, params.chatId),
        eq(mayMessageReaction.actor, "user")
      )
    )
    .orderBy(desc(mayMessageReaction.createdAt))
    .limit(params.limit ?? 12);
  return rows;
}
