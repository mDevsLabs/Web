import "server-only";

import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type Chat,
  chat,
  mayMessageFeedback,
  mayMessagePin,
  mayMessageReaction,
  mayMessageSearch,
  mayMessageVersion,
  message,
} from "@/lib/db/schema";
import {
  extractSearchTextFromParts,
  MAY_MAX_VERSIONS_PER_MESSAGE,
  MAY_NAME,
  MAY_VERSION_RETENTION_DAYS,
  type MayFeedbackRating,
  type MayFeedbackView,
  type MayReactionView,
  type MayThreadMessage,
} from "@/lib/may/contracts";
import { generateUUID } from "@/lib/utils";

/**
 * Fil singleton infini de May (`Chat.mode = 'may'`).
 *
 * Invariants :
 * - Un seul fil par `userId`, garanti au niveau SQL par l'index unique partiel
 *   `Chat_userId_may_key` (`WHERE mode = 'may'`).
 * - Deux ouvertures concurrentes résolvent toujours exactement le même `Chat`.
 * - Pagination par curseur (`createdAt`, `id`), recherche plein texte bornée au
 *   fil May de l'utilisateur, saut à une date ou un message précis.
 */

export async function getMayChat(userId: string): Promise<Chat | null> {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(chat)
    .where(and(eq(chat.userId, userId), eq(chat.mode, "may")))
    .limit(1);
  return row ?? null;
}

/**
 * Récupère ou crée atomiquement le fil unique de May pour un utilisateur.
 * Utilise l'index unique partiel `Chat_userId_may_key` : deux appels simultanés
 * ne peuvent jamais créer deux fils.
 */
export async function getOrCreateMayChat(userId: string): Promise<Chat> {
  const existing = await getMayChat(userId);
  if (existing) {
    return existing;
  }

  const db = await dbReady();
  const nowIso = new Date().toISOString();
  const newId = generateUUID();

  try {
    // Le driver HTTP Neon rejette les instances Date brutes dans db.execute(sql`...`).
    await db.execute(sql`
      INSERT INTO "Chat" ("id", "userId", "title", "visibility", "mode", "createdAt", "lastMessageAt")
      VALUES (${newId}::uuid, ${userId}, ${MAY_NAME}, 'private', 'may', ${nowIso}::timestamp, ${nowIso}::timestamp)
      ON CONFLICT ("userId") WHERE "mode" = 'may' DO NOTHING
    `);
  } catch (error) {
    // Tolérance pour les environnements de test sans index partiel déjà posé.
    const code = (error as { code?: string })?.code;
    if (code !== "23505") {
      const retryExisting = await getMayChat(userId);
      if (retryExisting) {
        return retryExisting;
      }
      throw error;
    }
  }

  const resolved = await getMayChat(userId);
  if (!resolved) {
    throw new Error("Impossible d'initialiser le fil May.");
  }
  return resolved;
}

export async function indexMayMessageForSearch(params: {
  chatId: string;
  createdAt?: Date;
  idempotencyKey?: string | null;
  messageId: string;
  parts: unknown;
  userId: string;
}): Promise<void> {
  const db = await dbReady();
  const searchText = extractSearchTextFromParts(params.parts);
  await db
    .insert(mayMessageSearch)
    .values({
      chatId: params.chatId,
      createdAt: params.createdAt ?? new Date(),
      idempotencyKey: params.idempotencyKey ?? null,
      messageId: params.messageId,
      searchText,
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: { searchText },
      target: mayMessageSearch.messageId,
    });
}

/**
 * Insère un message proactif serveur de façon strictement idempotente via
 * `idempotencyKey` (briefing, rattrapage, résultat de tâche, revue plugins,
 * alerte urgente, quota épuisé, gel).
 */
