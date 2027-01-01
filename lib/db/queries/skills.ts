import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import { findSqlState } from "@/lib/errors";
import { type Skill, skill, skillUsage, skillVersion } from "../schema";
import { getDb, getHttpDb } from "./connection";

// ==========================================
// SKILLS QUERIES
// ==========================================

/**
 * Jeton public d'un Skill partagé.
 *
 * `Math.random()` (xorshift128+) ne fournit qu'environ 41 bits observables et
 * un lien public valide indéfiniment : il était énumérable. `randomBytes(16)`
 * donne 128 bits cryptographiques, encodés en base64url (22 caractères, sans
 * remplissage). Un `shareId` n'est pas une autorisation — la ligne doit aussi
 * rester `isPublic` — mais il ne doit pas être devinable.
 */
export const SKILL_SHARE_ID_BYTES = 16;

export function generateSkillShareId(): string {
  return randomBytes(SKILL_SHARE_ID_BYTES).toString("base64url");
}

const SKILL_LEGACY_COLUMNS = {
  id: skill.id,
  userId: skill.userId,
  name: skill.name,
  description: skill.description,
  instructions: skill.instructions,
  icon: skill.icon,
  color: skill.color,
  tools: skill.tools,
  parameters: skill.parameters,
  mcpServerIds: skill.mcpServerIds,
  mcpToolFilter: skill.mcpToolFilter,
  templateId: skill.templateId,
  tags: skill.tags,
  pinned: skill.pinned,
  isPublic: skill.isPublic,
  shareId: skill.shareId,
  version: skill.version,
  usageCount: skill.usageCount,
  lastUsedAt: skill.lastUsedAt,
  createdAt: skill.createdAt,
  updatedAt: skill.updatedAt,
};

async function selectSkillsWithLegacyFallback({
  where,
  limit,
  ordered,
}: {
  where?: SQL;
  limit?: number;
  ordered?: boolean;
}): Promise<Skill[]> {
  // Lecture HTTP isolée sans pool TCP persistant.
  const database = getHttpDb();
  const buildQuery = (columns?: typeof SKILL_LEGACY_COLUMNS) => {
    const base = (columns ? database.select(columns) : database.select())
      .from(skill)
      .where(where)
      .$dynamic();
    const sorted = ordered
      ? base.orderBy(desc(skill.pinned), desc(skill.updatedAt))
      : base;
    return limit ? sorted.limit(limit) : sorted;
  };
  try {
    return (await buildQuery()) as Skill[];
  } catch (error) {
    // Repli sur schéma pré-0123 si la colonne `isEnabled` manque encore.
    if (findSqlState(error) !== "42703") {
      throw error;
    }
    const rows = await buildQuery(SKILL_LEGACY_COLUMNS);
    return rows.map((row) => ({ ...row, isEnabled: true })) as Skill[];
  }
}

export async function getSkillsByUserId({ userId }: { userId: string }) {
  return selectSkillsWithLegacyFallback({
    where: eq(skill.userId, userId),
    ordered: true,
  });
}

// Skill installé depuis un modèle donné : sert à rendre l'installation d'un
// modèle idempotente (un seul skill par utilisateur et par slug de modèle).
export async function getSkillByTemplateId({
  userId,
  templateId,
}: {
  userId: string;
  templateId: string;
}) {
  const [result] = await selectSkillsWithLegacyFallback({
    where: and(eq(skill.userId, userId), eq(skill.templateId, templateId)),
    limit: 1,
  });
  return result ?? null;
}

export async function getSkillById({
  id,
  userId,
}: {
  id: string;
  userId?: string;
}) {
  // Lecture HTTP isolée sans pool TCP persistant.
  const database = getHttpDb();
  const conditions = [eq(skill.id, id)];
  if (userId) {
    conditions.push(eq(skill.userId, userId));
  }
  const [result] = await database
    .select()
    .from(skill)
    .where(and(...conditions));
  return result ?? null;
}

/**
 * Projection publique d'un Skill partagé : liste blanche stricte.
 *
 * Exclut volontairement `userId` (qui peut contenir un e-mail historique),
 * `mcpServerIds`, `mcpToolFilter`, `templateId`, `pinned`, `isEnabled`,
 * `usageCount` et `lastUsedAt`.
 */
