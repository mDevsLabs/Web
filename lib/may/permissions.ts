import "server-only";

import { and, desc, eq, inArray } from "drizzle-orm";
import { paramsHashOf } from "@/lib/agent/params-hash";
import { dbReady } from "@/lib/db/queries/connection";
import { agentRun, approvalRequest, message } from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  MAY_NEVER_AUTO_ACTIONS,
  type MayCardPart,
  type MayNeverAutoAction,
  type MayWriteCategoriesConfig,
  type MayWriteCategory,
} from "@/lib/may/contracts";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import { insertIdempotentMayMessage } from "@/lib/may/thread";

/**
 * Moteur de permissions et d'approbations May — strictement fail-closed.
 *
 * Règles produit impératives :
 * 1. Lecture pure : autorisée automatiquement.
 * 2. Écriture non destructive dans l'une des 6 catégories (`memory`,
 *    `reminders`, `documents`, `plugins`, `mcp`, `skills`) : autorisée si
 *    la catégorie est activée dans `MaySettings.writeCategories`, sinon `ask`.
 * 3. Jamais automatiques (même si la catégorie est autorisée) :
 *    `delete`, `payment`, `external_send`, `permission_change`, `security_change`.
 * 4. Fail-closed : effet inconnu, absent ou non classé => `ask`.
 */

export type MayToolEffectKind =
  "read" | "write_non_destructive" | MayNeverAutoAction | "unknown";

export type MayPermissionEvaluation =
  | { decision: "allow"; reason: string }
  | {
      decision: "require_approval";
      neverAutoReason?: MayNeverAutoAction;
      reason: string;
    };

const NEVER_AUTO_SET = new Set<string>(MAY_NEVER_AUTO_ACTIONS);

export function evaluateMayToolPermission(params: {
  category?: MayWriteCategory | null;
  effect?: MayToolEffectKind | string | null;
  writeCategories: MayWriteCategoriesConfig;
}): MayPermissionEvaluation {
  const effect = params.effect ?? "unknown";

  if (effect === "read") {
    return { decision: "allow", reason: "Lecture seule autorisée." };
  }

  if (NEVER_AUTO_SET.has(effect)) {
    return {
      decision: "require_approval",
      neverAutoReason: effect as MayNeverAutoAction,
      reason:
        "Cette action sensible exige toujours votre approbation explicite.",
    };
  }

  if (effect === "write_non_destructive") {
    if (!params.category) {
      return {
        decision: "require_approval",
        reason: "Catégorie d'écriture non précisée : approbation requise.",
      };
    }
    if (params.writeCategories[params.category] === true) {
      return {
        decision: "allow",
        reason: `Écriture non destructive autorisée pour la catégorie « ${params.category} ».`,
      };
    }
    return {
      decision: "require_approval",
      reason: `Les écritures automatiques sont désactivées pour la catégorie « ${params.category} ».`,
    };
  }

  // Fail-closed strict : tout effet inconnu ou non classé exige approbation.
  return {
    decision: "require_approval",
    reason: "Effet de l'outil non classé : approbation explicite requise.",
  };
}

/**
 * Crée une demande d'approbation persistée (`ApprovalRequest`) liée à
 * l'empreinte SHA-256 des paramètres exacts et insère la carte interactive
 * correspondante dans le fil May.
 */
export async function createMayApprovalRequest(params: {
  category: MayWriteCategory | "security";
  chatId: string;
  dataSummary: string;
  effectDescription: string;
  neverAutoReason?: MayNeverAutoAction | null;
  paramsPayload: Record<string, unknown>;
  runId: string;
  title: string;
  toolCallId: string;
  toolId: string;
  ttlHours?: number;
  userId: string;
}) {
  const db = await dbReady();
  const expiresAt = new Date(
    Date.now() + (params.ttlHours ?? 24) * 60 * 60 * 1000
  );
  const hash = paramsHashOf(params.paramsPayload);

  const [created] = await db
    .insert(approvalRequest)
    .values({
      expiresAt,
      params: params.paramsPayload,
      paramsHash: hash,
      runId: params.runId,
      status: "pending",
      toolCallId: params.toolCallId,
      toolId: params.toolId,
    })
    .onConflictDoNothing()
    .returning();

  const requestRow =
    created ??
    (
      await db
        .select()
        .from(approvalRequest)
        .where(
          and(
            eq(approvalRequest.runId, params.runId),
            eq(approvalRequest.toolCallId, params.toolCallId)
          )
        )
        .limit(1)
    )[0];

  if (!requestRow) {
    throw new Error("Impossible d'enregistrer la demande d'approbation May.");
  }

  const cardPart: MayCardPart = {
    approvalId: requestRow.id,
    cardKind: "approval",
    category: params.category,
    dataSummary: params.dataSummary,
    effectDescription: params.effectDescription,
    expiresAt: expiresAt.toISOString(),
    neverAutoReason: params.neverAutoReason ?? null,
    status: "pending",
    title: params.title,
    type: "data-may-card",
  };

  await insertIdempotentMayMessage({
    chatId: params.chatId,
    idempotencyKey: `may:approval:${requestRow.id}`,
    parts: [cardPart],
    role: "assistant",
    userId: params.userId,
  });

  await recordMayAuditEvent({
    action: "approval_requested",
    detail: {
      approvalId: requestRow.id,
      category: params.category,
      neverAutoReason: params.neverAutoReason ?? null,
      toolId: params.toolId,
    },
    runId: params.runId,
    status: "pending",
    userId: params.userId,
  });

  await publishMayRealtimeEvent(params.userId, {
    payload: { approvalId: requestRow.id, status: "pending" },
    type: "approval_updated",
  });

  return requestRow;
}