export async function insertIdempotentMayMessage(params: {
  attachments?: unknown[];
  chatId: string;
  idempotencyKey: string;
  messageId?: string;
  parts: unknown[];
  role?: "assistant" | "system";
  userId: string;
}): Promise<{ created: boolean; messageId: string }> {
  const db = await dbReady();
  const messageId = params.messageId ?? generateUUID();
  const createdAt = new Date();
  const searchText = extractSearchTextFromParts(params.parts);

  return db.transaction(async (tx) => {
    const [existingIndex] = await tx
      .select({ messageId: mayMessageSearch.messageId })
      .from(mayMessageSearch)
      .where(eq(mayMessageSearch.idempotencyKey, params.idempotencyKey))
      .limit(1);

    if (existingIndex) {
      return { created: false, messageId: existingIndex.messageId };
    }

    const [claimed] = await tx
      .insert(mayMessageSearch)
      .values({
        chatId: params.chatId,
        createdAt,
        idempotencyKey: params.idempotencyKey,
        messageId,
        searchText,
        userId: params.userId,
      })
      .onConflictDoNothing()
      .returning({ messageId: mayMessageSearch.messageId });

    if (!claimed) {
      const [winner] = await tx
        .select({ messageId: mayMessageSearch.messageId })
        .from(mayMessageSearch)
        .where(eq(mayMessageSearch.idempotencyKey, params.idempotencyKey))
        .limit(1);
      return {
        created: false,
        messageId: winner?.messageId ?? messageId,
      };
    }

    await tx
      .insert(message)
      .values({
        attachments: params.attachments ?? [],
        chatId: params.chatId,
        createdAt,
        id: messageId,
        parts: params.parts,
        role: params.role ?? "assistant",
      })
      .onConflictDoNothing({ target: message.id });

    await tx
      .update(chat)
      .set({ lastMessageAt: createdAt })
      .where(eq(chat.id, params.chatId));

    return { created: true, messageId };
  });
}

async function enrichMayMessages(params: {
  chatId: string;
  rows: Array<{
    attachments: unknown;
    createdAt: Date;
    id: string;
    parts: unknown;
    role: string;
  }>;
  userId: string;
}): Promise<MayThreadMessage[]> {
  if (params.rows.length === 0) {
    return [];
  }
  const db = await dbReady();
  const messageIds = params.rows.map((r) => r.id);

  const [reactions, pins, feedbacks] = await Promise.all([
    db
      .select()
      .from(mayMessageReaction)
      .where(
        and(
          eq(mayMessageReaction.chatId, params.chatId),
          inArray(mayMessageReaction.messageId, messageIds)
        )
      )
      .orderBy(asc(mayMessageReaction.createdAt)),
    db
      .select()
      .from(mayMessagePin)
      .where(
        and(
          eq(mayMessagePin.userId, params.userId),
          eq(mayMessagePin.chatId, params.chatId),
          inArray(mayMessagePin.messageId, messageIds)
        )
      ),
    db
      .select()
      .from(mayMessageFeedback)
      .where(
        and(
          eq(mayMessageFeedback.userId, params.userId),
          eq(mayMessageFeedback.chatId, params.chatId),
          inArray(mayMessageFeedback.messageId, messageIds)
        )
      ),
  ]);

  const reactionsByMessage = new Map<string, MayReactionView[]>();
  for (const r of reactions) {
    const list = reactionsByMessage.get(r.messageId) ?? [];
    list.push({
      actor: r.actor as "user" | "may",
      createdAt: r.createdAt.toISOString(),
      emoji: r.emoji,
      id: r.id,
    });
    reactionsByMessage.set(r.messageId, list);
  }

  const feedbackByMessage = new Map<string, MayFeedbackView>();
  for (const f of feedbacks) {
    feedbackByMessage.set(f.messageId, {
      comment: f.comment ?? null,
      rating: f.rating as MayFeedbackRating,
      reasons: Array.isArray(f.reasons) ? f.reasons : [],
      updatedAt: f.updatedAt.toISOString(),
    });
  }

  const pinnedSet = new Set<string>();
  const favoritedSet = new Set<string>();
  for (const p of pins) {
    if (p.kind === "pin") pinnedSet.add(p.messageId);
    if (p.kind === "favorite") favoritedSet.add(p.messageId);
  }

  return params.rows.map((row) => ({
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
    createdAt: row.createdAt.toISOString(),
    favorited: favoritedSet.has(row.id),
    feedback: feedbackByMessage.get(row.id) ?? null,
    id: row.id,
    parts: Array.isArray(row.parts) ? row.parts : [],
    pinned: pinnedSet.has(row.id),
    reactions: reactionsByMessage.get(row.id) ?? [],
    role: row.role === "user" || row.role === "system" ? row.role : "assistant",
  }));
}