export type PublicSkillDto = {
  color: string | null;
  createdAt: Date;
  description: string | null;
  icon: string | null;
  id: string;
  instructions: string;
  isPublic: boolean;
  name: string;
  parameters: Skill["parameters"];
  shareId: string | null;
  tags: Skill["tags"];
  tools: Skill["tools"];
  updatedAt: Date;
  version: string | null;
};

export function toPublicSkillDto(
  row: Partial<Skill> &
    Pick<
      Skill,
      "id" | "name" | "instructions" | "isPublic" | "createdAt" | "updatedAt"
    >
): PublicSkillDto {
  return {
    color: row.color ?? null,
    createdAt: row.createdAt,
    description: row.description ?? null,
    icon: row.icon ?? null,
    id: row.id,
    instructions: row.instructions,
    isPublic: row.isPublic,
    name: row.name,
    parameters: row.parameters ?? [],
    shareId: row.shareId ?? null,
    tags: row.tags ?? [],
    tools: row.tools ?? [],
    updatedAt: row.updatedAt,
    version: row.version ?? null,
  };
}

export async function getPublicSkillByShareId({
  shareId,
}: {
  shareId: string;
}): Promise<PublicSkillDto | null> {
  // Lecture HTTP isolée sans pool TCP persistant.
  const database = getHttpDb();
  const [result] = await database
    .select({
      color: skill.color,
      createdAt: skill.createdAt,
      description: skill.description,
      icon: skill.icon,
      id: skill.id,
      instructions: skill.instructions,
      isPublic: skill.isPublic,
      name: skill.name,
      parameters: skill.parameters,
      shareId: skill.shareId,
      tags: skill.tags,
      tools: skill.tools,
      updatedAt: skill.updatedAt,
      version: skill.version,
    })
    .from(skill)
    .where(and(eq(skill.shareId, shareId), eq(skill.isPublic, true)));
  return result ? toPublicSkillDto(result) : null;
}

type CreateSkillInput = {
  userId: string;
  name: string;
  description?: string;
  instructions: string;
  icon?: string;
  color?: string;
  tools?: string[];
  parameters?: Array<{
    name: string;
    description?: string;
    type?: string;
    required?: boolean;
    defaultValue?: string;
    enumValues?: string[];
  }>;
  pinned?: boolean;
  isEnabled?: boolean;
  isPublic?: boolean;
  tags?: string[];
  mcpServerIds?: string[];
  mcpToolFilter?: Record<string, string[] | null>;
  templateId?: string | null;
};

async function insertSkillWithDatabase(
  database: Awaited<ReturnType<typeof getDb>> | ReturnType<typeof getHttpDb>,
  data: CreateSkillInput
): Promise<Skill> {
  const baseValues = {
    color: data.color ?? "#6366f1",
    description: data.description ?? "",
    icon: data.icon ?? "sparkles",
    instructions: data.instructions,
    isPublic: data.isPublic ?? false,
    mcpServerIds: (data.mcpServerIds as any) ?? [],
    mcpToolFilter: (data.mcpToolFilter as any) ?? {},
    name: data.name,
    parameters: (data.parameters as any) ?? [],
    pinned: data.pinned ?? false,
    shareId: data.isPublic ? generateSkillShareId() : null,
    tags: data.tags ?? [],
    templateId: (data.templateId as any) ?? null,
    tools: (data.tools as any) ?? [],
    userId: data.userId,
  };
  try {
    const [created] = await database
      .insert(skill)
      .values({
        ...baseValues,
        isEnabled: data.isEnabled ?? true,
      })
      .returning();
    return created;
  } catch (error) {
    // Repli sur schéma pré-0123 si la colonne `isEnabled` manque encore.
    if (findSqlState(error) !== "42703") {
      throw error;
    }
    const [created] = await (database as ReturnType<typeof getHttpDb>)
      .insert(skill)
      .values(baseValues)
      .returning(SKILL_LEGACY_COLUMNS);
    return {
      ...created,
      isEnabled: data.isEnabled ?? true,
    } as Skill;
  }
}

