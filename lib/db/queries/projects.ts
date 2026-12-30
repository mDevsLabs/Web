import "server-only";
import {
  and,
  count,
  desc,
  eq,
  inArray,
  notInArray,
  type SQL,
  sql,
} from "drizzle-orm";
import { legacyIdentityMatchEnabled } from "@/lib/auth/identity-scope";
import { ChatbotError } from "@/lib/errors";
import {
  classifyOwnerVariant,
  sanitizePublicOwnerId,
} from "@/lib/projects/owner-display";
import {
  normalizeProjectRole,
  type ProjectRole,
} from "@/lib/projects/permissions";
import {
  agent,
  chat,
  message,
  project,
  projectMember,
  stream,
  vote,
} from "../schema";
import { dbReady } from "./connection";

export * from "./projects/files";
export * from "./projects/members-and-invites";

async function _getProjectAccessGuard() {
  return import("@/lib/projects/access");
}

export async function createProject({
  userId,
  name,
  description,
  icon,
  color,
  customInstructions,
  defaultModel,
}: {
  userId: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  customInstructions?: string;
  defaultModel?: string;
}) {
  try {
    const db = await dbReady();
    const [p] = await db
      .insert(project)
      .values({
        color: color ?? "#6366f1",
        customInstructions: customInstructions ?? null,
        defaultModel: defaultModel ?? null,
        description: description ?? "",
        icon: icon ?? "folder",
        name,
        userId,
      })
      .returning();
    return p;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getProjectsByUserId({
  userId,
  userEmail,
  includeArchived = false,
  search,
  limit = 50,
}: {
  userId: string;
  userEmail?: string;
  includeArchived?: boolean;
  search?: string;
  limit?: number;
}) {
  try {
    const db = await dbReady();
    const userCondition =
      userEmail && userEmail !== userId && legacyIdentityMatchEnabled()
        ? sql`(${project.userId}::text = ${userId}::text OR ${project.userId}::text = ${userEmail}::text)`
        : sql`${project.userId}::text = ${userId}::text`;
    const conditions: SQL<unknown>[] = [userCondition];
    if (!includeArchived) {
      conditions.push(eq(project.isArchived, false));
    }
    if (search) {
      const escaped = `%${search.replace(/[%_]/g, "\\$&")}%`;
      conditions.push(sql`${project.name} ILIKE ${escaped}`);
    }
    const where = and(...conditions);
    const owned = await db
      .select({
        color: project.color,
        createdAt: project.createdAt,
        customInstructions: project.customInstructions,
        defaultModel: project.defaultModel,
        description: project.description,
        icon: project.icon,
        id: project.id,
        isArchived: project.isArchived,
        name: project.name,
        role: sql<"owner">`'owner'`.as("role"),
        updatedAt: project.updatedAt,
      })
      .from(project)
      .where(where)
      .orderBy(desc(project.updatedAt), desc(project.createdAt))
      .limit(Math.min(Math.max(limit, 1), 100));

    // Projets rejoints : membre ProjectMember de l'utilisateur courant et NON
    // propriétaire (évite le doublon quand un membre-ligne coexiste avec
    // l'ownership legacy).
    const memberUserCondition =
      userEmail && userEmail !== userId && legacyIdentityMatchEnabled()
        ? sql`(${projectMember.userId}::text = ${userId}::text OR ${projectMember.userId}::text = ${userEmail}::text)`
        : sql`${projectMember.userId}::text = ${userId}::text`;
    const joinedConditions: SQL<unknown>[] = [
      memberUserCondition,
      notInArray(
        projectMember.projectId,
        db.select({ id: project.id }).from(project).where(userCondition)
      ),
    ];
    if (!includeArchived) {
      joinedConditions.push(eq(project.isArchived, false));
    }
    if (search) {
      const escaped = `%${search.replace(/[%_]/g, "\\$&")}%`;
      joinedConditions.push(sql`${project.name} ILIKE ${escaped}`);
    }
    const joinedRows = await db
      .select({
        color: project.color,
        createdAt: project.createdAt,
        customInstructions: project.customInstructions,
        defaultModel: project.defaultModel,
        description: project.description,
        icon: project.icon,
        id: project.id,
        isArchived: project.isArchived,
        name: project.name,
        role: projectMember.role,
        updatedAt: project.updatedAt,
      })
      .from(project)
      .innerJoin(projectMember, eq(projectMember.projectId, project.id))
      .where(and(...joinedConditions))
      .orderBy(desc(project.updatedAt), desc(project.createdAt))
      .limit(Math.min(Math.max(limit, 1), 100));

    const joined = joinedRows.map((row) => ({
      ...row,
      role: (normalizeProjectRole(row.role) ?? "editor") as ProjectRole,
    }));

    return [...owned, ...joined].sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getProjectById({
  id,
  userId,
  userEmail,
}: {
  id: string;
  userId: string;
  userEmail?: string;
}) {
  try {
    const db = await dbReady();
    const userCondition =
      userEmail && userEmail !== userId && legacyIdentityMatchEnabled()
        ? sql`(${project.userId}::text = ${userId}::text OR ${project.userId}::text = ${userEmail}::text)`
        : sql`${project.userId}::text = ${userId}::text`;
    const [p] = await db
      .select()
      .from(project)
      .where(and(eq(project.id, id), userCondition))
      .limit(1);
    return p ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function updateProject({
  id,
  userId,
  userEmail,
  ...fields
}: {
  id: string;
  userId: string;
  userEmail?: string;
  name?: string;
  description?: string;
  icon?: string;
  color?: string;
  customInstructions?: string | null;
  defaultModel?: string | null;
  isArchived?: boolean;
}) {
  try {
    const db = await dbReady();
    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    if (fields.name !== undefined) {
      updateData.name = fields.name;
    }
    if (fields.description !== undefined) {
      updateData.description = fields.description;
    }
    if (fields.icon !== undefined) {
      updateData.icon = fields.icon;
    }
    if (fields.color !== undefined) {
      updateData.color = fields.color;
    }
    if (fields.customInstructions !== undefined) {
      updateData.customInstructions = fields.customInstructions;
    }
    if (fields.defaultModel !== undefined) {
      updateData.defaultModel = fields.defaultModel;
    }
    if (fields.isArchived !== undefined) {
      updateData.isArchived = fields.isArchived;
    }
    const userCondition =
      userEmail && userEmail !== userId && legacyIdentityMatchEnabled()
        ? sql`(${project.userId}::text = ${userId}::text OR ${project.userId}::text = ${userEmail}::text)`
        : sql`${project.userId}::text = ${userId}::text`;
    const [updated] = await db
      .update(project)
      .set(updateData as any)
      .where(and(eq(project.id, id), userCondition))
      .returning();
    return updated;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function deleteProject({
  id,
  userId,
  userEmail,
  deleteChats = false,
}: {
  id: string;
  userId: string;
  userEmail?: string;
  deleteChats?: boolean;
}) {
  try {
    const db = await dbReady();
    const userCondition =
      userEmail && userEmail !== userId && legacyIdentityMatchEnabled()
        ? sql`(${chat.userId}::text = ${userId}::text OR ${chat.userId}::text = ${userEmail}::text)`
        : sql`${chat.userId}::text = ${userId}::text`;
    const projectUserCondition =
      userEmail && userEmail !== userId && legacyIdentityMatchEnabled()
        ? sql`(${project.userId}::text = ${userId}::text OR ${project.userId}::text = ${userEmail}::text)`
        : sql`${project.userId}::text = ${userId}::text`;

    // Toute la suppression est UNE transaction : un échec au milieu laissait
    // auparavant un projet à moitié vidé (pièces jointes supprimées, projet
    // toujours là) et des conversations pointant vers un projet détruit.
    return await db.transaction(async (tx) => {
      // L'appartenance est vérifiée AVANT la moindre écriture : sans ce
      // contrôle, un non-propriétaire pouvait détacher les conversations des
      // membres avant que la suppression du projet ne soit refusée.
      const [owned] = await tx
        .select({ id: project.id })
        .from(project)
        .where(and(eq(project.id, id), projectUserCondition))
        .limit(1);
      if (!owned) {
        return;
      }

      const ids = deleteChats
        ? (
            await tx
              .select({ id: chat.id })
              .from(chat)
              .where(and(eq(chat.projectId, id), userCondition))
          ).map((row) => row.id)
        : [];

      // Les conversations des AUTRES membres ne sont jamais supprimées par ce
      // compte : elles sont détachées (le projet disparaît, pas leur travail).
      // Le détachement précède la suppression des conversations du demandeur.
      await tx
        .update(chat)
        .set({ projectId: null })
        .where(eq(chat.projectId, id));

      if (ids.length > 0) {
        await tx.delete(vote).where(inArray(vote.chatId, ids));
        await tx.delete(message).where(inArray(message.chatId, ids));
        await tx.delete(stream).where(inArray(stream.chatId, ids));
        await tx.delete(chat).where(inArray(chat.id, ids));
      }

      const [deleted] = await tx
        .delete(project)
        .where(and(eq(project.id, id), projectUserCondition))
        .returning();
      return deleted;
    });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getProjectChatCounts({
  userId,
  userEmail,
  includeArchived = false,
}: {
  userId: string;
  userEmail?: string;
  includeArchived?: boolean;
}) {
  try {
    const db = await dbReady();
    const userCondition =
      userEmail && userEmail !== userId && legacyIdentityMatchEnabled()
        ? sql`(${chat.userId}::text = ${userId}::text OR ${chat.userId}::text = ${userEmail}::text)`
        : sql`${chat.userId}::text = ${userId}::text`;
    const where = includeArchived
      ? userCondition
      : and(userCondition, eq(chat.isArchived, false));
    const rows = await db
      .select({ count: count(chat.id), projectId: chat.projectId })
      .from(chat)
      .where(where)
      .groupBy(chat.projectId);

    // Projets partagés : compter TOUTES les conversations des projets où
    // l'utilisateur est owner ou membre (les autres auteurs aussi). La liste
    // des projets accessibles vient de la garde centralisée.
    try {
      const { getAccessibleProjectIds } = await import("@/lib/projects/access");
      const accessibleIds = await getAccessibleProjectIds({
        userEmail,
        userId,
      });
      if (accessibleIds.length > 0) {
        const sharedWhere = includeArchived
          ? inArray(chat.projectId, accessibleIds)
          : and(
              inArray(chat.projectId, accessibleIds),
              eq(chat.isArchived, false)
            );
        const sharedRows = await db
          .select({ count: count(chat.id), projectId: chat.projectId })
          .from(chat)
          .where(sharedWhere)
          .groupBy(chat.projectId);
        // Fusion : max(ownCount, sharedCount) — un projet n'est ni owner-only
        // ni membre-only dans ce contexte, le compte d'espace fait foi.
        const sharedMap = new Map(
          sharedRows.map((r) => [r.projectId, r.count])
        );
        for (const row of rows) {
          const shared = row.projectId
            ? sharedMap.get(row.projectId)
            : undefined;
          if (shared !== undefined && shared > row.count) {
            row.count = shared;
            sharedMap.delete(row.projectId);
          }
        }
        for (const [projectId, sharedCount] of sharedMap) {
          rows.push({ count: sharedCount, projectId });
        }
      }
    } catch {
      // Garde indisponible (environnement dégradé) : comptes personnels seuls.
    }

    return rows;
  } catch {
    return [];
  }
}

// ─────────────────────────────────────────────
// Projets partagés : membres, invitations, fichiers, conversations du projet
// ─────────────────────────────────────────────

// Tous les chats d'un projet partagé (tous auteurs confondus). L'appelant
// DOIT avoir vérifié l'accès au projet au préalable (getProjectAccess) : cette
// fonction ne revalide pas, elle liste l'espace demandé.
export async function getProjectChats({
  projectId,
  limit = 100,
  includeArchived = true,
}: {
  projectId: string;
  limit?: number;
  includeArchived?: boolean;
}) {
  try {
    const db = await dbReady();
    const conditions: SQL<unknown>[] = [eq(chat.projectId, projectId)];
    if (!includeArchived) {
      conditions.push(eq(chat.isArchived, false));
    }
    const rows = await db
      .select({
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
      })
      .from(chat)
      .leftJoin(agent, eq(chat.agentId, agent.id))
      .where(and(...conditions))
      .orderBy(
        desc(chat.pinned),
        desc(chat.lastMessageAt),
        desc(chat.createdAt)
      )
      .limit(Math.min(Math.max(limit, 1), 200));

    return rows.map((row) => ({
      ...row,
      ownerVariant: classifyOwnerVariant(row.userId),
      userId: sanitizePublicOwnerId(row.userId),
    }));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}