export async function listMayMessagesPaginated(params: {
  chatId: string;
  cursor?: string | null;
  direction?: "before" | "after";
  limit?: number;
  userId: string;
}): Promise<{
  hasMore: boolean;
  messages: MayThreadMessage[];
  nextCursor: string | null;
}> {
  const db = await dbReady();
  const limit = Math.min(Math.max(params.limit ?? 40, 1), 100);
  const direction = params.direction ?? "before";

  let cursorRow: { createdAt: Date; id: string } | null = null;
  if (params.cursor) {
    const [found] = await db
      .select({ createdAt: message.createdAt, id: message.id })
      .from(message)
      .where(
        and(eq(message.chatId, params.chatId), eq(message.id, params.cursor))
      )
      .limit(1);
    cursorRow = found ?? null;
  }

  const conditions = [eq(message.chatId, params.chatId)];
  if (cursorRow) {
    if (direction === "before") {
      const beforeCond = or(
        lt(message.createdAt, cursorRow.createdAt),
        and(
          eq(message.createdAt, cursorRow.createdAt),
          lt(message.id, cursorRow.id)
        )
      );
      if (beforeCond) {
        conditions.push(beforeCond);
      }
    } else {
      const afterCond = or(
        gt(message.createdAt, cursorRow.createdAt),
        and(
          eq(message.createdAt, cursorRow.createdAt),
          gt(message.id, cursorRow.id)
        )
      );
      if (afterCond) {
        conditions.push(afterCond);
      }
    }
  }

  const rawRows = await db
    .select()
    .from(message)
    .where(and(...conditions))
    .orderBy(
      direction === "before" ? desc(message.createdAt) : asc(message.createdAt),
      direction === "before" ? desc(message.id) : asc(message.id)
    )
    .limit(limit + 1);

  const hasMore = rawRows.length > limit;
  const sliced = hasMore ? rawRows.slice(0, limit) : rawRows;
  const chronological = direction === "before" ? [...sliced].reverse() : sliced;

  const messages = await enrichMayMessages({
    chatId: params.chatId,
    rows: chronological,
    userId: params.userId,
  });

  const nextCursor =
    hasMore && messages.length > 0
      ? direction === "before"
        ? messages[0]!.id
        : messages.at(-1)!.id
      : null;

  return { hasMore, messages, nextCursor };
}

