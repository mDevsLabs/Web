import "server-only";

import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import {
  type AgentRunCheckpoint,
  type AgentRunInstructionRecord,
  type ApprovalRequestRecord,
  canonicalParamsKey,
} from "@/lib/agent/db-schema";
import type { AgentRunStatus } from "@/lib/agent/types";
import { dbReady } from "@/lib/db/queries";
import {
  agentRun,
  agentRunInstruction,
  approvalRequest,
} from "@/lib/db/schema";
import { ChatbotError } from "@/lib/errors";

export async function createApprovalRequest(params: {
  executionOwner?: string | null;
  expiresAt: Date;
  params: Record<string, unknown>;
  paramsHash: string;
  runId: string;
  stepId?: string | null;
  toolCallId: string;
  toolExecutionId?: string | null;
  toolId: string;
}): Promise<ApprovalRequestRecord> {
  try {
    const db = await dbReady();
    if (params.executionOwner) {
      const [run] = await db
        .select({ owner: agentRun.executionOwner })
        .from(agentRun)
        .where(eq(agentRun.id, params.runId))
        .limit(1);
      if (!run || run.owner !== params.executionOwner) {
        throw new Error("lease_agent_invalid");
      }
    }
    const [row] = await db
      .insert(approvalRequest)
      .values({
        expiresAt: params.expiresAt,
        params: params.params,
        paramsHash: params.paramsHash,
        runId: params.runId,
        stepId: params.stepId ?? null,
        toolCallId: params.toolCallId,
        toolExecutionId: params.toolExecutionId ?? null,
        toolId: params.toolId,
      })
      .returning();
    return row;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function renewApprovalRequest(params: {
  executionOwner?: string | null;
  expiresAt: Date;
  id: string;
  params: Record<string, unknown>;
  paramsHash: string;
  stepId?: string | null;
  toolExecutionId?: string | null;
  toolId: string;
}): Promise<ApprovalRequestRecord | null> {
  try {
    const db = await dbReady();
    if (params.executionOwner) {
      const [run] = await db
        .select({ owner: agentRun.executionOwner })
        .from(agentRun)
        .innerJoin(approvalRequest, eq(approvalRequest.runId, agentRun.id))
        .where(eq(approvalRequest.id, params.id))
        .limit(1);
      if (!run || run.owner !== params.executionOwner) return null;
    }
    const [row] = await db
      .update(approvalRequest)
      .set({
        decidedAt: null,
        denyReason: null,
        expiresAt: params.expiresAt,
        params: params.params,
        paramsHash: params.paramsHash,
        status: "pending",
        stepId: params.stepId ?? null,
        toolExecutionId: params.toolExecutionId ?? null,
        toolId: params.toolId,
      })
      .where(
        and(
          eq(approvalRequest.id, params.id),
          eq(approvalRequest.status, "expired")
        )
      )
      .returning();
    return row ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Une demande par appel d'outil : la reprise relit TOUJOURS la décision
// persistée de cet appel précis, jamais un état transmis par le client.
export async function getApprovalRequestByToolCall(params: {
  runId: string;
  toolCallId: string;
}): Promise<ApprovalRequestRecord | null> {
  try {
    const db = await dbReady();
    const [row] = await db
      .select()
      .from(approvalRequest)
      .where(
        and(
          eq(approvalRequest.runId, params.runId),
          eq(approvalRequest.toolCallId, params.toolCallId)
        )
      )
      .orderBy(desc(approvalRequest.createdAt))
      .limit(1);
    return row ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getPendingApprovalForRun(params: {
  runId: string;
}): Promise<ApprovalRequestRecord | null> {
  try {
    const db = await dbReady();
    const [row] = await db
      .select()
      .from(approvalRequest)
      .where(
        and(
          eq(approvalRequest.runId, params.runId),
          eq(approvalRequest.status, "pending"),
          sql`${approvalRequest.expiresAt} > NOW()`
        )
      )
      .orderBy(desc(approvalRequest.createdAt))
      .limit(1);
    return row ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Décision d'approbation : refus si le hash des paramètres ne correspond plus
// (les paramètres ont été modifiés entre-temps) — la demande est alors caduque
// et une nouvelle demande devra être créée.
export async function decideApprovalRequest(params: {
  decision: "approve" | "deny";
  denyReason?: string | null;
  expectedStatuses?: string[];
  id: string;
  paramsHash: string;
}): Promise<
  | { ok: true; runId: string }
  | { ok: false; reason: "hash_mismatch" | "not_found" }
> {
  try {
    const db = await dbReady();
    const rows = await db
      .update(approvalRequest)
      .set({
        decidedAt: new Date(),
        denyReason:
          params.decision === "deny" ? (params.denyReason ?? null) : null,
        status: params.decision === "approve" ? "approved" : "denied",
      })
      .where(
        and(
          eq(approvalRequest.id, params.id),
          eq(approvalRequest.paramsHash, params.paramsHash),
          eq(approvalRequest.status, "pending"),
          gt(approvalRequest.expiresAt, new Date())
        )
      )
      .returning({ runId: approvalRequest.runId });
    if (rows[0]) {
      return { ok: true, runId: rows[0].runId };
    }
    const [any] = await db
      .select({ hash: approvalRequest.paramsHash })
      .from(approvalRequest)
      .where(eq(approvalRequest.id, params.id))
      .limit(1);
    return any
      ? { ok: false, reason: "hash_mismatch" }
      : { ok: false, reason: "not_found" };
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Caducité d'une demande : les paramètres présentés ne correspondent plus à
// l'appel d'outil en cours, l'accord ne doit donc plus pouvoir s'appliquer. Le
// passage à « expired » est conditionné au statut « pending » : une demande
// déjà décidée n'est jamais écrasée.
export async function expireApprovalRequestById(params: {
  id: string;
}): Promise<void> {
  try {
    const db = await dbReady();
    await db
      .update(approvalRequest)
      .set({ status: "expired" })
      .where(
        and(
          eq(approvalRequest.id, params.id),
          eq(approvalRequest.status, "pending")
        )
      );
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// ---------------------------------------------------------------------------
// AgentRunInstruction — réorientations
// ---------------------------------------------------------------------------

export async function enqueueRunInstruction(params: {
  seq: number;
  stopRequested: boolean;
  runId: string;
  text: string;
}): Promise<AgentRunInstructionRecord> {
  try {
    const db = await dbReady();
    const [row] = await db
      .insert(agentRunInstruction)
      .values({
        runId: params.runId,
        seq: params.seq,
        stopRequested: params.stopRequested,
        text: params.text,
      })
      .returning();
    return row;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function listPendingRunInstructions(params: {
  runId: string;
}): Promise<AgentRunInstructionRecord[]> {
  try {
    const db = await dbReady();
    return await db
      .select()
      .from(agentRunInstruction)
      .where(
        and(
          eq(agentRunInstruction.runId, params.runId),
          eq(agentRunInstruction.status, "pending")
        )
      )
      .orderBy(asc(agentRunInstruction.seq));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function markRunInstructionsApplied(params: {
  appliedStepIndex: number;
  ids: string[];
}): Promise<void> {
  try {
    const db = await dbReady();
    await db
      .update(agentRunInstruction)
      .set({
        appliedAt: new Date(),
        appliedStepIndex: params.appliedStepIndex,
        status: "applied",
      })
      .where(inArray(agentRunInstruction.id, params.ids));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// ---------------------------------------------------------------------------
// Checkpoint de run (limites de durée, reprise, révision optimiste)
// ---------------------------------------------------------------------------

export async function saveAgentRunCheckpoint(params: {
  checkpoint: AgentRunCheckpoint;
  executionOwner?: string | null;
  expectedRevision: number;
  id: string;
}): Promise<boolean> {
  try {
    const db = await dbReady();
    const rows = await db
      .update(agentRun)
      .set({
        checkpoint: params.checkpoint,
        revision: sql`${agentRun.revision} + 1`,
      })
      .where(
        and(
          eq(agentRun.id, params.id),
          eq(agentRun.revision, params.expectedRevision),
          ...(params.executionOwner
            ? [eq(agentRun.executionOwner, params.executionOwner)]
            : [])
        )
      )
      .returning({ id: agentRun.id });
    return rows.length > 0;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function setAgentRunStatusIfMatches(params: {
  expectedStatuses: AgentRunStatus[];
  id: string;
  status: AgentRunStatus;
}): Promise<boolean> {
  try {
    const db = await dbReady();
    const rows = await db
      .update(agentRun)
      .set({ status: params.status })
      .where(
        and(
          eq(agentRun.id, params.id),
          inArray(agentRun.status, params.expectedStatuses)
        )
      )
      .returning({ id: agentRun.id });
    return rows.length > 0;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export { canonicalParamsKey };