export async function decideMayApproval(params: {
  approvalId: string;
  decision: "approved" | "denied";
  denyReason?: string | null;
  userId: string;
}): Promise<
  | { ok: true; request: typeof approvalRequest.$inferSelect }
  | {
      code: "not_found" | "expired" | "already_decided";
      message: string;
      ok: false;
    }
> {
  const db = await dbReady();
  const [row] = await db
    .select({
      chatId: agentRun.chatId,
      req: approvalRequest,
      runUserId: agentRun.userId,
    })
    .from(approvalRequest)
    .innerJoin(agentRun, eq(approvalRequest.runId, agentRun.id))
    .where(
      and(
        eq(approvalRequest.id, params.approvalId),
        eq(agentRun.userId, params.userId),
        eq(agentRun.originChannel, "may")
      )
    )
    .limit(1);

  if (!row) {
    return {
      code: "not_found",
      message: "Demande d'approbation introuvable.",
      ok: false,
    };
  }

  if (row.req.status !== "pending") {
    return {
      code: "already_decided",
      message: "Cette demande a déjà reçu une décision.",
      ok: false,
    };
  }

  const now = new Date();
  if (row.req.expiresAt.getTime() <= now.getTime()) {
    await db
      .update(approvalRequest)
      .set({ decidedAt: now, status: "expired" })
      .where(eq(approvalRequest.id, row.req.id));
    await updateApprovalCardInThread({
      approvalId: row.req.id,
      chatId: row.chatId,
      status: "expired",
    });
    return {
      code: "expired",
      message: "Cette demande d'approbation a expiré.",
      ok: false,
    };
  }

  const [updated] = await db
    .update(approvalRequest)
    .set({
      decidedAt: now,
      denyReason:
        params.decision === "denied" ? (params.denyReason ?? null) : null,
      status: params.decision,
    })
    .where(eq(approvalRequest.id, row.req.id))
    .returning();

  await updateApprovalCardInThread({
    approvalId: row.req.id,
    chatId: row.chatId,
    decidedAt: now.toISOString(),
    status: params.decision,
  });

  await recordMayAuditEvent({
    action: "approval_decided",
    detail: {
      approvalId: row.req.id,
      decision: params.decision,
      toolId: row.req.toolId,
    },
    runId: row.req.runId,
    status: params.decision === "approved" ? "completed" : "denied",
    userId: params.userId,
  });

  await publishMayRealtimeEvent(params.userId, {
    payload: { approvalId: row.req.id, status: params.decision },
    type: "approval_updated",
  });

  return { ok: true, request: updated ?? row.req };
}

async function updateApprovalCardInThread(params: {
  approvalId: string;
  chatId: string;
  decidedAt?: string;
  status: "approved" | "denied" | "expired";
}): Promise<void> {
  const db = await dbReady();
  const rows = await db
    .select({ id: message.id, parts: message.parts })
    .from(message)
    .where(eq(message.chatId, params.chatId))
    .orderBy(desc(message.createdAt))
    .limit(80);

  for (const row of rows) {
    if (!Array.isArray(row.parts)) continue;
    let changed = false;
    const nextParts = (row.parts as Record<string, unknown>[]).map((part) => {
      if (
        part?.type === "data-may-card" &&
        part.cardKind === "approval" &&
        part.approvalId === params.approvalId
      ) {
        changed = true;
        return {
          ...part,
          ...(params.decidedAt ? { decidedAt: params.decidedAt } : {}),
          status: params.status,
        };
      }
      return part;
    });
    if (changed) {
      await db
        .update(message)
        .set({ parts: nextParts })
        .where(eq(message.id, row.id));
      break;
    }
  }
}

export async function expirePendingMayApprovalsForUser(
  userId: string
): Promise<number> {
  const db = await dbReady();
  const pending = await db
    .select({
      chatId: agentRun.chatId,
      id: approvalRequest.id,
    })
    .from(approvalRequest)
    .innerJoin(agentRun, eq(approvalRequest.runId, agentRun.id))
    .where(
      and(
        eq(agentRun.userId, userId),
        eq(agentRun.originChannel, "may"),
        eq(approvalRequest.status, "pending")
      )
    );

  if (pending.length === 0) return 0;

  const ids = pending.map((p) => p.id);
  const now = new Date();
  await db
    .update(approvalRequest)
    .set({ decidedAt: now, status: "expired" })
    .where(inArray(approvalRequest.id, ids));

  for (const item of pending) {
    await updateApprovalCardInThread({
      approvalId: item.id,
      chatId: item.chatId,
      decidedAt: now.toISOString(),
      status: "expired",
    });
  }

  return ids.length;
}

export async function listMayApprovalsHistory(params: {
  limit?: number;
  userId: string;
}) {
  const db = await dbReady();
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
  const rows = await db
    .select({
      createdAt: approvalRequest.createdAt,
      decidedAt: approvalRequest.decidedAt,
      denyReason: approvalRequest.denyReason,
      expiresAt: approvalRequest.expiresAt,
      id: approvalRequest.id,
      runId: approvalRequest.runId,
      status: approvalRequest.status,
      toolId: approvalRequest.toolId,
    })
    .from(approvalRequest)
    .innerJoin(agentRun, eq(approvalRequest.runId, agentRun.id))
    .where(
      and(eq(agentRun.userId, params.userId), eq(agentRun.originChannel, "may"))
    )
    .orderBy(desc(approvalRequest.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    denyReason: r.denyReason ?? null,
    expiresAt: r.expiresAt.toISOString(),
    id: r.id,
    status: r.status,
    toolId: r.toolId,
  }));
}