export async function createSkill(data: CreateSkillInput) {
  try {
    const database = await getDb();
    return await insertSkillWithDatabase(database, data);
  } catch (error) {
    // En cas d'erreur de transport/pool TCP sans SQLSTATE PostgreSQL,
    // repli sur le client HTTP sans état (aligné sur les lectures Skill).
    if (findSqlState(error) !== null) {
      throw error;
    }
    return await insertSkillWithDatabase(getHttpDb(), data);
  }
}

const SKILL_SNAPSHOT_FIELDS = [
  "name",
  "description",
  "instructions",
  "icon",
  "color",
  "tools",
  "parameters",
  "mcpServerIds",
  "mcpToolFilter",
] as const;

function skillSnapshotChanged(
  current: Skill,
  data: Record<string, unknown>
): boolean {
  return SKILL_SNAPSHOT_FIELDS.some((field) => {
    const next = data[field];
    if (next === undefined) {
      return false;
    }
    const prev = (current as any)[field];
    return JSON.stringify(prev ?? null) !== JSON.stringify(next ?? null);
  });
}

export async function updateSkill({
  id,
  userId,
  data,
}: {
  id: string;
  userId: string;
  data: Partial<{
    name: string;
    description: string;
    instructions: string;
    icon: string;
    color: string;
    tools: string[];
    parameters: any[];
    pinned: boolean;
    isEnabled: boolean;
    isPublic: boolean;
    shareId: string | null;
    tags: string[];
    mcpServerIds: string[];
    mcpToolFilter: Record<string, string[] | null>;
    version: string;
    usageCount: number;
    lastUsedAt: Date | string | null;
    templateId: string | null;
  }>;
}) {
  const database = await getDb();
  const clean: any = { ...data };
  if (clean.lastUsedAt && typeof clean.lastUsedAt === "string") {
    clean.lastUsedAt = new Date(clean.lastUsedAt);
  }

  // Snapshot de la version courante si le contenu éditable change
  const current = await getSkillById({ id, userId });
  if (current && skillSnapshotChanged(current, clean)) {
    await database.insert(skillVersion).values({
      color: current.color ?? "#6366f1",
      description: current.description ?? "",
      icon: current.icon ?? "sparkles",
      instructions: current.instructions ?? "",
      mcpServerIds: (current.mcpServerIds as any) ?? [],
      mcpToolFilter: (current.mcpToolFilter as any) ?? {},
      name: current.name,
      parameters: (current.parameters as any) ?? [],
      skillId: current.id,
      tags: current.tags ?? [],
      tools: (current.tools as any) ?? [],
      userId,
      versionLabel: current.version ?? "v1",
    });
    if (!clean.version) {
      const match = /^v(\d+)$/.exec(current.version ?? "v1");
      const nextNumber = match ? Number(match[1]) + 1 : 1;
      clean.version = `v${nextNumber}`;
    }
  }

  const [updated] = await database
    .update(skill)
    .set({
      ...clean,
      updatedAt: new Date(),
    })
    .where(and(eq(skill.id, id), eq(skill.userId, userId)))
    .returning();
  return updated ?? null;
}

export async function getSkillVersions({
  skillId,
  userId,
}: {
  skillId: string;
  userId: string;
}) {
  const database = await getDb();
  const owns = await getSkillById({ id: skillId, userId });
  if (!owns) {
    return [];
  }
  return database
    .select()
    .from(skillVersion)
    .where(eq(skillVersion.skillId, skillId))
    .orderBy(desc(skillVersion.createdAt));
}

export async function restoreSkillVersion({
  versionId,
  userId,
}: {
  versionId: string;
  userId: string;
}) {
  const database = await getDb();
  const [version] = await database
    .select()
    .from(skillVersion)
    .where(
      and(eq(skillVersion.id, versionId), eq(skillVersion.userId, userId))
    );
  if (!version) {
    return null;
  }
  return updateSkill({
    data: {
      color: version.color ?? "#6366f1",
      description: version.description ?? "",
      icon: version.icon ?? "sparkles",
      instructions: version.instructions ?? "",
      mcpServerIds: (version.mcpServerIds as string[]) ?? [],
      mcpToolFilter:
        (version.mcpToolFilter as Record<string, string[] | null>) ?? {},
      name: version.name,
      parameters: (version.parameters as any[]) ?? [],
      tags: version.tags ?? [],
      tools: (version.tools as string[]) ?? [],
    },
    id: version.skillId,
    userId,
  });
}

