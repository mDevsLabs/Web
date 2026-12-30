import "server-only";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import { ChatbotError } from "@/lib/errors";
import { sanitizePublicOwnerId } from "@/lib/projects/owner-display";
import {
  checkInviteUsability,
  normalizeInviteRole,
  normalizeProjectRole,
  type ProjectInviteRole,
  type ProjectRole,
} from "@/lib/projects/permissions";
import { project, projectInvite, projectMember } from "../../schema";
import { dbReady } from "../connection";

// Membres d'un projet (l'appelant a vérifié l'accès).
export async function getProjectMembers({ projectId }: { projectId: string }) {
  try {
    const db = await dbReady();
    return await db
      .select()
      .from(projectMember)
      .where(eq(projectMember.projectId, projectId))
      .orderBy(desc(projectMember.joinedAt));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export type ProjectMemberProfile = {
  displayName: string;
  id: string;
  joinedAt: Date;
  role: ProjectRole;
  userId: string;
  username: string | null;
};

/**
 * Membres enrichis avec leur nom public (`@username` ou identifiant masqué —
 * jamais l'adresse e-mail brute). Une seule requête SQL avec jointure gauche.
 */
export async function getProjectMembersWithProfiles({
  projectId,
}: {
  projectId: string;
}): Promise<ProjectMemberProfile[]> {
  try {
    const db = await dbReady();
    const res = await db.execute(sql`
      SELECT pm."id"::text AS "id",
             pm."userId"::text AS "userId",
             pm."role"::text AS "role",
             pm."joinedAt" AS "joinedAt",
             u."username"::text AS "username"
      FROM "ProjectMember" pm
      LEFT JOIN users u ON u."id"::text = pm."userId"::text
      WHERE pm."projectId" = ${projectId}::uuid
      ORDER BY pm."joinedAt" DESC
    `);
    const rows =
      (res as unknown as { rows?: Record<string, unknown>[] }).rows ??
      (res as unknown as Record<string, unknown>[]) ??
      [];
    return rows.map((row) => {
      const rawUserId = String(row.userId ?? "");
      const username =
        typeof row.username === "string" && row.username.trim().length > 0
          ? row.username.trim()
          : null;
      return {
        displayName: username
          ? `@${username}`
          : sanitizePublicOwnerId(rawUserId),
        id: String(row.id ?? rawUserId),
        joinedAt:
          row.joinedAt instanceof Date
            ? row.joinedAt
            : new Date(String(row.joinedAt ?? Date.now())),
        role: normalizeProjectRole(String(row.role ?? "editor")) ?? "editor",
        userId: rawUserId,
        username,
      };
    });
  } catch {
    const fallback = await getProjectMembers({ projectId }).catch(() => []);
    return fallback.map((m) => ({
      displayName: sanitizePublicOwnerId(m.userId),
      id: m.id,
      joinedAt: m.joinedAt,
      role: normalizeProjectRole(m.role) ?? "editor",
      userId: m.userId,
      username: null,
    }));
  }
}

export async function getProjectOwnerProfile({
  ownerId,
}: {
  ownerId: string;
}): Promise<{ displayName: string; userId: string; username: string | null }> {
  try {
    const db = await dbReady();
    const res = await db.execute(sql`
      SELECT u."id"::text AS "id", u."username"::text AS "username"
      FROM users u
      WHERE u."id"::text = ${ownerId}::text
      LIMIT 1
    `);
    const row =
      (res as unknown as { rows?: Record<string, unknown>[] }).rows?.[0] ??
      (res as unknown as Record<string, unknown>[])?.[0];
    const username =
      row && typeof row.username === "string" && row.username.trim().length > 0
        ? row.username.trim()
        : null;
    return {
      displayName: username ? `@${username}` : sanitizePublicOwnerId(ownerId),
      userId: ownerId,
      username,
    };
  } catch {
    return {
      displayName: sanitizePublicOwnerId(ownerId),
      userId: ownerId,
      username: null,
    };
  }
}

/**
 * Résout un compte mAI par adresse e-mail exacte ou `@pseudo` (insensible à la
 * casse) pour l'invitation directe dans un projet. Retourne l'ID canonique
 * `users.id` sans jamais exposer l'e-mail dans la réponse publique.
 */
export async function findUserByEmailOrUsername(
  rawIdentifier: string
): Promise<{
  displayName: string;
  id: string;
  username: string | null;
} | null> {
  const cleaned = rawIdentifier.trim().replace(/^@+/, "").toLowerCase();
  if (cleaned.length < 2 || cleaned.length > 254) {
    return null;
  }
  try {
    const db = await dbReady();
    const res = await db.execute(sql`
      SELECT u."id"::text AS "id", u."username"::text AS "username"
      FROM users u
      WHERE lower(u."email") = ${cleaned}
         OR lower(u."username") = ${cleaned}
      LIMIT 1
    `);
    const row =
      (res as unknown as { rows?: Record<string, unknown>[] }).rows?.[0] ??
      (res as unknown as Record<string, unknown>[])?.[0];
    if (!row || typeof row.id !== "string" || !row.id) {
      return null;
    }
    const username =
      typeof row.username === "string" && row.username.trim().length > 0
        ? row.username.trim()
        : null;
    return {
      displayName: username ? `@${username}` : sanitizePublicOwnerId(row.id),
      id: row.id,
      username,
    };
  } catch {
    return null;
  }
}

export async function upsertProjectMemberDirect({
  invitedBy,
  projectId,
  role,
  userId,
}: {
  invitedBy: string;
  projectId: string;
  role: ProjectInviteRole;
  userId: string;
}) {
  try {
    const db = await dbReady();
    const [existing] = await db
      .select()
      .from(projectMember)
      .where(
        and(
          eq(projectMember.projectId, projectId),
          eq(projectMember.userId, userId)
        )
      )
      .limit(1);
    if (existing) {
      const [updated] = await db
        .update(projectMember)
        .set({ role })
        .where(eq(projectMember.id, existing.id))
        .returning();
      return { alreadyMember: true as const, member: updated ?? existing };
    }
    const [created] = await db
      .insert(projectMember)
      .values({
        invitedBy,
        projectId,
        role,
        userId,
      })
      .returning();
    return { alreadyMember: false as const, member: created };
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function updateProjectMemberRole({
  memberUserId,
  projectId,
  role,
}: {
  memberUserId: string;
  projectId: string;
  role: ProjectInviteRole;
}) {
  try {
    const db = await dbReady();
    const [updated] = await db
      .update(projectMember)
      .set({ role })
      .where(
        and(
          eq(projectMember.projectId, projectId),
          eq(projectMember.userId, memberUserId)
        )
      )
      .returning();
    return updated ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function countProjectMembers({
  projectId,
}: {
  projectId: string;
}) {
  try {
    const db = await dbReady();
    const [result] = await db
      .select({ value: count() })
      .from(projectMember)
      .where(eq(projectMember.projectId, projectId));
    return result?.value ?? 0;
  } catch {
    return 0;
  }
}

// Invitation active d'un projet (index unique partiel : au plus une ligne).
export async function getActiveProjectInvite({
  projectId,
}: {
  projectId: string;
}) {
  try {
    const db = await dbReady();
    const [invite] = await db
      .select()
      .from(projectInvite)
      .where(
        and(
          eq(projectInvite.projectId, projectId),
          isNull(projectInvite.revokedAt)
        )
      )
      .orderBy(desc(projectInvite.createdAt))
      .limit(1);
    return invite ?? null;
  } catch {
    return null;
  }
}

export async function getProjectInviteByCode({ code }: { code: string }) {
  try {
    const db = await dbReady();
    const [invite] = await db
      .select()
      .from(projectInvite)
      .where(eq(projectInvite.code, code))
      .limit(1);
    return invite ?? null;
  } catch {
    return null;
  }
}

export async function createProjectInvite({
  projectId,
  createdBy,
  maxUses = null,
  expiresAt = null,
  role = "editor",
}: {
  projectId: string;
  createdBy: string;
  maxUses?: number | null;
  expiresAt?: Date | null;
  role?: ProjectInviteRole;
}) {
  const db = await dbReady();
  const { nanoid } = await import("nanoid");
  const code = nanoid(24);
  const [invite] = await db
    .insert(projectInvite)
    .values({ code, createdBy, expiresAt, maxUses, projectId, role })
    .returning();
  return invite;
}

// Révoque l'invitation active d'un projet. Idempotent : renvoie true même si
// aucune invitation n'est active.
export async function revokeProjectInvites({
  projectId,
}: {
  projectId: string;
}) {
  try {
    const db = await dbReady();
    const revoked = await db
      .update(projectInvite)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(projectInvite.projectId, projectId),
          isNull(projectInvite.revokedAt)
        )
      )
      .returning();
    return revoked.length > 0;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function deleteProjectMember({
  projectId,
  userId: memberUserId,
}: {
  projectId: string;
  userId: string;
}) {
  try {
    const db = await dbReady();
    const removed = await db
      .delete(projectMember)
      .where(
        and(
          eq(projectMember.projectId, projectId),
          eq(projectMember.userId, memberUserId)
        )
      )
      .returning();
    return removed.length > 0;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

/**
 * Lecture interne du projet pour le parcours d'adhésion par invitation.
 */
export async function getProjectForInviteJoin({ id }: { id: string }) {
  try {
    const db = await dbReady();
    const [p] = await db
      .select({
        id: project.id,
        name: project.name,
        userId: project.userId,
      })
      .from(project)
      .where(eq(project.id, id))
      .limit(1);
    return p ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Rejoindre un projet via une invitation : atomique.
export async function joinProjectWithInvite({
  invite,
  userId,
  invitedBy,
}: {
  invite: typeof projectInvite.$inferSelect;
  userId: string;
  invitedBy: string;
}) {
  const db = await dbReady();
  try {
    return await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(projectInvite)
        .where(eq(projectInvite.id, invite.id))
        .for("update");
      if (!locked) {
        return {
          alreadyMember: false as const,
          member: null,
          ok: false as const,
          reason: "revoked" as const,
        };
      }
      const usable = checkInviteUsability(locked);
      if (!usable.ok) {
        return {
          alreadyMember: false as const,
          member: null,
          ok: false as const,
          reason: usable.reason,
        };
      }

      const [target] = await tx
        .select({ id: project.id })
        .from(project)
        .where(eq(project.id, locked.projectId))
        .limit(1);
      if (!target) {
        return {
          alreadyMember: false as const,
          member: null,
          ok: false as const,
          reason: "project_missing" as const,
        };
      }

      const grantedRole = normalizeInviteRole(locked.role);
      const [member] = await tx
        .insert(projectMember)
        .values({
          invitedBy,
          projectId: locked.projectId,
          role: grantedRole,
          userId,
        })
        .onConflictDoNothing({
          target: [projectMember.projectId, projectMember.userId],
        })
        .returning();
      if (!member) {
        return {
          alreadyMember: true as const,
          member: null,
          ok: true as const,
        };
      }
      await tx
        .update(projectInvite)
        .set({ useCount: sql`${projectInvite.useCount} + 1` })
        .where(eq(projectInvite.id, locked.id));
      return { alreadyMember: false as const, member, ok: true as const };
    });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}
