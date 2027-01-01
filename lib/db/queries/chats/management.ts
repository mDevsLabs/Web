import "server-only";
import { and, asc, eq, inArray, ne, type SQL, sql } from "drizzle-orm";
import { legacyIdentityMatchEnabled } from "@/lib/auth/identity-scope";
import type { VisibilityType } from "@/lib/chat/visibility";
import { ChatbotError } from "@/lib/errors";
import { sanitizePublicOwnerId } from "@/lib/projects/owner-display";
import {
  agent,
  agentRun,
  agentUserInputRequest,
  chat,
  chatSecurity,
  documentProposal,
  message,
  scheduledMessage,
  stream,
  vote,
} from "../../schema";
import { chatHistoryCursorCondition, chatHistoryOrder } from "../chat-cursor";
import { dbReady } from "../connection";

export async function saveChat({
  id,
  userId,
  title,
  visibility,
  projectId,
  tags,
  customInstructions,
  agentId,
  skillId,
  temperatureOverride,
  mode,
}: {
  id: string;
  userId: string;
  title: string;
  visibility: VisibilityType;
  projectId?: string | null;
  tags?: string[];
  customInstructions?: string | null;
  agentId?: string | null;
  skillId?: string | null;
  temperatureOverride?: number | null;
  mode?: "chat" | "agent" | "plan" | "may";
}) {
  try {
    const db = await dbReady();
    return await db.insert(chat).values({
      agentId: agentId ?? null,
      customInstructions: customInstructions ?? null,
      id,
      lastMessageAt: new Date(),
      mode: mode ?? "chat",
      projectId: projectId ?? null,
      skillId: skillId ?? null,
      tags: tags ?? [],
      temperatureOverride: temperatureOverride ?? null,
      title,
      userId,
      visibility,
    });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function deleteChatById({ id }: { id: string }) {
  try {
    const db = await dbReady();
    return await db.transaction(async (tx) => {
      await tx.delete(chatSecurity).where(eq(chatSecurity.chatId, id));
      await tx.delete(vote).where(eq(vote.chatId, id));
      await tx.delete(message).where(eq(message.chatId, id));
      await tx.delete(stream).where(eq(stream.chatId, id));
      await tx
        .delete(agentUserInputRequest)
        .where(eq(agentUserInputRequest.chatId, id));
      await tx.delete(agentRun).where(eq(agentRun.chatId, id));
      await tx
        .update(scheduledMessage)
        .set({ chatId: null })
        .where(eq(scheduledMessage.chatId, id));
      await tx
        .update(scheduledMessage)
        .set({ resultChatId: null })
        .where(eq(scheduledMessage.resultChatId, id));
      await tx
        .update(documentProposal)
        .set({ chatId: null })
        .where(eq(documentProposal.chatId, id));
      const [chatsDeleted] = await tx
        .delete(chat)
        .where(eq(chat.id, id))
        .returning();
      return chatsDeleted ?? null;
    });
  } catch (error) {
    console.error(
      `[deleteChatById] Échec de suppression de la discussion ${id}:`,
      error
    );
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function deleteAllChatsByUserId({
  userId,
  userEmail,
}: {
  userId: string;
  userEmail?: string | null;
}) {
  try {
    const db = await dbReady();
    const ownerFilter = chatUserFilter(userId, userEmail);
    return await db.transaction(async (tx) => {
      const userChats = await tx
        .select({ id: chat.id })
        .from(chat)
        .where(and(ownerFilter, ne(chat.mode, "may")));

      if (userChats.length === 0) {
        return { deletedCount: 0 };
      }

      const chatIds = userChats.map((c) => c.id);
      await tx
        .delete(chatSecurity)
        .where(inArray(chatSecurity.chatId, chatIds));
      await tx.delete(vote).where(inArray(vote.chatId, chatIds));
      await tx.delete(message).where(inArray(message.chatId, chatIds));
      await tx.delete(stream).where(inArray(stream.chatId, chatIds));
      await tx
        .delete(agentUserInputRequest)
        .where(inArray(agentUserInputRequest.chatId, chatIds));
      await tx.delete(agentRun).where(inArray(agentRun.chatId, chatIds));
      await tx
        .update(scheduledMessage)
        .set({ chatId: null })
        .where(inArray(scheduledMessage.chatId, chatIds));
      await tx
        .update(scheduledMessage)
        .set({ resultChatId: null })
        .where(inArray(scheduledMessage.resultChatId, chatIds));
      await tx
        .update(documentProposal)
        .set({ chatId: null })
        .where(inArray(documentProposal.chatId, chatIds));

      const deletedChats = await tx
        .delete(chat)
        .where(inArray(chat.id, chatIds))
        .returning();

      return { deletedCount: deletedChats.length };
    });
  } catch (error) {
    console.error(
      `[deleteAllChatsByUserId] Échec de suppression de l'historique (${userId}):`,
      error
    );
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

interface ChatHistoryFilters {
  includeArchived?: boolean;
  isArchived?: boolean | null;
  pinned?: boolean | null;
  search?: string | null;
  tag?: string | null;
}

interface ChatHistoryPageParams {
  endingBefore: string | null;
  limit: number;
  startingAfter: string | null;
}

const chatHistorySelection = {
  agentColor: agent.color,
  agentIcon: agent.icon,
  agentId: chat.agentId,
  agentName: agent.name,
  archivedAt: chat.archivedAt,
  createdAt: chat.createdAt,
  customInstructions: chat.customInstructions,
  id: chat.id,
  isArchived: chat.isArchived,
  isSecure: sql<boolean>`EXISTS (
    SELECT 1 FROM "ChatSecurity" cs WHERE cs."chatId" = ${chat.id}
  )`,
  lastMessageAt: chat.lastMessageAt,
  mode: chat.mode,
  pinned: chat.pinned,
  projectId: chat.projectId,
  skillId: chat.skillId,
  tags: chat.tags,
  temperatureOverride: chat.temperatureOverride,
  title: chat.title,
  userId: chat.userId,
  visibility: chat.visibility,
};

function chatHistoryFilterConditions({
  includeArchived = false,
  isArchived,
  pinned,
  search,
  tag,
}: ChatHistoryFilters): SQL<unknown>[] {
  const conditions: SQL<unknown>[] = [ne(chat.mode, "may")];
  if (isArchived !== undefined && isArchived !== null) {
    conditions.push(eq(chat.isArchived, isArchived));
  } else if (!includeArchived) {
    conditions.push(eq(chat.isArchived, false));
  }
  if (pinned !== undefined && pinned !== null) {
    conditions.push(eq(chat.pinned, pinned));
  }
  if (tag) {
    conditions.push(sql`${tag} = ANY(${chat.tags})`);
  }
  if (search) {
    // Le backslash est lui-même un caractère d'échappement ILIKE : sans être
    // échappé en premier, il transformait `a\%` en motif valide au lieu d'un
    // littéral, et la recherche divergeait du texte saisi.
    const escaped = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(sql`${chat.title} ILIKE ${escaped}`);
  }
  return conditions;
}

/**
 * Page d'historique commune (personnel ou projet). `scope` borne à la fois
 * les résultats et le repère du curseur : un curseur hors périmètre est
 * ignoré comme un curseur supprimé (repli gracieux sur la première page).
 */
async function listChatHistoryPage({
  conditions,
  endingBefore,
  limit,
  scope,
  startingAfter,
}: ChatHistoryPageParams & {
  conditions: SQL<unknown>[];
  scope: SQL<unknown>;
}) {
  const db = await dbReady();
  const where: (SQL<unknown> | undefined)[] = [scope, ...conditions];
  const cursorId = endingBefore ?? startingAfter;

  if (cursorId) {
    const [repere] = await db
      .select({ id: chat.id })
      .from(chat)
      .where(and(eq(chat.id, cursorId), scope))
      .limit(1);
    if (repere) {
      where.push(
        chatHistoryCursorCondition({
          direction: endingBefore ? "before" : "after",
          id: cursorId,
        })
      );
    }
  }

  // BUG-51 : en direction `after`, inverser le tri SQL pour obtenir les lignes
  // les plus proches du curseur puis re-trier en ordre décroissant d'affichage.
  const isAfter = Boolean(startingAfter && !endingBefore);
  const rows = await db
    .select(chatHistorySelection)
    .from(chat)
    .leftJoin(agent, eq(chat.agentId, agent.id))
    .where(and(...where))
    .orderBy(
      ...(isAfter
        ? [
            asc(chat.pinned),
            asc(chat.lastMessageAt),
            asc(chat.createdAt),
            asc(chat.id),
          ]
        : chatHistoryOrder)
    )
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return { chats: isAfter ? page.reverse() : page, hasMore };
}

export async function getChatsByUserId({
  id,
  userEmail,
  limit,
  startingAfter,
  endingBefore,
  projectId,
  ...filters
}: ChatHistoryFilters &
  ChatHistoryPageParams & {
    id: string;
    userEmail?: string;
    projectId?: string | null;
  }) {
  try {
    const conditions = chatHistoryFilterConditions(filters);

    // Project filter: "null" means no project, undefined means no filter
    if (projectId !== undefined) {
      if (projectId === null || projectId === "null" || projectId === "") {
        conditions.push(sql`${chat.projectId} IS NULL`);
      } else {
        conditions.push(sql`${chat.projectId} = ${projectId}::uuid`);
      }
    }

    // L'e-mail n'est une variante de LECTURE que sous CHAT_OWNER_LEGACY_MATCH.
    // Sans le drapeau, seule l'identité canonique ouvre l'historique.
    const scope =
      userEmail && userEmail !== id && legacyIdentityMatchEnabled()
        ? sql`(${chat.userId}::text = ${id}::text OR ${chat.userId}::text = ${userEmail}::text)`
        : sql`${chat.userId}::text = ${id}::text`;

    return await listChatHistoryPage({
      conditions,
      endingBefore,
      limit,
      scope,
      startingAfter,
    });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

/**
 * Historique paginé d'un projet partagé (tous auteurs). L'appelant doit avoir
 * vérifié l'accès au projet (`getProjectAccess`) avant l'appel.
 */
export async function getProjectChatHistory({
  projectId,
  limit,
  startingAfter,
  endingBefore,
  ...filters
}: ChatHistoryFilters & ChatHistoryPageParams & { projectId: string }) {
  try {
    const page = await listChatHistoryPage({
      conditions: chatHistoryFilterConditions(filters),
      endingBefore,
      limit,
      scope: eq(chat.projectId, projectId),
      startingAfter,
    });
    return {
      ...page,
      chats: page.chats.map((row) => ({
        ...row,
        userId: sanitizePublicOwnerId(row.userId),
      })),
    };
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getChatById({ id }: { id: string }) {
  if (!id || typeof id !== "string") {
    return null;
  }
  try {
    const db = await dbReady();
    const [selectedChat] = await db.select().from(chat).where(eq(chat.id, id));
    if (!selectedChat) {
      return null;
    }
    return selectedChat;
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────
// Projects
// ─────────────────────────────────────────────

// ─────────────────────────────────────────────
// Chat extended: pin / archive / tags / project / bulk
// ─────────────────────────────────────────────
// chat.userId peut contenir indifféremment user.id, user.email ou username
// sur les lignes HISTORIQUES. La tolérance est en lecture uniquement et doit
// être activée explicitement (`CHAT_OWNER_LEGACY_MATCH=true`) : le défaut est
// l'ID canonique, seul identifiant immuable et non recyclable.
export function chatUserFilter(userId: string, email?: string | null) {
  if (email && email !== userId && legacyIdentityMatchEnabled()) {
    return sql`(${chat.userId}::text = ${userId}::text OR ${chat.userId}::text = ${email}::text)`;
  }
  return sql`${chat.userId}::text = ${userId}::text`;
}

export async function updateChatProjectById({
  chatId,
  userId,
  email,
  projectId,
}: {
  chatId: string;
  userId: string;
  email?: string | null;
  projectId: string | null;
}) {
  try {
    const db = await dbReady();
    if (projectId) {
      // Le projet cible est accessible au propriétaire OU au membre (espace
      // partagé) : la validation passe par la garde d'accès centralisée.
      const { getProjectAccess } = await import("@/lib/projects/access");
      const access = await getProjectAccess({
        projectId,
        userEmail: email ?? null,
        userId,
      });
      if (!access) {
        throw new ChatbotError("not_found:database", "Projet introuvable");
      }
    }
    const [updated] = await db
      .update(chat)
      .set({ projectId })
      .where(
        and(
          eq(chat.id, chatId),
          ne(chat.mode, "may"),
          chatUserFilter(userId, email)
        )
      )
      .returning();
    return updated;
  } catch (error) {
    if (error instanceof ChatbotError) {
      throw error;
    }
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function updateChatArchivedById({
  chatId,
  userId,
  email,
  isArchived,
}: {
  chatId: string;
  userId: string;
  email?: string | null;
  isArchived: boolean;
}) {
  const db = await dbReady();
  return db
    .update(chat)
    .set({ archivedAt: isArchived ? new Date() : null, isArchived })
    .where(
      and(
        eq(chat.id, chatId),
        ne(chat.mode, "may"),
        chatUserFilter(userId, email)
      )
    )
    .returning();
}

export async function updateChatPinnedById({
  chatId,
  userId,
  email,
  pinned,
}: {
  chatId: string;
  userId: string;
  email?: string | null;
  pinned: boolean;
}) {
  const db = await dbReady();
  return db
    .update(chat)
    .set({ pinned })
    .where(and(eq(chat.id, chatId), chatUserFilter(userId, email)))
    .returning();
}

export async function updateChatTagsById({
  chatId,
  userId,
  email,
  tags,
}: {
  chatId: string;
  userId: string;
  email?: string | null;
  tags: string[];
}) {
  const sanitized = tags
    .map((t) => t.trim().slice(0, 30))
    .filter(Boolean)
    .slice(0, 10);
  const db = await dbReady();
  return db
    .update(chat)
    .set({ tags: sanitized })
    .where(and(eq(chat.id, chatId), chatUserFilter(userId, email)))
    .returning();
}

export async function updateChatCustomInstructionsById({
  chatId,
  userId,
  email,
  customInstructions,
  temperatureOverride,
}: {
  chatId: string;
  userId: string;
  email?: string | null;
  customInstructions?: string | null;
  temperatureOverride?: number | null;
}) {
  const db = await dbReady();
  const data: {
    customInstructions?: string | null;
    temperatureOverride?: number | null;
  } = {};
  if (customInstructions !== undefined) {
    data.customInstructions = customInstructions;
  }
  if (temperatureOverride !== undefined) {
    data.temperatureOverride = temperatureOverride;
  }
  if (Object.keys(data).length === 0) {
    return [];
  }
  return db
    .update(chat)
    .set(data)
    .where(and(eq(chat.id, chatId), chatUserFilter(userId, email)))
    .returning();
}

export async function bulkUpdateChats({
  userId,
  email,
  chatIds,
  action,
  projectId,
  tags,
  isArchived: _isArchived,
}: {
  userId: string;
  email?: string | null;
  chatIds: string[];
  action: "move" | "archive" | "unarchive" | "pin" | "unpin" | "tag" | "delete";
  projectId?: string | null;
  tags?: string[];
  isArchived?: boolean;
}) {
  const db = await dbReady();
  if (chatIds.length === 0) {
    return { updated: 0 };
  }
  const where = and(inArray(chat.id, chatIds), chatUserFilter(userId, email));
  if (action === "delete") {
    return await db.transaction(async (tx) => {
      // Les tables enfants n'ont pas de propriétaire : un UUID fourni par le
      // client ne prouve rien. On établit d'abord, DANS la transaction, la
      // liste des conversations réellement possédées par l'appelant, puis on
      // n'utilise QUE cette liste. Sans ce filtre, glisser l'UUID d'un chat
      // tiers dans `chatIds` vidait ses messages, votes, streams et runs avant
      // que la suppression parente (déjà filtrée) ne les ignore.
      const owned = await tx.select({ id: chat.id }).from(chat).where(where);
      const ownedChatIds = owned.map((row) => row.id);
      if (ownedChatIds.length === 0) {
        return { updated: 0 };
      }

      await tx
        .delete(chatSecurity)
        .where(inArray(chatSecurity.chatId, ownedChatIds));
      await tx.delete(vote).where(inArray(vote.chatId, ownedChatIds));
      await tx.delete(message).where(inArray(message.chatId, ownedChatIds));
      await tx.delete(stream).where(inArray(stream.chatId, ownedChatIds));
      await tx
        .delete(agentUserInputRequest)
        .where(inArray(agentUserInputRequest.chatId, ownedChatIds));
      await tx.delete(agentRun).where(inArray(agentRun.chatId, ownedChatIds));
      await tx
        .update(scheduledMessage)
        .set({ chatId: null })
        .where(inArray(scheduledMessage.chatId, ownedChatIds));
      await tx
        .update(scheduledMessage)
        .set({ resultChatId: null })
        .where(inArray(scheduledMessage.resultChatId, ownedChatIds));
      await tx
        .update(documentProposal)
        .set({ chatId: null })
        .where(inArray(documentProposal.chatId, ownedChatIds));

      const deleted = await tx
        .delete(chat)
        .where(inArray(chat.id, ownedChatIds))
        .returning();
      return { updated: deleted.length };
    });
  }
  if (action === "move") {
    if (projectId) {
      // Espace partagé : la cible est accessible au propriétaire OU au membre.
      const { getProjectAccess } = await import("@/lib/projects/access");
      const access = await getProjectAccess({
        projectId,
        userEmail: email ?? null,
        userId,
      });
      if (!access) {
        throw new ChatbotError("not_found:database", "Projet introuvable");
      }
    }
    const updated = await db
      .update(chat)
      .set({ projectId: projectId ?? null })
      .where(where)
      .returning({ id: chat.id });
    return { updated: updated.length };
  }
  if (action === "archive") {
    const updated = await db
      .update(chat)
      .set({ archivedAt: new Date(), isArchived: true })
      .where(where)
      .returning({ id: chat.id });
    return { updated: updated.length };
  }
  if (action === "unarchive") {
    const updated = await db
      .update(chat)
      .set({ archivedAt: null, isArchived: false })
      .where(where)
      .returning({ id: chat.id });
    return { updated: updated.length };
  }
  if (action === "pin") {
    const updated = await db
      .update(chat)
      .set({ pinned: true })
      .where(where)
      .returning({ id: chat.id });
    return { updated: updated.length };
  }
  if (action === "unpin") {
    const updated = await db
      .update(chat)
      .set({ pinned: false })
      .where(where)
      .returning({ id: chat.id });
    return { updated: updated.length };
  }
  if (action === "tag" && tags) {
    if (tags.length === 0) {
      const updated = await db
        .update(chat)
        .set({ tags: [] })
        .where(where)
        .returning({ id: chat.id });
      return { updated: updated.length };
    }
    const sanitized = [
      ...new Set(tags.map((t) => t.trim().slice(0, 30)).filter(Boolean)),
    ].slice(0, 10);
    // Append mode: merge avec les tags existants (non-destructif) en UNE seule
    // requête. Avant : 1 SELECT + N UPDATE (un par chat), ce qui multipliait
    // les allers-retours Neon à chaque action « tag ».
    const updated = await db
      .update(chat)
      .set({
        tags: sql`(SELECT ARRAY_AGG(t ORDER BY t) FROM (SELECT DISTINCT t FROM unnest(COALESCE(${chat.tags}, '{}'::text[]) || ${sanitized}::text[]) AS t LIMIT 10) s)`,
      })
      .where(where)
      .returning({ id: chat.id });
    return { updated: updated.length };
  }
  return { updated: 0 };
}
