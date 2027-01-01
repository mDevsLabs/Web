import "server-only";
import { and, count, desc, eq, exists, isNull, or, sql } from "drizzle-orm";
import { legacyIdentityMatchEnabled } from "@/lib/auth/legacy-identity";
import { MEMORY_CONTENT_MAX_LENGTH } from "@/lib/constants";
import { agent, project, projectMember, userMemory } from "../schema";
import { getAgentById } from "./agents";
import * as connection from "./connection";
import { _rawClient, dbReady, getDb } from "./connection";

function getMemoryReadDb() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof connection.getHttpDb === "function") {
    return connection.getHttpDb();
  }
  return getDb();
}

function getMemoryReadSql() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof connection.getHttpSql === "function") {
    return connection.getHttpSql() as unknown as NonNullable<typeof _rawClient>;
  }
  return _rawClient;
}

export async function getGlobalMemories({
  userId,
  limit = 200,
  includeDisabled = false,
}: {
  userId: string;
  limit?: number;
  includeDisabled?: boolean;
}) {
  const database = getMemoryReadDb();
  const conditions = [
    eq(userMemory.userId, userId),
    isNull(userMemory.agentId),
    isNull(userMemory.projectId),
  ];
  if (!includeDisabled) {
    conditions.push(eq(userMemory.isEnabled, true));
  }
  return database
    .select()
    .from(userMemory)
    .where(and(...conditions))
    .orderBy(desc(userMemory.isImportant), desc(userMemory.createdAt))
    .limit(limit);
}

export async function getAgentMemories({
  agentId,
  userId,
  limit = 200,
  includeDisabled = false,
}: {
  agentId: string;
  userId: string;
  limit?: number;
  includeDisabled?: boolean;
}) {
  const database = getMemoryReadDb();
  const conditions = [
    eq(userMemory.userId, userId),
    eq(userMemory.agentId, agentId),
  ];
  if (!includeDisabled) {
    conditions.push(eq(userMemory.isEnabled, true));
  }
  return database
    .select()
    .from(userMemory)
    .where(and(...conditions))
    .orderBy(desc(userMemory.isImportant), desc(userMemory.createdAt))
    .limit(limit);
}

export async function getProjectMemories({
  projectId,
  userId,
  limit = 200,
  includeDisabled = false,
}: {
  projectId: string;
  userId: string;
  limit?: number;
  includeDisabled?: boolean;
}) {
  const database = getMemoryReadDb();
  const conditions = [
    eq(userMemory.userId, userId),
    eq(userMemory.projectId, projectId),
  ];
  if (!includeDisabled) {
    conditions.push(eq(userMemory.isEnabled, true));
  }
  return database
    .select()
    .from(userMemory)
    .where(and(...conditions))
    .orderBy(desc(userMemory.isImportant), desc(userMemory.createdAt))
    .limit(limit);
}

export async function countMemories({
  userId,
  agentId,
  projectId,
}: {
  userId: string;
  agentId?: string | null;
  projectId?: string | null;
}) {
  const database = getMemoryReadDb();
  const conditions = memoryScopeConditions({ agentId, projectId, userId });
  const [result] = await database
    .select({ value: count() })
    .from(userMemory)
    .where(and(...conditions));
  return result?.value ?? 0;
}

export async function getUserScopeMemoriesForChat({
  userId,
  agentId,
}: {
  userId: string;
  agentId?: string | null;
}) {
  if (agentId) {
    const ag = await getAgentById({ id: agentId, userId });
    if (ag && (ag as any).memoryMode === "custom") {
      return {
        memories: await getAgentMemories({ agentId, limit: 50, userId }),
        mode: "custom" as const,
      };
    }
  }
  return {
    memories: await getGlobalMemories({ limit: 50, userId }),
    mode: "global" as const,
  };
}

