import "server-only";

import { and, asc, desc, eq, inArray, lt, lte, or, sql } from "drizzle-orm";
import {
  type AgentOccurrenceRecord,
  type AgentScheduleRecord,
  OCCURRENCE_LEASE_MS,
} from "@/lib/agent/db-schema";
import { dbReady } from "@/lib/db/queries";
import {
  agentSchedule,
  agentScheduleOccurrence,
  agentScheduleVersion,
  agentUserInputRequest,
  approvalRequest,
} from "@/lib/db/schema";
import { ChatbotError } from "@/lib/errors";

export async function ensureOccurrence(params: {
  dueAt: Date;
  scheduleId: string;
}): Promise<AgentOccurrenceRecord | null> {
  try {
    const db = await dbReady();
    const inserted = await db
      .insert(agentScheduleOccurrence)
      .values({
        dueAt: params.dueAt,
        scheduleId: params.scheduleId,
        scheduleVersionId: sql`(SELECT "id" FROM "AgentScheduleVersion" WHERE "scheduleId" = ${params.scheduleId} ORDER BY "revision" DESC LIMIT 1)`,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted[0]) {
      return inserted[0];
    }
    const [existing] = await db
      .select()
      .from(agentScheduleOccurrence)
      .where(
        and(
          eq(agentScheduleOccurrence.scheduleId, params.scheduleId),
          eq(agentScheduleOccurrence.dueAt, params.dueAt)
        )
      )
      .limit(1);
    return existing ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function listDueSchedules(params: {
  limit?: number;
  now: Date;
}): Promise<AgentScheduleRecord[]> {
  try {
    const db = await dbReady();
    return await db
      .select()
      .from(agentSchedule)
      .where(
        and(
          eq(agentSchedule.status, "active"),
          sql`${agentSchedule.deletedAt} IS NULL`,
          lte(agentSchedule.nextDueAt, params.now)
        )
      )
      .orderBy(asc(agentSchedule.nextDueAt))
      .limit(params.limit ?? 20);
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Réservation atomique : UPDATE conditionnel ... RETURNING. Si aucun worker
// ne détient l'occurrence (pending, ou lease expirée), elle est réclamée ;
// le second worker concurrent obtient zéro ligne. Chaque claim incrémente
// `attempt` : le compteur de tentatives est donc porté par la base et borne
// les reprises après échec (SCHEDULE_MAX_ATTEMPTS).
export async function claimOccurrence(params: {
  now: Date;
  occurrenceId: string;
  workerId: string;
}): Promise<AgentOccurrenceRecord | null> {
  try {
    const db = await dbReady();
    const rows = await db
      .update(agentScheduleOccurrence)
      .set({
        attempt: sql`${agentScheduleOccurrence.attempt} + 1`,
        claimedAt: params.now,
        claimedBy: params.workerId,
        leaseUntil: new Date(params.now.getTime() + OCCURRENCE_LEASE_MS),
        status: "claimed",
      })
      .where(
        and(
          eq(agentScheduleOccurrence.id, params.occurrenceId),
          // Comparaison de date via lt() : un fragment sql`${col} < ${date}`
          // passe l'objet Date brut au driver (sans mapping Drizzle) et échoue
          // avec TypeError "Received an instance of Date".
          or(
            eq(agentScheduleOccurrence.status, "pending"),
            and(
              eq(agentScheduleOccurrence.status, "claimed"),
              lt(agentScheduleOccurrence.leaseUntil, params.now)
            ),
            and(
              eq(agentScheduleOccurrence.status, "running"),
              lt(agentScheduleOccurrence.leaseUntil, params.now)
            )
          )
        )
      )
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function startOccurrence(params: {
  id: string;
  now: Date;
  runId: string;
  workerId?: string | null;
}): Promise<void> {
  try {
    const db = await dbReady();
    await db
      .update(agentScheduleOccurrence)
      .set({
        leaseUntil: new Date(params.now.getTime() + OCCURRENCE_LEASE_MS),
        runId: params.runId,
        status: "running",
      })
      .where(
        and(
          eq(agentScheduleOccurrence.id, params.id),
          ...(params.workerId
            ? [eq(agentScheduleOccurrence.claimedBy, params.workerId)]
            : [])
        )
      );
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function waitOccurrence(params: {
  id: string;
  runId: string;
  workerId?: string | null;
}): Promise<void> {
  const db = await dbReady();
  await db
    .update(agentScheduleOccurrence)
    .set({
      leaseUntil: null,
      runId: params.runId,
      status: "waiting",
    })
    .where(
      and(
        eq(agentScheduleOccurrence.id, params.id),
        ...(params.workerId
          ? [eq(agentScheduleOccurrence.claimedBy, params.workerId)]
          : [])
      )
    );
}

export async function listWaitingOccurrences(params: {
  limit?: number;
}): Promise<AgentOccurrenceRecord[]> {
  const db = await dbReady();
  return db
    .select()
    .from(agentScheduleOccurrence)
    .where(eq(agentScheduleOccurrence.status, "waiting"))
    .orderBy(asc(agentScheduleOccurrence.claimedAt))
    .limit(params.limit ?? 50);
}

export async function getWaitingRequestExpiry(params: {
  kind: "approval" | "user";
  runId: string;
}): Promise<Date | null> {
  const db = await dbReady();
  if (params.kind === "approval") {
    const [request] = await db
      .select({
        expiresAt: approvalRequest.expiresAt,
        status: approvalRequest.status,
      })
      .from(approvalRequest)
      .where(eq(approvalRequest.runId, params.runId))
      .orderBy(desc(approvalRequest.createdAt))
      .limit(1);
    return request && ["pending", "expired"].includes(request.status)
      ? request.expiresAt
      : null;
  }
  const [request] = await db
    .select({
      expiresAt: agentUserInputRequest.expiresAt,
      status: agentUserInputRequest.status,
    })
    .from(agentUserInputRequest)
    .where(eq(agentUserInputRequest.runId, params.runId))
    .orderBy(desc(agentUserInputRequest.createdAt))
    .limit(1);
  return request && ["pending", "expired"].includes(request.status)
    ? request.expiresAt
    : null;
}

export async function getScheduleVersionById(params: {
  id: string;
  scheduleId: string;
}) {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(agentScheduleVersion)
    .where(
      and(
        eq(agentScheduleVersion.id, params.id),
        eq(agentScheduleVersion.scheduleId, params.scheduleId)
      )
    )
    .limit(1);
  return row ?? null;
}

export async function listScheduleVersions(params: {
  scheduleId: string;
  limit?: number;
}) {
  const db = await dbReady();
  const query = db
    .select()
    .from(agentScheduleVersion)
    .where(eq(agentScheduleVersion.scheduleId, params.scheduleId))
    .orderBy(desc(agentScheduleVersion.revision));
  return params.limit === undefined ? query : query.limit(params.limit);
}

export async function finishOccurrence(params: {
  id: string;
  now: Date;
  status: "completed" | "failed" | "skipped";
  workerId?: string | null;
}): Promise<void> {
  try {
    const db = await dbReady();
    await db
      .update(agentScheduleOccurrence)
      .set({ finishedAt: params.now, status: params.status })
      .where(
        and(
          eq(agentScheduleOccurrence.id, params.id),
          ...(params.workerId
            ? [eq(agentScheduleOccurrence.claimedBy, params.workerId)]
            : [])
        )
      );
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Occurrences dont la lease a expiré pendant une exécution (crash worker) :
// reprise possible par n'importe quel worker — mais une occurrence déjà liée
// à un run ne crée jamais un second run (le run existant est avancé).
export async function listExpiredLeaseOccurrences(params: {
  limit?: number;
  now: Date;
}): Promise<AgentOccurrenceRecord[]> {
  try {
    const db = await dbReady();
    return await db
      .select()
      .from(agentScheduleOccurrence)
      .where(
        and(
          inArray(agentScheduleOccurrence.status, ["claimed", "running"]),
          lt(agentScheduleOccurrence.leaseUntil, params.now)
        )
      )
      .limit(params.limit ?? 20);
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Occurrence liée à un run : sert à la fois au résolveur de notifications
// (le run vient-il d'une tâche planifiée ?) et à la reprise après crash
// (retrouver l'occurrence mère d'un run interrompu).
export async function getOccurrenceByRunId(params: {
  runId: string;
}): Promise<AgentOccurrenceRecord | null> {
  try {
    const db = await dbReady();
    const [row] = await db
      .select()
      .from(agentScheduleOccurrence)
      .where(eq(agentScheduleOccurrence.runId, params.runId))
      .orderBy(desc(agentScheduleOccurrence.dueAt))
      .limit(1);
    return row ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Retour d'une occurrence réclamée sans run vers l'état pending : après un
// crash entre claim et création du run, elle redevient éligible au tick
// suivant au lieu d'être perdue (ni doublonnée : la clé unique tient).
export async function resetOccurrenceToPending(params: {
  id: string;
}): Promise<void> {
  try {
    const db = await dbReady();
    await db
      .update(agentScheduleOccurrence)
      .set({
        claimedAt: null,
        claimedBy: null,
        leaseUntil: null,
        status: "pending",
      })
      .where(eq(agentScheduleOccurrence.id, params.id));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// One-shot terminé : la tâche n'a plus d'échéance future. Passage en paused
// (et non deleted) : l'historique reste visible dans l'interface et le run
// produit reste rattachable. listDueSchedules filtre sur status active, donc
// le schedule ne sera plus repris par les ticks — plus jamais de repoll d'une
// échéance passée.
export async function deactivateScheduleAfterRun(params: {
  id: string;
  lastRunAt: Date;
  expectedRevision?: number;
}): Promise<void> {
  try {
    const db = await dbReady();
    await db
      .update(agentSchedule)
      .set({ lastRunAt: params.lastRunAt, status: "paused" })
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

// Lecture par id (sans filtre utilisateur) : usage serveur uniquement —
// reprise après crash, diagnostics du scheduler.
export async function getOccurrenceById(params: {
  id: string;
}): Promise<AgentOccurrenceRecord | null> {
  try {
    const db = await dbReady();
    const [row] = await db
      .select()
      .from(agentScheduleOccurrence)
      .where(eq(agentScheduleOccurrence.id, params.id))
      .limit(1);
    return row ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function listOccurrencesByScheduleId(params: {
  limit?: number;
  scheduleId: string;
}): Promise<AgentOccurrenceRecord[]> {
  try {
    const db = await dbReady();
    return await db
      .select()
      .from(agentScheduleOccurrence)
      .where(eq(agentScheduleOccurrence.scheduleId, params.scheduleId))
      .orderBy(desc(agentScheduleOccurrence.dueAt))
      .limit(params.limit ?? 50);
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// ---------------------------------------------------------------------------
// ApprovalRequest
// ---------------------------------------------------------------------------
