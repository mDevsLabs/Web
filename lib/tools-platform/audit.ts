import "server-only";

import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db/queries/connection";
import {
  maiAppInstallation,
  maiAppInstallationSecret,
  maiAppSessionApproval,
  mayAuditEvent,
  mcpLog,
  toolExecution,
} from "@/lib/db/schema";
import { redactMcpText } from "@/lib/mcp/redaction";
import {
  type AppPermission,
  isAppPermission,
  type ToolApprovalPolicy,
} from "./permissions";

/**
 * Révocation granulaire dynamique & Journal d'audit unifié mAI Tools (Q27).
 */

export type UnifiedAuditEntry = {
  appId: string | null;
  approvalStatus: string;
  channel: string | null;
  createdAt: string;
  durationMs: number | null;
  effects?: string[];
  error: string | null;
  id: string;
  source: "tool_execution" | "mcp_log" | "may_audit";
  status: string;
  toolName: string;
};

export async function listUnifiedToolAudit(params: {
  appId?: string | null;
  limit?: number;
  userId: string;
}): Promise<UnifiedAuditEntry[]> {
  const db = getDb();
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);

  const [toolRows, mcpRows, mayRows] = await Promise.all([
    db
      .select({
        appId: toolExecution.appId,
        approvalStatus: toolExecution.approvalStatus,
        channel: toolExecution.channel,
        createdAt: toolExecution.createdAt,
        durationMs: toolExecution.durationMs,
        effects: toolExecution.effects,
        error: toolExecution.error,
        id: toolExecution.id,
        status: toolExecution.status,
        toolId: toolExecution.toolId,
      })
      .from(toolExecution)
      .where(
        params.appId
          ? and(
              eq(toolExecution.userId, params.userId),
              eq(toolExecution.appId, params.appId)
            )
          : eq(toolExecution.userId, params.userId)
      )
      .orderBy(desc(toolExecution.createdAt))
      .limit(limit)
      .catch(() => []),
    db
      .select({
        approvalStatus: mcpLog.approvalStatus,
        createdAt: mcpLog.createdAt,
        durationMs: mcpLog.durationMs,
        error: mcpLog.error,
        id: mcpLog.id,
        serverId: mcpLog.serverId,
        serverName: mcpLog.serverName,
        toolName: mcpLog.toolName,
      })
      .from(mcpLog)
      .where(eq(mcpLog.userId, params.userId))
      .orderBy(desc(mcpLog.createdAt))
      .limit(limit)
      .catch(() => []),
    params.appId
      ? Promise.resolve([])
      : db
          .select({
            action: mayAuditEvent.action,
            createdAt: mayAuditEvent.createdAt,
            id: mayAuditEvent.id,
            status: mayAuditEvent.status,
          })
          .from(mayAuditEvent)
          .where(eq(mayAuditEvent.userId, params.userId))
          .orderBy(desc(mayAuditEvent.createdAt))
          .limit(limit)
          .catch(() => []),
  ]);

  const combined: UnifiedAuditEntry[] = [
    ...toolRows.map((row) => ({
      appId: row.appId ?? null,
      approvalStatus: row.approvalStatus,
      channel: row.channel ?? null,
      createdAt: row.createdAt.toISOString(),
      durationMs: row.durationMs ?? null,
      effects: Array.isArray(row.effects) ? row.effects : undefined,
      error: row.error ? redactMcpText(row.error).slice(0, 300) : null,
      id: row.id,
      source: "tool_execution" as const,
      status: row.status,
      toolName: row.toolId,
    })),
    ...mcpRows
      .filter((row) => !params.appId || params.appId === `mcp:${row.serverId}`)
      .map((row) => ({
        appId: row.serverId ? `mcp:${row.serverId}` : null,
        approvalStatus: row.approvalStatus,
        channel: "mcp",
        createdAt: row.createdAt.toISOString(),
        durationMs: row.durationMs ?? null,
        error: row.error ? redactMcpText(row.error).slice(0, 300) : null,
        id: row.id,
        source: "mcp_log" as const,
        status: row.error ? "failed" : "completed",
        toolName: `${row.serverName}:${row.toolName}`,
      })),
    ...mayRows.map((row) => ({
      appId: "may",
      approvalStatus: row.status === "denied" ? "denied" : "not_required",
      channel: "may",
      createdAt: row.createdAt.toISOString(),
      durationMs: null,
      error: null,
      id: row.id,
      source: "may_audit" as const,
      status: row.status,
      toolName: `may:${row.action}`,
    })),
  ];

  combined.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return combined.slice(0, limit);
}

/**
 * Met à jour les permissions révoquées ou les politiques par outil d'une
 * installation. Toute révocation de permission invalide immédiatement les
 * approbations de session correspondantes, et supprime les jetons d'accès si
 * `network` ou `personal_data` est révoqué.
 */
export async function updateInstallationPermissions(params: {
  installationId: string;
  isEnabled?: boolean;
  revokedPermissions?: readonly string[];
  toolPolicies?: Record<string, ToolApprovalPolicy>;
  userId: string;
}) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(maiAppInstallation)
    .where(
      and(
        eq(maiAppInstallation.id, params.installationId),
        eq(maiAppInstallation.userId, params.userId)
      )
    )
    .limit(1);

  if (!existing) {
    return null;
  }

  const sanitizedRevoked: AppPermission[] = params.revokedPermissions
    ? [...new Set(params.revokedPermissions.filter(isAppPermission))]
    : (existing.revokedPermissions.filter(isAppPermission) as AppPermission[]);

  const nextToolPolicies = params.toolPolicies
    ? { ...existing.toolPolicies, ...params.toolPolicies }
    : existing.toolPolicies;

  const [updated] = await db
    .update(maiAppInstallation)
    .set({
      ...(typeof params.isEnabled === "boolean"
        ? { isEnabled: params.isEnabled }
        : {}),
      revokedPermissions: sanitizedRevoked,
      toolPolicies: nextToolPolicies,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(maiAppInstallation.id, existing.id),
        eq(maiAppInstallation.userId, params.userId)
      )
    )
    .returning();

  // Invalidation immédiate des approbations de session actives pour cette app
  if (sanitizedRevoked.length > 0 || params.isEnabled === false) {
    await db
      .update(maiAppSessionApproval)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(maiAppSessionApproval.userId, params.userId),
          eq(maiAppSessionApproval.appKey, existing.appKey),
          isNull(maiAppSessionApproval.revokedAt)
        )
      )
      .catch(() => {});
  }

  // Si l'utilisateur révoque l'accès réseau ou données personnelles, on purge
  // immédiatement les jetons stockés sur cette installation.
  if (
    sanitizedRevoked.includes("network") ||
    sanitizedRevoked.includes("personal_data")
  ) {
    await db
      .delete(maiAppInstallationSecret)
      .where(
        and(
          eq(maiAppInstallationSecret.installationId, existing.id),
          eq(maiAppInstallationSecret.userId, params.userId)
        )
      )
      .catch(() => {});
  }

  return updated;
}