export async function getGhostMemoryEnabled(userId: string): Promise<boolean> {
  try {
    let rawSql = getMemoryReadSql();
    if (!rawSql) {
      await dbReady();
      rawSql = _rawClient;
    }
    if (!rawSql) {
      return false;
    }
    const legacy = legacyIdentityMatchEnabled();
    const rows = legacy
      ? await rawSql`
          SELECT ghost_memory_enabled FROM users
          WHERE id::text = ${userId}::text
             OR (username IS NOT NULL AND LOWER(username) = LOWER(${userId}::text))
             OR (email IS NOT NULL AND LOWER(email) = LOWER(${userId}::text))
          ORDER BY (id::text = ${userId}::text) DESC, id
          LIMIT 1`
      : await rawSql`
          SELECT ghost_memory_enabled FROM users
          WHERE id::text = ${userId}::text
          LIMIT 1`;
    return Boolean((rows as any[])[0]?.ghost_memory_enabled);
  } catch (e) {
    console.error("getGhostMemoryEnabled error", e);
    return false;
  }
}

/**
 * Conditions de portée partagées par le comptage et la création atomique.
 *
 * Une portée est exclusive : `agentId` prime, sinon `projectId`, sinon la
 * mémoire globale. Dupliquer cette règle dans deux requêtes la ferait
 * diverger silencieusement (le compteur ne verrait plus le même ensemble que
 * l'insertion).
 */
function memoryScopeConditions({
  userId,
  agentId,
  projectId,
}: {
  userId: string;
  agentId?: string | null;
  projectId?: string | null;
}) {
  const conditions = [eq(userMemory.userId, userId)];
  if (agentId) {
    conditions.push(eq(userMemory.agentId, agentId));
  } else if (projectId) {
    conditions.push(eq(userMemory.projectId, projectId));
  } else {
    conditions.push(isNull(userMemory.agentId));
    conditions.push(isNull(userMemory.projectId));
  }
  return conditions;
}

function userMemoryLockKey(userId: string): string {
  return `memory-user:${userId}`;
}

export type CreateMemoryWithinLimitOutcome =
  | { memory: typeof userMemory.$inferSelect; status: "created" }
  | { status: "limit_reached" }
  | { status: "empty_content" };

export type ImportMemoryItemInput = {
  agentId?: string | null;
  content: string;
  isEnabled?: boolean;
  isImportant?: boolean;
  projectId?: string | null;
  tags?: string[];
};

export type ImportMemoriesWithinLimitOutcome =
  | {
      currentCount: number;
      inserted: (typeof userMemory.$inferSelect)[];
      skippedCount: number;
      status: "imported";
      totalRemaining: number;
    }
  | {
      currentCount: number;
      remainingSlots: number;
      requestedCount: number;
      status: "limit_reached";
    };

/**
 * Crée une mémoire SI le plafond de sa portée n'est pas atteint, en une seule
 * transaction.
 *
 * Lire le compte puis insérer dans deux requêtes séparées laissait une fenêtre
 * de course : deux appels simultanés lisaient le même compteur et dépassaient
 * le plafond (CWE-362). Le verrou consultatif transactionnel par utilisateur
 * sérialise les créations et imports d'un même compte ; il est libéré
 * automatiquement au commit ou au rollback.
 */
