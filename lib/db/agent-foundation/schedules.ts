import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";
import type { ScheduleRule } from "@/lib/agent/contracts";
import type { AgentScheduleRecord } from "@/lib/agent/db-schema";
import { dbReady } from "@/lib/db/queries";
import { agentSchedule, agentScheduleVersion } from "@/lib/db/schema";
import { ChatbotError } from "@/lib/errors";

// ---------------------------------------------------------------------------
// AgentSchedule
// ---------------------------------------------------------------------------

export async function createAgentSchedule(params: {
  agentId: string | null;
  config: AgentScheduleRecord["config"];
  instructions: string;
  modelId: string;
  nextDueAt: Date;
  projectId: string | null;
  rule: ScheduleRule;
  timezone: string;
  title: string;
  userId: string;
}): Promise<AgentScheduleRecord> {
  try {
    const db = await dbReady();
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(agentSchedule)
        .values({
          agentId: params.agentId,
          config: params.config,
          instructions: params.instructions,
          modelId: params.modelId,
          nextDueAt: params.nextDueAt,
          projectId: params.projectId,
          rule: params.rule,
          timezone: params.timezone,
          title: params.title,
          userId: params.userId,
        })
        .returning();
      await tx.insert(agentScheduleVersion).values({
        revision: row.revision,
        scheduleId: row.id,
        snapshot: row,
        userId: row.userId,
      });
      return row;
    });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getAgentScheduleById(params: {
  id: string;
  userId: string;
}): Promise<AgentScheduleRecord | null> {
  try {
    const db = await dbReady();
    const [row] = await db
      .select()
      .from(agentSchedule)
      .where(
        and(
          eq(agentSchedule.id, params.id),
          eq(agentSchedule.userId, params.userId)
        )
      )
      .limit(1);
    return row ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getAgentScheduleForScheduler(
  id: string
): Promise<AgentScheduleRecord | null> {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(agentSchedule)
    .where(eq(agentSchedule.id, id))
    .limit(1);
  return row ?? null;
}

export async function listAgentSchedules(params: {
  includeDeleted?: boolean;
  userId: string;
}): Promise<AgentScheduleRecord[]> {
  try {
    const db = await dbReady();
    const conditions = [eq(agentSchedule.userId, params.userId)];
    if (!params.includeDeleted) {
      conditions.push(sql`${agentSchedule.deletedAt} IS NULL`);
    }
    return await db
      .select()
      .from(agentSchedule)
      .where(and(...conditions))
      .orderBy(desc(agentSchedule.createdAt));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Mutation protégée par révision optimiste : renvoie false si la ligne a
// changé depuis la lecture du client (ou a été supprimée logiquement).
export async function mutateAgentSchedule(params: {
  expectedRevision: number;
  id: string;
  mutation:
    | { action: "delete" }
    | { action: "pause" }
    | {
        action: "update";
        patch: Partial<
          Pick<
            AgentScheduleRecord,
            | "instructions"
            | "modelId"
            | "nextDueAt"
            | "projectId"
            | "rule"
            | "timezone"
            | "title"
          >
        > &
          Partial<AgentScheduleRecord["config"]>;
      }
    | { action: "resume" };
  userId: string;
}): Promise<boolean> {
  try {
    const db = await dbReady();
    return await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(agentSchedule)
        .where(
          and(
            eq(agentSchedule.id, params.id),
            eq(agentSchedule.userId, params.userId),
            eq(agentSchedule.revision, params.expectedRevision),
            sql`${agentSchedule.deletedAt} IS NULL`
          )
        )
        .limit(1);
      if (!current) return false;
      const set: Record<string, unknown> = {
        revision: sql`${agentSchedule.revision} + 1`,
        updatedAt: new Date(),
      };
      if (params.mutation.action === "delete") {
        set.deletedAt = new Date();
        set.status = "deleted";
      } else if (params.mutation.action === "pause") {
        set.status = "paused";
      } else if (params.mutation.action === "resume") {
        set.status = "active";
      } else {
        const { autonomy, enabledCategories, reasoningLevel, ...columns } =
          params.mutation.patch;
        Object.assign(set, columns);
        if (
          autonomy !== undefined ||
          enabledCategories !== undefined ||
          reasoningLevel !== undefined
        ) {
          set.config = {
            ...current.config,
            ...(autonomy === undefined ? {} : { autonomy }),
            ...(enabledCategories === undefined ? {} : { enabledCategories }),
            ...(reasoningLevel === undefined ? {} : { reasoningLevel }),
          };
        }
      }
      const [updated] = await tx
        .update(agentSchedule)
        .set(set)
        .where(
          and(
            eq(agentSchedule.id, params.id),
            eq(agentSchedule.userId, params.userId),
            eq(agentSchedule.revision, params.expectedRevision),
            sql`${agentSchedule.deletedAt} IS NULL`
          )
        )
        .returning();
      if (!updated) return false;
      await tx.insert(agentScheduleVersion).values({
        revision: updated.revision,
        scheduleId: updated.id,
        snapshot: updated,
        userId: updated.userId,
      });
      return true;
    });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function setAgentScheduleError(params: {
  id: string;
  lastError: string | null;
  expectedRevision?: number;
}): Promise<void> {
  try {
    const db = await dbReady();
    await db
      .update(agentSchedule)
      .set({
        lastError: params.lastError,
        ...(params.lastError === null ? {} : { status: "paused" as const }),
      })
      .where(
        and(
          eq(agentSchedule.id, params.id),
          ...(params.expectedRevision === undefined
            ? []
            : [eq(agentSchedule.revision, params.expectedRevision)])
        )
      );
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function recordScheduleRun(params: {
  id: string;
  lastRunAt: Date;
  nextDueAt: Date;
  expectedRevision?: number;
}): Promise<void> {
  try {
    const db = await dbReady();
    await db
      .update(agentSchedule)
      .set({ lastRunAt: params.lastRunAt, nextDueAt: params.nextDueAt })
      .where(
        and(
          eq(agentSchedule.id, params.id),
          ...(params.expectedRevision === undefined
            ? []
            : [eq(agentSchedule.revision, params.expectedRevision)])
        )
      );
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// ---------------------------------------------------------------------------
// AgentScheduleOccurrence — réservation atomique et historique
// ---------------------------------------------------------------------------

// Crée l'occurrence si absente (idempotence par UNIQUE(scheduleId, dueAt)) et
// renvoie toujours la ligne existante ou nouvellement créée.