export async function searchMayMessages(params: {
  chatId: string;
  cursor?: string | null;
  limit?: number;
  query: string;
  userId: string;
}): Promise<{
  hasMore: boolean;
  nextCursor: string | null;
  results: Array<{
    createdAt: string;
    excerpt: string;
    messageId: string;
    role: string;
  }>;
}> {
  const clean = params.query.trim();
  if (!clean) {
    return { hasMore: false, nextCursor: null, results: [] };
  }

  const db = await dbReady();
  const limit = Math.min(Math.max(params.limit ?? 25, 1), 50);
  const escapedLike = `%${clean.replace(/[\\%_]/g, "\\$&")}%`;

  const conditions = [
    eq(mayMessageSearch.chatId, params.chatId),
    eq(mayMessageSearch.userId, params.userId),
    sql`(
      to_tsvector('french', ${mayMessageSearch.searchText}) @@ plainto_tsquery('french', ${clean})
      OR ${mayMessageSearch.searchText} ILIKE ${escapedLike}
    )`,
  ];

  if (params.cursor) {
    const [anchor] = await db
      .select({ createdAt: mayMessageSearch.createdAt })
      .from(mayMessageSearch)
      .where(
        and(
          eq(mayMessageSearch.chatId, params.chatId),
          eq(mayMessageSearch.messageId, params.cursor)
        )
      )
      .limit(1);
    if (anchor) {
      conditions.push(lt(mayMessageSearch.createdAt, anchor.createdAt));
    }
  }

  const rows = await db
    .select({
      createdAt: message.createdAt,
      messageId: mayMessageSearch.messageId,
      role: message.role,
      searchText: mayMessageSearch.searchText,
    })
    .from(mayMessageSearch)
    .innerJoin(message, eq(message.id, mayMessageSearch.messageId))
    .where(and(...conditions))
    .orderBy(desc(mayMessageSearch.createdAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  const lowerQuery = clean.toLowerCase();
  const results = page.map((row) => {
    const idx = row.searchText.toLowerCase().indexOf(lowerQuery);
    const start = idx >= 0 ? Math.max(0, idx - 60) : 0;
    const end = Math.min(row.searchText.length, start + 180);
    const snippet =
      (start > 0 ? "…" : "") +
      row.searchText.slice(start, end).trim() +
      (end < row.searchText.length ? "…" : "");
    return {
      createdAt: row.createdAt.toISOString(),
      excerpt: snippet,
      messageId: row.messageId,
      role: row.role,
    };
  });

  return {
    hasMore,
    nextCursor: hasMore ? (results.at(-1)?.messageId ?? null) : null,
    results,
  };
}

export async function getMayMessagesAround(params: {
  chatId: string;
  date?: string | null;
  messageId?: string | null;
  radius?: number;
  userId: string;
}): Promise<{
  anchorMessageId: string | null;
  hasMoreAfter: boolean;
  hasMoreBefore: boolean;
  messages: MayThreadMessage[];
}> {
  const db = await dbReady();
  const radius = Math.min(Math.max(params.radius ?? 20, 5), 50);

  let anchorDate: Date | null = null;
  let anchorMessageId: string | null = null;

  if (params.messageId) {
    const [found] = await db
      .select({ createdAt: message.createdAt, id: message.id })
      .from(message)
      .where(
        and(eq(message.chatId, params.chatId), eq(message.id, params.messageId))
      )
      .limit(1);
    if (found) {
      anchorDate = found.createdAt;
      anchorMessageId = found.id;
    }
  } else if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    const startOfDay = new Date(`${params.date}T00:00:00.000Z`);
    const [firstOnOrAfter] = await db
      .select({ createdAt: message.createdAt, id: message.id })
      .from(message)
      .where(
        and(
          eq(message.chatId, params.chatId),
          gte(message.createdAt, startOfDay)
        )
      )
      .orderBy(asc(message.createdAt))
      .limit(1);
    if (firstOnOrAfter) {
      anchorDate = firstOnOrAfter.createdAt;
      anchorMessageId = firstOnOrAfter.id;
    } else {
      const [latest] = await db
        .select({ createdAt: message.createdAt, id: message.id })
        .from(message)
        .where(eq(message.chatId, params.chatId))
        .orderBy(desc(message.createdAt))
        .limit(1);
      if (latest) {
        anchorDate = latest.createdAt;
        anchorMessageId = latest.id;
      }
    }
  }

  if (!anchorDate || !anchorMessageId) {
    const latest = await listMayMessagesPaginated({
      chatId: params.chatId,
      limit: radius * 2,
      userId: params.userId,
    });
    return {
      anchorMessageId: latest.messages.at(-1)?.id ?? null,
      hasMoreAfter: false,
      hasMoreBefore: latest.hasMore,
      messages: latest.messages,
    };
  }

  const [beforeRaw, afterRaw] = await Promise.all([
    db
      .select()
      .from(message)
      .where(
        and(
          eq(message.chatId, params.chatId),
          or(
            lt(message.createdAt, anchorDate),
            and(
              eq(message.createdAt, anchorDate),
              lte(message.id, anchorMessageId)
            )
          )
        )
      )
      .orderBy(desc(message.createdAt), desc(message.id))
      .limit(radius + 1),
    db
      .select()
      .from(message)
      .where(
        and(
          eq(message.chatId, params.chatId),
          gt(message.createdAt, anchorDate)
        )
      )
      .orderBy(asc(message.createdAt), asc(message.id))
      .limit(radius + 1),
  ]);

  const hasMoreBefore = beforeRaw.length > radius;
  const hasMoreAfter = afterRaw.length > radius;
  const combined = [
    ...(hasMoreBefore ? beforeRaw.slice(0, radius) : beforeRaw).reverse(),
    ...(hasMoreAfter ? afterRaw.slice(0, radius) : afterRaw),
  ];

  const messages = await enrichMayMessages({
    chatId: params.chatId,
    rows: combined,
    userId: params.userId,
  });

  return { anchorMessageId, hasMoreAfter, hasMoreBefore, messages };
}

/**
 * Archive une ancienne version d'un message May (édition ou régénération)
 * en appliquant la rétention (90 jours et 20 versions max par message).
 */
export async function saveMayMessageVersion(params: {
  author: "user" | "may";
  chatId: string;
  messageId: string;
  parts: unknown;
  reason: "edit" | "regenerate";
  userId: string;
}): Promise<void> {
  const db = await dbReady();
  await db.insert(mayMessageVersion).values({
    author: params.author,
    chatId: params.chatId,
    messageId: params.messageId,
    parts: params.parts,
    reason: params.reason,
    userId: params.userId,
  });

  // Nettoyage borné (rétention 90 jours & 20 versions par message)
  const retentionCutoff = new Date(
    Date.now() - MAY_VERSION_RETENTION_DAYS * 24 * 60 * 60 * 1000
  );
  await db
    .delete(mayMessageVersion)
    .where(
      and(
        eq(mayMessageVersion.userId, params.userId),
        lt(mayMessageVersion.createdAt, retentionCutoff)
      )
    )
    .catch(() => {});

  const versions = await db
    .select({ id: mayMessageVersion.id })
    .from(mayMessageVersion)
    .where(
      and(
        eq(mayMessageVersion.userId, params.userId),
        eq(mayMessageVersion.messageId, params.messageId)
      )
    )
    .orderBy(desc(mayMessageVersion.createdAt));

  if (versions.length > MAY_MAX_VERSIONS_PER_MESSAGE) {
    const overflowIds = versions
      .slice(MAY_MAX_VERSIONS_PER_MESSAGE)
      .map((v) => v.id);
    await db
      .delete(mayMessageVersion)
      .where(inArray(mayMessageVersion.id, overflowIds))
      .catch(() => {});
  }
}