export async function createMemoryWithinLimit({
  userId,
  content,
  agentId = null,
  projectId = null,
  tags = [],
  isImportant = false,
  isEnabled = true,
  limit,
}: {
  userId: string;
  content: string;
  agentId?: string | null;
  projectId?: string | null;
  tags?: string[];
  isImportant?: boolean;
  isEnabled?: boolean;
  limit: number;
}): Promise<CreateMemoryWithinLimitOutcome> {
  const safe = sanitizeMemoryContent(content);
  if (!safe) {
    return { status: "empty_content" };
  }
  const database = await getDb();
  const lockKey = userMemoryLockKey(userId);
  return database.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey})::bigint)`
    );
    const [current] = await tx
      .select({ value: count() })
      .from(userMemory)
      .where(and(...memoryScopeConditions({ agentId, projectId, userId })));
    if ((current?.value ?? 0) >= limit) {
      return { status: "limit_reached" as const };
    }
    const [created] = await tx
      .insert(userMemory)
      .values({
        agentId: agentId ?? null,
        content: safe,
        isEnabled: isEnabled ?? true,
        isImportant: isImportant ?? false,
        projectId: projectId ?? null,
        tags: tags ?? [],
        userId,
      })
      .returning();
    if (!created) {
      return { status: "limit_reached" as const };
    }
    return { memory: created, status: "created" as const };
  });
}

/**
 * Importe un lot de mémoires de façon atomique sous verrou consultatif
 * transactionnel par utilisateur (`pg_advisory_xact_lock`).
 *
 * Sérialise les imports concurrents et garantit qu'un lot ne peut jamais
 * dépasser le plafond du forfait : le comptage, le dédoublonnage et l'insertion
 * s'exécutent dans la même transaction avec refus complet si la capacité
 * restante est insuffisante.
 */
export async function importMemoriesWithinLimit({
  items,
  limit,
  userId,
}: {
  items: readonly ImportMemoryItemInput[];
  limit: number;
  userId: string;
}): Promise<ImportMemoriesWithinLimitOutcome> {
  const database = await getDb();
  const lockKey = userMemoryLockKey(userId);

  return database.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey})::bigint)`
    );

    const existing = await tx
      .select({ content: userMemory.content })
      .from(userMemory)
      .where(eq(userMemory.userId, userId));

    const currentCount = existing.length;
    const remainingSlots = Math.max(0, limit - currentCount);

    if (remainingSlots === 0) {
      return {
        currentCount,
        remainingSlots: 0,
        requestedCount: items.length,
        status: "limit_reached" as const,
      };
    }

    const existingContents = new Set(
      existing.map((m) => m.content.toLowerCase().trim())
    );

    const toInsert: Array<{
      agentId: string | null;
      content: string;
      isEnabled: boolean;
      isImportant: boolean;
      projectId: string | null;
      tags: string[];
      userId: string;
    }> = [];
    let skippedCount = 0;

    for (const item of items) {
      const cleanContent = sanitizeMemoryContent(item.content);
      if (!cleanContent) {
        continue;
      }

      const normalizedKey = cleanContent.toLowerCase();
      if (existingContents.has(normalizedKey)) {
        skippedCount += 1;
        continue;
      }

      existingContents.add(normalizedKey);
      toInsert.push({
        agentId: item.agentId ?? null,
        content: cleanContent,
        isEnabled: item.isEnabled ?? true,
        isImportant: item.isImportant ?? false,
        projectId: item.projectId ?? null,
        tags: item.tags ?? [],
        userId,
      });
    }

    if (toInsert.length > remainingSlots) {
      return {
        currentCount,
        remainingSlots,
        requestedCount: toInsert.length,
        status: "limit_reached" as const,
      };
    }

    if (toInsert.length === 0) {
      return {
        currentCount,
        inserted: [],
        skippedCount,
        status: "imported" as const,
        totalRemaining: remainingSlots,
      };
    }

    const inserted = await tx.insert(userMemory).values(toInsert).returning();

    return {
      currentCount,
      inserted,
      skippedCount,
      status: "imported" as const,
      totalRemaining: Math.max(0, limit - (currentCount + inserted.length)),
    };
  });
}

export async function createMemory({
  userId,
  content,
  agentId = null,
  projectId = null,
  tags = [],
  isImportant = false,
  isEnabled = true,
}: {
  userId: string;
  content: string;
  agentId?: string | null;
  projectId?: string | null;
  tags?: string[];
  isImportant?: boolean;
  isEnabled?: boolean;
}) {
  const database = await getDb();
  const [created] = await database
    .insert(userMemory)
    .values({
      agentId: agentId ?? null,
      content: sanitizeMemoryContent(content),
      isEnabled: isEnabled ?? true,
      isImportant: isImportant ?? false,
      projectId: projectId ?? null,
      tags: tags ?? [],
      userId,
    })
    .returning();
  return created;
}

export async function deleteMemory({
  id,
  userId,
}: {
  id: string;
  userId: string;
}) {
  const database = await getDb();
  const [deleted] = await database
    .delete(userMemory)
    .where(and(eq(userMemory.id, id), eq(userMemory.userId, userId)))
    .returning();
  return deleted ?? null;
}

/**
 * Vide toute la mémoire d'un utilisateur : personnelle, projet ET agent.
 *
 * Le filtre porte UNIQUEMENT sur `userId` : c'est le seul moyen de garantir
 * qu'aucune mémoire ne survit sous un autre portée. Borner par `agentId` ou
 * `projectId` laisserait des traces que l'utilisateur ne voit plus nulle part,
 * donc qu'il ne pourrait plus jamais supprimer.
 *
 * Retourne le nombre de lignes retirées, pour que l'interface puisse
 * distinguer « rien à supprimer » d'une purge réellement effectuée.
 */