export async function trackSkillUsage({
  skillId,
  userId,
}: {
  skillId: string;
  userId: string;
}) {
  const database = await getDb();
  const now = new Date();
  await database.transaction(async (tx) => {
    await tx
      .insert(skillUsage)
      .values({
        invocationCount: 1,
        lastInvokedAt: now,
        skillId,
        userId,
      })
      .onConflictDoUpdate({
        set: {
          invocationCount: sql`COALESCE(${skillUsage.invocationCount}, 0) + 1`,
          lastInvokedAt: now,
        },
        target: [skillUsage.skillId, skillUsage.userId],
      });
    await tx
      .update(skill)
      .set({ lastUsedAt: now })
      .where(eq(skill.id, skillId));
  });
}

export async function deleteSkill({
  id,
  userId,
}: {
  id: string;
  userId: string;
}) {
  const database = await getDb();
  const [deleted] = await database
    .delete(skill)
    .where(and(eq(skill.id, id), eq(skill.userId, userId)))
    .returning();
  return deleted ?? null;
}

//
// Rotation du lien public par l'auteur : un lien partagé ne doit jamais être
// permanent. Sans cette action, le seul moyen de « révoquer » un partage était
// de rendre le Skill privé — ce qui supprimait aussi tout le partage.
//
export async function regenerateSkillShareId({
  id,
  userId,
}: {
  id: string;
  userId: string;
}) {
  const database = await getDb();
  const [updated] = await database
    .update(skill)
    .set({
      shareId: generateSkillShareId(),
      updatedAt: new Date(),
    })
    .where(and(eq(skill.id, id), eq(skill.userId, userId)))
    .returning();
  return updated ?? null;
}

async function runSetSkillEnabled(
  database: Awaited<ReturnType<typeof getDb>> | ReturnType<typeof getHttpDb>,
  {
    id,
    isEnabled,
    userId,
  }: {
    id: string;
    isEnabled: boolean;
    userId: string;
  }
) {
  try {
    const [updated] = await database
      .update(skill)
      .set({
        isEnabled,
        updatedAt: new Date(),
      })
      .where(and(eq(skill.id, id), eq(skill.userId, userId)))
      .returning();
    return updated ?? null;
  } catch (error) {
    // Repli sur schéma pré-0123 si la colonne `isEnabled` manque encore.
    if (findSqlState(error) !== "42703") {
      throw error;
    }
    const existing = await getSkillById({ id, userId });
    return existing ? { ...existing, isEnabled } : null;
  }
}

export async function setSkillEnabled({
  id,
  isEnabled,
  userId,
}: {
  id: string;
  isEnabled: boolean;
  userId: string;
}) {
  try {
    const database = await getDb();
    return await runSetSkillEnabled(database, { id, isEnabled, userId });
  } catch (error) {
    if (findSqlState(error) !== null) {
      throw error;
    }
    return await runSetSkillEnabled(getHttpDb(), { id, isEnabled, userId });
  }
}

export async function togglePinSkill({
  id,
  userId,
}: {
  id: string;
  userId: string;
}) {
  const database = await getDb();
  const existing = await getSkillById({ id, userId });
  if (!existing) {
    return null;
  }

  const [updated] = await database
    .update(skill)
    .set({
      pinned: !existing.pinned,
      updatedAt: new Date(),
    })
    .where(and(eq(skill.id, id), eq(skill.userId, userId)))
    .returning();
  return updated ?? null;
}

export async function duplicateSkill({
  id,
  userId,
}: {
  id: string;
  userId: string;
}) {
  const original = await getSkillById({ id, userId });
  if (!original) {
    return null;
  }

  return createSkill({
    color: original.color ?? "#6366f1",
    description: original.description ?? "",
    icon: original.icon ?? "sparkles",
    instructions: original.instructions,
    isPublic: false,
    name: `${original.name} (Copie)`,
    parameters: (original.parameters as any[]) ?? [],
    pinned: false,
    tags: original.tags ?? [],
    tools: (original.tools as string[]) ?? [],
    userId,
  });
}
