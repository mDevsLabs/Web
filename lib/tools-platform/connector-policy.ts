import "server-only";

import type { AgentMode } from "@/lib/agent/channel";
import { dbReady } from "@/lib/db/queries/connection";
import { toolExecution } from "@/lib/db/schema";
import {
  type ConnectorResearchFlags,
  getConnectorResearchFlags,
  isConnectorEnabled,
} from "@/lib/features/connector-research-flags";
import { redactMcpText } from "@/lib/mcp/redaction";
import {
  type AppPermission,
  type ExecutionRuntime,
  evaluateToolAccess,
  type ToolApprovalPolicy,
  type ToolEffect,
} from "./permissions";

/**
 * Garde serveur unique exécutée sur chaque appel d'outil connecteur ou plugin
 * personnalisé (Chat, Agent, Plan, May).
 *
 * Vérifie côté serveur :
 *  - le feature flag actif,
 *  - le mode et le runtime (Plan = lecture seule stricte, Chat = lecture seule),
 *  - les permissions révoquées,
 *  - l'opt-in May par connecteur et le blocage `always_ask` des effets sensibles,
 *  - la journalisation dans `ToolExecution` sans secret ni charge utile sensible.
 */

export type ConnectorPolicyContext = {
  appId: string;
  connectorId?: string | null;
  effects: readonly ToolEffect[];
  environments?: readonly ExecutionRuntime[];
  flags?: ConnectorResearchFlags;
  installationId?: string | null;
  isExternalSend?: boolean;
  isPayment?: boolean;
  isPermissionChange?: boolean;
  isSecurityChange?: boolean;
  mayConnectorCategories?: Readonly<Record<string, boolean>> | null;
  mode: AgentMode;
  modelSupportsTools?: boolean;
  requiredPermissions: readonly AppPermission[];
  revokedPermissions?: readonly string[];
  runtime?: ExecutionRuntime;
  sourceKind: "plugin" | "community" | "connected" | "mcp";
  toolId: string;
  userId: string;
  userPolicy?: ToolApprovalPolicy | null;
  chatId?: string | null;
  runId?: string | null;
};

export type ConnectorPolicyOutcome =
  | { allowed: true; approvalPolicy: ToolApprovalPolicy }
  | { allowed: false; message: string; reason: string };

const DENIAL_MESSAGES_FR: Record<string, string> = {
  chat_mutation_blocked:
    "Cette action d'écriture n'est pas autorisée en mode Chat. Utilisez Agent (avec approbation) ou May.",
  connector_disabled:
    "Ce connecteur est actuellement désactivé sur cette instance.",
  mode_readonly_violation:
    "Le mode Plan est strictement en lecture seule : aucune écriture n'est autorisée.",
  model_no_tools: "Le modèle sélectionné ne prend pas en charge les outils.",
  permission_revoked:
    "Vous avez révoqué l'autorisation nécessaire pour cet outil dans Outils → Plugins.",
  runtime_incompatible:
    "Cet outil n'est pas compatible avec l'environnement d'exécution actuel.",
};

export function checkConnectorToolPolicy(
  ctx: ConnectorPolicyContext
): ConnectorPolicyOutcome {
  const flags = ctx.flags ?? getConnectorResearchFlags();
  if (ctx.connectorId && !isConnectorEnabled(ctx.connectorId, flags)) {
    return {
      allowed: false,
      message: DENIAL_MESSAGES_FR.connector_disabled,
      reason: "connector_disabled",
    };
  }
  if (ctx.sourceKind === "community" && !flags["customApps.runtime"]) {
    return {
      allowed: false,
      message:
        "L'exécution des applications personnalisées est temporairement désactivée.",
      reason: "connector_disabled",
    };
  }

  const decision = evaluateToolAccess({
    connectorId: ctx.connectorId,
    effects: ctx.effects,
    environments: ctx.environments ?? ["cloud", "local"],
    isExternalSend: ctx.isExternalSend,
    isPayment: ctx.isPayment,
    isPermissionChange: ctx.isPermissionChange,
    isSecurityChange: ctx.isSecurityChange,
    mayConnectorCategories: ctx.mayConnectorCategories,
    mode: ctx.mode,
    modelSupportsTools: ctx.modelSupportsTools ?? true,
    requiredPermissions: ctx.requiredPermissions,
    revokedPermissions: ctx.revokedPermissions,
    runtime: ctx.runtime ?? "cloud",
    userPolicy: ctx.userPolicy,
  });

  if (!decision.allowed) {
    return {
      allowed: false,
      message:
        DENIAL_MESSAGES_FR[decision.reason] ??
        "Action refusée par la politique de sécurité.",
      reason: decision.reason,
    };
  }

  return { allowed: true, approvalPolicy: decision.approvalPolicy };
}

export async function recordConnectorAuditEntry(params: {
  appId: string;
  approvalStatus: "not_required" | "pending" | "approved" | "denied";
  channel: AgentMode;
  chatId?: string | null;
  durationMs: number;
  effects: readonly ToolEffect[];
  error?: string | null;
  installationId?: string | null;
  runId?: string | null;
  sourceKind: "plugin" | "community" | "connected" | "mcp";
  status: "completed" | "failed" | "denied";
  toolId: string;
  userId: string;
}): Promise<void> {
  try {
    const db = await dbReady();
    // Aucun payload d'entrée/sortie ni secret n'est persisté dans l'audit connecteur.
    await db.insert(toolExecution).values({
      appId: params.appId,
      appInstallationId: params.installationId ?? null,
      approvalStatus: params.approvalStatus,
      category: params.sourceKind === "mcp" ? "mcp" : "plugins",
      channel: params.channel,
      chatId: params.chatId ?? null,
      completedAt: new Date(),
      durationMs: Math.max(0, Math.round(params.durationMs)),
      effects: [...params.effects],
      error: params.error ? redactMcpText(params.error, 280) : null,
      runId: params.runId ?? null,
      sourceKind: params.sourceKind,
      startedAt: new Date(
        Date.now() - Math.max(0, Math.round(params.durationMs))
      ),
      status: params.status,
      toolId: params.toolId,
      userId: params.userId,
    });
  } catch {
    // La journalisation d'audit ne doit jamais faire échouer le flux principal.
  }
}