export async function deleteAllMemoriesByUserId({
  userId,
}: {
  userId: string;
}): Promise<number> {
  const database = await getDb();
  const deleted = await database
    .delete(userMemory)
    .where(eq(userMemory.userId, userId))
    .returning({ id: userMemory.id });
  return deleted.length;
}

function sanitizeMemoryContent(content: string): string {
  return content
    .replace(new RegExp(String.fromCharCode(0), "g"), "")
    .trim()
    .slice(0, MEMORY_CONTENT_MAX_LENGTH);
}

export async function updateMemory({
  content,
  id,
  isEnabled,
  isImportant,
  tags,
  userId,
}: {
  content?: string;
  id: string;
  isEnabled?: boolean;
  isImportant?: boolean;
  tags?: string[];
  userId: string;
}) {
  const setFields: Record<string, any> = { updatedAt: new Date() };
  if (content !== undefined) {
    const safe = sanitizeMemoryContent(content);
    if (!safe) return null;
    setFields.content = safe;
  }
  if (isEnabled !== undefined) setFields.isEnabled = isEnabled;
  if (isImportant !== undefined) setFields.isImportant = isImportant;
  if (tags !== undefined) setFields.tags = tags;

  const database = await getDb();
  const [updated] = await database
    .update(userMemory)
    .set(setFields)
    .where(and(eq(userMemory.id, id), eq(userMemory.userId, userId)))
    .returning();
  return updated ?? null;
}

/**
 * Toutes les mémoires de l'utilisateur, tous scopes confondus, avec le nom de
 * l'agent ou du projet auquel chacune est rattachée (null pour une mémoire
 * globale). Utilisé par l'onglet Mémoire des paramètres.
 */
export async function getUserMemoriesWithScope({
  limit = 500,
  userId,
}: {
  limit?: number;
  userId: string;
}) {
  const database = await getDb();
  return database
    .select({
      agentId: userMemory.agentId,
      agentName: agent.name,
      content: userMemory.content,
      createdAt: userMemory.createdAt,
      id: userMemory.id,
      isEnabled: userMemory.isEnabled,
      isImportant: userMemory.isImportant,
      projectId: userMemory.projectId,
      projectName: project.name,
      tags: userMemory.tags,
      updatedAt: userMemory.updatedAt,
    })
    .from(userMemory)
    .leftJoin(
      agent,
      and(eq(userMemory.agentId, agent.id), eq(agent.userId, userId))
    )
    .leftJoin(
      project,
      and(
        eq(userMemory.projectId, project.id),
        // Une mémoire du demandeur peut référencer un projet privé d'un autre
        // compte (données historiques incohérentes) : la jointure ne doit pas
        // révéler son titre. Seuls le propriétaire et les membres autorisés le
        // voient.
        or(
          eq(project.userId, userId),
          exists(
            database
              .select({ one: sql`1` })
              .from(projectMember)
              .where(
                and(
                  eq(projectMember.projectId, project.id),
                  eq(projectMember.userId, userId)
                )
              )
          )
        )
      )
    )
    .where(eq(userMemory.userId, userId))
    .orderBy(desc(userMemory.isImportant), desc(userMemory.createdAt))
    .limit(limit);
}

export async function searchMemories({
  userId,
  query,
  agentId = null,
  projectId = null,
  limit = 20,
}: {
  userId: string;
  query: string;
  agentId?: string | null;
  projectId?: string | null;
  limit?: number;
}) {
  const database = await getDb();
  const safe = query.replace(/[%_\\]/g, "\\$&");
  const conditions = [eq(userMemory.userId, userId)];
  if (agentId) {
    conditions.push(eq(userMemory.agentId, agentId));
  } else if (projectId) {
    conditions.push(eq(userMemory.projectId, projectId));
  } else {
    conditions.push(isNull(userMemory.agentId));
    conditions.push(isNull(userMemory.projectId));
  }
  conditions.push(sql`${userMemory.content} ILIKE ${`%${safe}%`}`);
  return database
    .select()
    .from(userMemory)
    .where(and(...conditions))
    .orderBy(desc(userMemory.createdAt))
    .limit(limit);
}
